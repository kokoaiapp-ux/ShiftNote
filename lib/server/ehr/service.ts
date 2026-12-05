import 'server-only';
import { getSmartSession } from '../smart/service';
import { hash, seal } from '../smart/crypto';
import { requireClinician, workspaceRecord } from '../clinician-workspace';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { ehrMessages } from '@/lib/enterprise/ehr-submission';
import { createSubmissionService, type ReviewedDocument, type SubmissionJournal, type SubmissionStore } from './submission';
import { epicWriteAdapter } from './epic';
import { pointClickCareWriteAdapter } from './pointclickcare';
import { clinicianUsage } from '../clinician-usage';

export function parseReviewedDocument(value:unknown):ReviewedDocument {
  if(!value||typeof value!=='object')throw new EnterpriseError('Invalid documentation.',400);
  const d=value as Partial<ReviewedDocument>;
  if(typeof d.id!=='string'||!d.id||d.id.length>100||typeof d.text!=='string'||!d.text.trim()||d.text.length>24000||typeof d.mode!=='string'||d.mode.length>80||typeof d.template!=='string'||d.template.length>100||!Number.isSafeInteger(d.version)||d.version!<1)throw new EnterpriseError('Invalid documentation.',400);
  return {id:d.id,text:d.text,mode:d.mode,template:d.template,version:d.version!};
}
export async function ehrService(request:Request){
  await requireClinician(request,true);
  const session=await getSmartSession(request);
  if(!session)throw new EnterpriseError(ehrMessages.expired,401);
  const initial=await workspaceRecord(request);
  const connection=await initial.db.from('smart_connections').select('vendor').eq('id',initial.data.connection_id).eq('organization_id',session.organizationId).single();
  if(connection.error||!connection.data)throw new EnterpriseError(ehrMessages.context,403);
  const vendor=connection.data.vendor;
  const adapter=vendor==='pointclickcare'?pointClickCareWriteAdapter:epicWriteAdapter;
  let latest=initial;
  const store:SubmissionStore={
    async read(){
      latest=await workspaceRecord(request);
      return {version:latest.data.updated_at,documents:[],journal:(latest.payload.ehrSubmissions||{}) as SubmissionJournal};
    },
    async write(snapshot,journal){
      // Re-read current encrypted payload, never overwrite concurrent History/token updates.
      const row=await workspaceRecord(request);
      if(row.data.updated_at!==snapshot.version)return false;
      const encrypted=seal({...row.payload,ehrSubmissions:journal},row.key,row.context);
      const result=await row.db.from('smart_sessions').update({encrypted_payload:encrypted}).eq('id',row.data.id).eq('organization_id',session.organizationId).eq('updated_at',snapshot.version).is('revoked_at',null).gt('expires_at',new Date().toISOString()).select('updated_at').maybeSingle();
      if(result.error)throw new EnterpriseError('Unable to safely record submission. Verify the original submission before retrying.',503);
      return !!result.data;
    },
    async audit(action,submissionId,context){
      // Non-clinical usage facts share the existing organization-isolated audit sink.
      // Pseudonymous clinician identity; no patient, encounter, document, vendor errors or credential values.
      const result=await initial.db.from('enterprise_audit_logs').insert({organization_id:context.organizationId,action:JSON.stringify({event:`ehr_submission_${action}`,submission_id:submissionId,clinician_key:hash(context.organizationId+':'+context.clinician),...(context.facilityId?{facility_id:context.facilityId}:{}),...(action==='approved'?{usage_event:'documentation_submission_attempted'}:action==='successful'?{usage_event:'documentation_submission_successful'}:action==='failed'?{usage_event:'documentation_submission_failed'}:{})}),entity_table:'smart_sessions',entity_id:initial.data.id});
      if(result.error)throw new EnterpriseError('Unable to record submission audit.',503);
      if(action==='successful'||action==='failed')try{await(await clinicianUsage(request))(action==='successful'?'ehr_success':'ehr_failure',submissionId);}catch{/* Submission receipts remain authoritative if analytics fail. */}
    },
  };
  const service=createSubmissionService({store,adapter,key:initial.key,enabled:process.env.SMART_EHR_WRITEBACK_ENABLED==='true',context:async()=>{
    const current=await getSmartSession(request);
    if(!current||current.organizationId!==session.organizationId)throw new EnterpriseError(ehrMessages.expired,401);
    return {sessionId:initial.data.id,organizationId:current.organizationId,clinician:current.identity.fhirUser,patient:current.tokens.patient||'',encounter:current.tokens.encounter,issuer:current.issuer,vendor,scopes:current.tokens.scope?.split(/\s+/)||[],expiresAt:current.expiresAt,
      sandbox:vendor==='epic-sandbox'&&current.organizationId==='976673f4-d6bc-4399-adc1-35e6e1eea0a3'};
  }});
  return {
    prepare:(document:unknown)=>service.prepare(parseReviewedDocument(document)),
    submit:(ticket:string,approved:boolean,document:unknown)=>service.submit(ticket,approved,parseReviewedDocument(document)),
  };
}
