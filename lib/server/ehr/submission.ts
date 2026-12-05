// Server-only orchestration, with injected persistence/transport for isolated tests.
import { randomUUID } from 'node:crypto';
import { hash, seal, unseal } from '../smart/crypto';
import { EnterpriseError } from '../../enterprise/validation';
import { ehrMessages, type EhrApproval, type EhrDestination, type EhrReceipt } from '../../enterprise/ehr-submission';

export type ReviewedDocument={id:string;version:number;mode:string;template:string;text:string};
export type VerifiedEhrContext={sessionId:string;organizationId:string;facilityId?:string;clinician:string;patient:string;encounter?:string;issuer:string;vendor:string;scopes:string[];expiresAt:string;sandbox:boolean};
export type Submission={context:VerifiedEhrContext;document:ReviewedDocument;approvedAt:string;submissionId:string;noteType:string};
export type AdapterResult={state:'sent';reference:string;noteStatus?:EhrReceipt['noteStatus']}|{state:'failed';definitelyNotCreated:true}|{state:'uncertain'};
export interface EhrWriteAdapter {
  readonly ready:boolean;
  readonly requiredScopes:readonly string[];
  readonly noteType:string;
  // Must verify patient identity, encounter ownership, and clinician author using only verified session context.
  verifyDestination(context:VerifiedEhrContext):Promise<EhrDestination>;
  // Must verify vendor response and return uncertain for any ambiguous outcome. Never echo raw responses.
  submit(input:Submission):Promise<AdapterResult>;
}
export type SubmissionEntry={binding:string;documentHash:string;approvalHash:string;receipt:EhrReceipt;approvedAt:string;reference?:string};
export type SubmissionJournal=Record<string,SubmissionEntry>;
export type SubmissionSnapshot={version:string;documents:ReviewedDocument[];journal:SubmissionJournal};
export type AuditAction='requested'|'approved'|'successful'|'failed'|'uncertain'|'retried';
export interface SubmissionStore {
  read():Promise<SubmissionSnapshot>;
  // Atomic compare-and-swap of encrypted session payload. Journal survives local History deletion.
  write(snapshot:SubmissionSnapshot,journal:SubmissionJournal):Promise<boolean>;
  audit(action:AuditAction,submissionId:string,context:VerifiedEhrContext):Promise<void>;
}
type Ticket={id:string;binding:string;documentHash:string;document:Omit<ReviewedDocument,'text'>;expires:number};
const binding=(c:VerifiedEhrContext)=>hash(JSON.stringify([c.sessionId,c.organizationId,c.facilityId,c.clinician,c.patient,c.encounter,c.issuer,c.vendor]));
const documentHash=(d:ReviewedDocument)=>hash(JSON.stringify(d));
export function createSubmissionService(deps:{context:()=>Promise<VerifiedEhrContext>;adapter:EhrWriteAdapter;store:SubmissionStore;key:Buffer;enabled:boolean;now?:()=>number}){
  const now=deps.now||Date.now;
  async function destination(c:VerifiedEhrContext){
    const result=await deps.adapter.verifyDestination(c);
    if(!result.patient||!result.ehr||(c.encounter&&!result.encounter))throw new EnterpriseError(ehrMessages.context,403);
    return result;
  }
  async function authorize(){
    const c=await deps.context();
    if(!c.sessionId||!c.organizationId||!Number.isFinite(Date.parse(c.expiresAt))||Date.parse(c.expiresAt)<=now())throw new EnterpriseError(ehrMessages.expired,401);
    if(!c.clinician||!c.patient||!c.issuer||c.encounter==='')throw new EnterpriseError(ehrMessages.context,403);
    // This milestone is sandbox-only. A feature flag cannot bypass an unimplemented adapter.
    if(!c.sandbox||!deps.enabled||!deps.adapter.ready||!deps.adapter.noteType||!deps.adapter.requiredScopes.length)throw new EnterpriseError(ehrMessages.disabled,503);
    if(!deps.adapter.requiredScopes.every(scope=>c.scopes.includes(scope)))throw new EnterpriseError('The EHR has not granted the required documentation write permission.',403);
    return c;
  }
  return {
    async prepare(document:ReviewedDocument):Promise<EhrApproval>{
      const c=await authorize();
      if(!document.id||document.id.length>100||!document.text.trim()||document.text.length>24000||!Number.isSafeInteger(document.version)||document.version<1)throw new EnterpriseError('Invalid documentation.',400);
      const verifiedDestination=await destination(c);
      const snapshot=await deps.store.read(),prior=Object.hasOwn(snapshot.journal,document.id)?snapshot.journal[document.id]:undefined;
      if(prior&&prior.receipt.state!=='failed')throw new EnterpriseError(prior.receipt.state==='sent'?ehrMessages.changed:ehrMessages.uncertain,409);
      const id=randomUUID();await deps.store.audit('requested',id,c);
      const {text: _text,...metadata}=document; void _text;
      return {destination:verifiedDestination,ticket:seal({id,binding:binding(c),documentHash:documentHash(document),document:metadata,expires:now()+120000} satisfies Ticket,deps.key,`ehr-approval:${c.sessionId}`)};
    },
    async submit(ticket:string,approved:boolean,reviewedDocument?:ReviewedDocument):Promise<EhrReceipt>{
      const c=await authorize();
      if(approved!==true||typeof ticket!=='string'||ticket.length>8000)throw new EnterpriseError('Explicit review approval is required.',400);
      let t:Ticket;
      try{t=unseal<Ticket>(ticket,deps.key,`ehr-approval:${c.sessionId}`);}catch{throw new EnterpriseError('Invalid review approval. Review the documentation again.',403);}
      if(t.binding!==binding(c)||t.expires<=now())throw new EnterpriseError('Review approval expired or chart context changed. Review the documentation again.',409);
      const snapshot=await deps.store.read(),document=reviewedDocument||snapshot.documents.find(d=>d.id===t.document.id);
      if(!document||documentHash(document)!==t.documentHash)throw new EnterpriseError('Documentation changed. Review the latest version before sending.',409);
      const prior=Object.hasOwn(snapshot.journal,document.id)?snapshot.journal[document.id]:undefined;
      if(prior){
        if(prior.binding!==binding(c))throw new EnterpriseError(ehrMessages.context,403);
        if(prior.receipt.state!=='failed')return prior.receipt.state==='sending'?{...prior.receipt,state:'uncertain'}:prior.receipt;
        if(prior.approvalHash===hash(ticket))return prior.receipt;
      }
      await destination(c);
      const approvedAt=new Date(now()).toISOString(),submissionId=t.id;
      const receipt:EhrReceipt={submissionId,state:'sending',revision:document.version,at:approvedAt};
      const entry:SubmissionEntry={binding:binding(c),documentHash:t.documentHash,approvalHash:hash(ticket),receipt,approvedAt};
      if(!await deps.store.write(snapshot,{...snapshot.journal,[document.id]:entry}))throw new EnterpriseError('Another save or submission is in progress. Review the latest documentation before retrying.',409);
      // Once claimed, every crash/unknown outcome stays locked; only a proven non-creation permits retry.
      let result:AdapterResult={state:'uncertain'};
      try{
        await deps.store.audit('approved',submissionId,c);
        if(prior)await deps.store.audit('retried',submissionId,c);
        const fresh=await authorize();
        if(binding(fresh)!==binding(c))throw new EnterpriseError(ehrMessages.context,403);
        result=await deps.adapter.submit({context:c,document,approvedAt,submissionId,noteType:deps.adapter.noteType});
        if(result.state==='sent'&&(typeof result.reference!=='string'||!result.reference||result.reference.length>1000))result={state:'uncertain'};
        if(result.state==='failed'&&result.definitelyNotCreated!==true)result={state:'uncertain'};
      }catch{/* Never log vendor exceptions, headers, note text, or tokens. */}
      const final:EhrReceipt={...receipt,state:result.state,at:new Date(now()).toISOString(),...(result.state==='sent'&&result.noteStatus?{noteStatus:result.noteStatus}:{})};
      let persisted=false;
      for(let attempt=0;attempt<3;attempt++){
        const current=await deps.store.read();
        if(current.journal[document.id]?.receipt.submissionId!==submissionId)break;
        if(await deps.store.write(current,{...current.journal,[document.id]:{...entry,receipt:final,...(result.state==='sent'?{reference:result.reference}:{})}})){persisted=true;break;}
      }
      if(!persisted)return {...receipt,state:'uncertain'};
      try{await deps.store.audit(final.state==='sent'?'successful':final.state==='failed'?'failed':'uncertain',submissionId,c);}catch{/* Receipt remains durable; audit sink failures never permit another send. */}
      return final;
    },
  };
}
