import { authorizeDemo, startDemo, demoBytes, demoResponse, demoJson, demoFailure } from '@/lib/server/clinician-demo';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { parseClinicianWorkspace } from '@/lib/enterprise/clinician-workspace';
import { generateDocumentation } from '@/lib/server/documentation/generateDocumentation';
import { updateDocumentation } from '@/lib/server/documentation/updateDocumentation';
import { transcribeDocumentation } from '@/lib/server/documentation/transcribeDocumentation';
import { templateService } from '@/lib/server/reusable-templates';
import { resolveDocumentationTemplate } from '@/lib/server/documentation/resolveTemplate';
export const runtime='nodejs';
export const maxDuration=60;
type Context={params:Promise<{operation:string}>};
export async function POST(request:Request,context:Context) {
  try {
    const {operation}=await context.params;
    if(operation==='session')return await startDemo(request);
    if(!['chat','update','transcribe','templates'].includes(operation))return demoJson({error:'Not found.'},404);
    await authorizeDemo(request,operation);
    const signal=AbortSignal.any([request.signal,AbortSignal.timeout(50000)]);
    if(operation==='transcribe'){
      const bytes=await demoBytes(request,3*1024*1024);
      let form:FormData;
      try{form=await new Request(request.url,{method:'POST',headers:{'Content-Type':request.headers.get('content-type')||''},body:new Uint8Array(bytes)}).formData();}catch{throw new EnterpriseError('Invalid recording.',400);}
      const files=form.getAll('audio');
      if(!files.length||files.length>4||files.some(f=>!(f instanceof File)))throw new EnterpriseError('Invalid recording.',400);
      const clean=new FormData();
      // Do not forward user filenames to the shared transcription logger.
      files.forEach((file,index)=>{const f=file as File;const extensions:Record<string,string>={'audio/wav':'wav','audio/mp4':'mp4','audio/mpeg':'mp3','audio/mp3':'mp3','audio/m4a':'m4a'};clean.append('audio',new File([f],`demo-recording-${index}.${extensions[f.type]||'webm'}`,{type:f.type}));});
      return demoResponse(await transcribeDocumentation(new Request(request.url,{method:'POST',body:clean,signal})));
    }
    if(!request.headers.get('content-type')?.startsWith('application/json'))throw new EnterpriseError('JSON required.',415);
    let body:Record<string,unknown>;
    try{body=JSON.parse((await demoBytes(request,64000)).toString('utf8'));}catch(error){if(error instanceof EnterpriseError)throw error;throw new EnterpriseError('Invalid request.',400);}
    if(!body||typeof body!=='object'||Array.isArray(body))throw new EnterpriseError('Invalid request.',400);
    if(operation==='templates'){
      const service=await templateService(request,'demo');
      return demoJson(body.action==='list'?await service.list():body.action==='initialize'?await service.initialize(body.id):await service.create(body));
    }
    const template=await resolveDocumentationTemplate(request,'demo',body.modeId,body.templateId);
    let payload:Record<string,unknown>;
    if(operation==='chat'){
      try {
        // The shared SDK adds step/reasoning markers to completed assistant messages.
        // Carry only their visible documentation forward; never accept files/tools/system roles.
        const messages=Array.isArray(body.messages)?body.messages.map(value=>{
          if(!value||typeof value!=='object')return value;
          const message=value as Record<string,unknown>;
          return message.role==='assistant'&&Array.isArray(message.parts)?{...message,parts:message.parts.filter(part=>!part||typeof part!=='object'||!['step-start','reasoning'].includes(String(part.type)))}:message;
        }):body.messages;
        const parsed=parseClinicianWorkspace({...body,messages,history:[],customTemplates:[]});
        if(!parsed.messages.length||parsed.messages.length>20||JSON.stringify(parsed.messages).length>24000)throw new Error();
        payload={messages:parsed.messages,modeId:parsed.modeId,templateId:parsed.templateId};
      }catch{throw new EnterpriseError('Demo conversation is too long or invalid. Start a new conversation.',400);}
    }else{
      if(typeof body.existingNote!=='string'||!body.existingNote.trim()||body.existingNote.length>16000||typeof body.newInformation!=='string'||body.newInformation.length>8000||!['update','summarize'].includes(String(body.operation)))throw new EnterpriseError('Invalid documentation.',400);
      payload={existingNote:body.existingNote,newInformation:body.newInformation,operation:body.operation,modeId:body.modeId,templateId:body.templateId};
    }
    const clean=new Request(request.url,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(payload),signal});
    // Suppress SDK exception logging for this public boundary; never log submitted text.
    const limits={maxOutputTokens:8192,maxRetries:0 as const,abortSignal:signal,onError:()=>{}};
    return demoResponse(await (operation==='chat'?generateDocumentation(clean,limits,{template}):updateDocumentation(clean,limits,template)));
  }catch(error){return demoFailure(error);}
}
