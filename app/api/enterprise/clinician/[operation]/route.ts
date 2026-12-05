import { requireClinician, loadClinicianWorkspace } from '@/lib/server/clinician-workspace';
import { checkOrigin, json, limit, failure } from '@/lib/server/enterprise-auth';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { generateDocumentation } from '@/lib/server/documentation/generateDocumentation';
import { updateDocumentation } from '@/lib/server/documentation/updateDocumentation';
import { transcribeDocumentation } from '@/lib/server/documentation/transcribeDocumentation';
import { parseClinicianWorkspace } from '@/lib/enterprise/clinician-workspace';
import { ehrService } from '@/lib/server/ehr/service';
import { templateService } from '@/lib/server/reusable-templates';
import { clinicianUsage } from '@/lib/server/clinician-usage';
import { resolveDocumentationTemplate } from '@/lib/server/documentation/resolveTemplate';
export const runtime='nodejs';
export const maxDuration=60;
type Context={params:Promise<{operation:string}>};
async function boundedJson(request:Request) {
  if(!request.headers.get('content-type')?.startsWith('application/json'))throw new EnterpriseError('JSON required.',415);
  const reader=request.body?.getReader();if(!reader)throw new EnterpriseError('Request required.',400);
  const chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>500000){await reader.cancel();throw new EnterpriseError('Workspace is too large. Remove older session notes before saving.',413);}chunks.push(value);}
  try{const value:unknown=JSON.parse(Buffer.concat(chunks).toString('utf8'));if(!value||typeof value!=='object'||Array.isArray(value))throw new Error();return value as Record<string,unknown>;}catch{throw new EnterpriseError('Invalid request.',400);}
}
export async function GET(request:Request,context:Context) {
  try{const operation=(await context.params).operation;if(operation==='context')return json(await requireClinician(request));if(operation!=='state')return json({error:'Not found.'},404);return json(await loadClinicianWorkspace(request));}catch(error){return failure(error);}
}
export async function POST(request:Request,context:Context) {
  try {
    checkOrigin(request);
    const {operation}=await context.params;
    if(!['chat','update','transcribe','ehr-prepare','ehr-submit','templates','usage'].includes(operation))return json({error:'Not found.'},404);
    if(operation==='usage'){
      await requireClinician(request,true);await limit(request,'clinician:usage',60);const body=await boundedJson(request);
      if(body.event!=='auto_generate_used'||typeof body.id!=='string'||!/^[\da-f-]{36}$/i.test(body.id))throw new EnterpriseError('Invalid usage event.',400);
      await(await clinicianUsage(request))('auto_generate_used',body.id,body.modeId,body.templateId);return json({ok:true});
    }
    if(operation==='templates'){
      await requireClinician(request,true);
      const service=await templateService(request,'enterprise');await limit(request,'clinician:templates',20);const body=await boundedJson(request);
      return json(body.action==='list'?await service.list():body.action==='initialize'?await service.initialize(body.id):await service.create(body));
    }
    if(operation==='ehr-prepare'||operation==='ehr-submit'){
      const service=await ehrService(request);
      await limit(request,'clinician:'+operation,30);
      const body=await boundedJson(request);
      return json(operation==='ehr-prepare'?await service.prepare(body.document):await service.submit(body.ticket as string,body.approved===true,body.document));
    }
    await requireClinician(request,true);
    await limit(request,'clinician:'+operation,60);
    if(operation==='transcribe'){
      const length=Number(request.headers.get('content-length'));
      if(length>26*1024*1024)throw new EnterpriseError('Recording too large.',413);
      return privateResponse(await transcribeDocumentation(request));
    }
    const body=await boundedJson(request);
    if(operation==='chat') {
      try {const validated=parseClinicianWorkspace({modeId:body.modeId,templateId:body.templateId,messages:body.messages,history:[],customTemplates:[]});body.messages=validated.messages;}catch{throw new EnterpriseError('Invalid conversation.',400);}
    }else if(typeof body.existingNote!=='string'||body.existingNote.length>24000||typeof body.newInformation!=='string'||body.newInformation.length>24000)throw new EnterpriseError('Invalid documentation.',400);
    const cleanRequest=new Request(request.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    const template=await resolveDocumentationTemplate(request,'enterprise',body.modeId,body.templateId);
    const usage=operation==='chat'?await clinicianUsage(request).catch(()=>undefined):undefined;
    const eventId=typeof body.requestId==='string'&&/^[\da-f-]{36}$/i.test(body.requestId)?body.requestId:crypto.randomUUID();
    if(usage)try{await usage('copilot_used',eventId,body.modeId,body.templateId);}catch{/* Operational analytics are independent of clinical output. */}
    return privateResponse(await (operation==='chat'?generateDocumentation(cleanRequest,undefined,{template,onCompleted:usage?()=>usage('documentation_generated',eventId,body.modeId,body.templateId):undefined}):updateDocumentation(cleanRequest,undefined,template)));
  }catch(error){return failure(error);}
}
function privateResponse(response:Response){response.headers.set('Cache-Control','private, no-store');response.headers.set('Referrer-Policy','no-referrer');return response;}
