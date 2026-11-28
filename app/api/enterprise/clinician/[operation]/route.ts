import { requireClinician, loadClinicianWorkspace, saveClinicianWorkspace } from '@/lib/server/clinician-workspace';
import { checkOrigin, json, limit, failure } from '@/lib/server/enterprise-auth';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { generateDocumentation } from '@/lib/server/documentation/generateDocumentation';
import { updateDocumentation } from '@/lib/server/documentation/updateDocumentation';
import { transcribeDocumentation } from '@/lib/server/documentation/transcribeDocumentation';
import { parseClinicianWorkspace } from '@/lib/enterprise/clinician-workspace';
import { ehrService } from '@/lib/server/ehr/service';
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
  try{if((await context.params).operation!=='state')return json({error:'Not found.'},404);return json(await loadClinicianWorkspace(request));}catch(error){return failure(error);}
}
export async function POST(request:Request,context:Context) {
  try {
    checkOrigin(request);
    const {operation}=await context.params;
    if(!['state','chat','update','transcribe','ehr-prepare','ehr-submit'].includes(operation))return json({error:'Not found.'},404);
    if(operation==='ehr-prepare'||operation==='ehr-submit'){
      const service=await ehrService(request);
      await limit(request,'clinician:'+operation,30);
      const body=await boundedJson(request);
      return json(operation==='ehr-prepare'?await service.prepare(body.documentId,body.text):await service.submit(body.ticket as string,body.approved===true));
    }
    if(operation==='state'){
      await requireClinician(request);
      const body=await boundedJson(request);
      let workspace;
      try{workspace=parseClinicianWorkspace(body.workspace);}catch{throw new EnterpriseError('Invalid workspace data or session capacity exceeded.',400);}
      return json(await saveClinicianWorkspace(request,workspace,body.revision));
    }
    await requireClinician(request);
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
    return privateResponse(await (operation==='chat'?generateDocumentation(cleanRequest):updateDocumentation(cleanRequest)));
  }catch(error){return failure(error);}
}
function privateResponse(response:Response){response.headers.set('Cache-Control','private, no-store');response.headers.set('Referrer-Policy','no-referrer');return response;}
