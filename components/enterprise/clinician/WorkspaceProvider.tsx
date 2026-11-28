"use client";
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState, type ContextType } from 'react';
import { ProductContext, type SavedNote, type NoteVersion } from '@/components/product/ProductProvider';
import { VoiceRequestContext, type VoiceRequest } from '@/components/product/VoiceRequestProvider';
import { CUSTOM_TEMPLATE_ID, getMode, getTemplate } from '@/lib/product-data';
import { parseClinicianWorkspace, type ClinicianWorkspaceData } from '@/lib/enterprise/clinician-workspace';
import { StatusMessage } from '@/components/ui/status-message';
import { useConversationWelcome } from '@/hooks/useConversationWelcome';
import { duplicateEnterpriseNote, upsertEnterpriseNote } from '@/lib/enterprise/documentation';
import { ehrMessages, isSubmissionLocked, type EhrApproval, type EhrReceipt } from '@/lib/enterprise/ehr-submission';

type ApprovedNote={id:string;text:string;approval:EhrApproval};
const SubmissionContext=createContext<{prepare:(id:string,text:string)=>Promise<EhrApproval>;submit:(note:ApprovedNote)=>Promise<EhrReceipt>}|null>(null);
export function useWorkspaceSubmission(){const value=useContext(SubmissionContext);if(!value)throw new Error('Workspace required.');return value;}

type Props={demo:boolean;initial:ClinicianWorkspaceData;revision?:string;expiresAt?:string;children:React.ReactNode};
function text(message?:UIMessage){return message?.parts.filter(p=>p.type==='text').map(p=>p.text).join('')||'';}
export function WorkspaceProvider({demo,initial,revision,expiresAt,children}:Props) {
  const api=demo?'/api/enterprise/clinician-demo/':'/api/enterprise/clinician/';
  const [data,setData]=useState(initial),[theme,setTheme]=useState<'light'|'dark'|'system'>('system');
  const [generationError,setGenerationError]=useState<Error>();
  const [notice,setNotice]=useState<string|null>(null),[expired,setExpired]=useState(false),[saving,setSaving]=useState(false);
  const dataRef=useRef(data),revisionRef=useRef(revision),lastSaved=useRef(JSON.stringify(initial));
  const savingRef=useRef(false),pendingRef=useRef<ClinicianWorkspaceData|null>(null),flushPromise=useRef<Promise<void>|null>(null);
  const ehrBusy=useRef(false),demoApprovals=useRef(new Map<string,{id:string;text:string;expires:number}>()),demoReceipts=useRef(new Map<string,EhrReceipt>());
  const initialAssistant=[...initial.messages].reverse().find(m=>m.role==='assistant');
  const activeId=useRef<string|undefined>(initial.documentationId||initialAssistant?.id);
  const lastAutoSaved=useRef(initialAssistant?initialAssistant.id+text(initialAssistant):'');
  const transport=useMemo(()=>new DefaultChatTransport({api:api+'chat',credentials:'same-origin'}),[api]);
  const chat=useChat({transport,messages:initial.messages,onFinish:({message})=>{if(demo&&!text(message).trim())setGenerationError(new Error('No documentation was returned. Please try again.'));}});
  const messages=chat.messages,status=chat.status;
  const welcome=useConversationWelcome(data.modeId,data.templateId,messages.length>0,initial.messages.length>0);
  const update=useCallback((fn:(value:ClinicianWorkspaceData)=>ClinicianWorkspaceData)=>{const next=fn(dataRef.current);dataRef.current=next;setData(next);},[]);
  const expire=useCallback(()=>{setExpired(true);pendingRef.current=null;dataRef.current={...initial,messages:[],history:[],customTemplates:[]};setData(dataRef.current);},[initial]);
  const flush=useCallback(()=>{
    if(demo)return Promise.resolve();
    if(ehrBusy.current)return Promise.resolve();
    if(expired)return Promise.reject(new Error('Workspace session has ended.'));
    if(flushPromise.current)return flushPromise.current;
    if(!pendingRef.current)return Promise.resolve();
    savingRef.current=true;setSaving(true);
    const task=(async()=>{
    try {
      while(pendingRef.current){
        const workspace=pendingRef.current;pendingRef.current=null;
        const response=await fetch(api+'state',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspace,revision:revisionRef.current})});
        if(response.status===401){expire();throw new Error('Workspace session has ended. Reopen ShiftNote from your EHR.');}
        if(!response.ok){pendingRef.current=pendingRef.current||workspace;throw new Error(response.status===409?'Workspace changed in another window. Reload before saving.':'Workspace has not been saved. Retry before closing this window.');}
        const result=await response.json() as {revision:string;documentRevisions?:{id:string;revision:number}[]};revisionRef.current=result.revision;
        const revisions=new Map(result.documentRevisions?.map(item=>[item.id,item.revision]));
        const acknowledged={...workspace,history:workspace.history.map(note=>({...note,contentRevision:revisions.get(note.id)||note.contentRevision}))};
        lastSaved.current=JSON.stringify(acknowledged);
        // Coalesced keystroke saves may create fewer server revisions than local edits.
        // Only acknowledge the exact saved content, never replace newer local text.
        update(value=>({...value,history:value.history.map(note=>workspace.history.some(saved=>saved.id===note.id&&saved.preview===note.preview)?{...note,contentRevision:revisions.get(note.id)||note.contentRevision}:note)}));setNotice(null);
      }
    }catch(error){setNotice(error instanceof Error?error.message:'Workspace has not been saved.');throw error;}
    finally{savingRef.current=false;setSaving(false);}
    })();
    flushPromise.current=task.finally(()=>{flushPromise.current=null;});return flushPromise.current;
  },[api,demo,expire,expired,update]);
  useEffect(()=>{
    if(demo||expired)return;
    const workspace={...data,messages};
    if(status==='streaming'||status==='submitted'||JSON.stringify(workspace)===lastSaved.current)return;
    pendingRef.current=workspace;
    const timer=setTimeout(()=>void flush().catch(()=>{}),200);return()=>clearTimeout(timer);
  },[data,demo,expired,flush,messages,status]);
  useEffect(()=>{
    if(!expiresAt)return;
    const timer=setTimeout(expire,Math.max(0,Date.parse(expiresAt)-Date.now()));return()=>clearTimeout(timer);
  },[demo,expire,expiresAt]);
  useEffect(()=>{
    const beforeUnload=(event:BeforeUnloadEvent)=>{if(!demo&&(savingRef.current||pendingRef.current)){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',beforeUnload);return()=>window.removeEventListener('beforeunload',beforeUnload);
  },[demo]);
  useEffect(()=>{
    const assistant=[...messages].reverse().find(m=>m.role==='assistant');const preview=text(assistant);
    if(status!=='ready'||!assistant||!preview||lastAutoSaved.current===assistant.id+preview)return;
    lastAutoSaved.current=assistant.id+preview;
    const id=activeId.current||crypto.randomUUID();activeId.current=id;
    const now=new Date().toISOString(),selected=dataRef.current;
    queueMicrotask(()=>update(value=>({...value,documentationId:id,history:upsertEnterpriseNote(value.history,{id,title:getTemplate(selected.templateId).name,favoriteName:getTemplate(selected.templateId).name,preview,modeId:selected.modeId,templateId:selected.templateId,createdAt:now,lastUpdated:now},'ai')})));
  },[messages,status,update]);
  const sendMessage=(input:string)=>{if(expired)return;welcome.start();activeId.current ||= crypto.randomUUID();update(v=>({...v,documentationId:activeId.current}));setGenerationError(undefined);void chat.sendMessage({text:input},{body:{modeId:data.modeId,templateId:data.templateId}});};
  const clearChat=(reset=true)=>{welcome.reset();activeId.current=undefined;lastAutoSaved.current='';setGenerationError(undefined);void chat.stop();chat.setMessages([]);update(value=>({...value,documentationId:undefined,...(reset?{templateId:CUSTOM_TEMPLATE_ID}:{})}));};
  const updateHistoryNote=useCallback((id:string,changes:Partial<Pick<SavedNote,'title'|'preview'|'attachments'|'pendingInformation'>>,source:NoteVersion['source']='auto-save')=>{
    update(value=>{const note=value.history.find(n=>n.id===id);return note?{...value,history:upsertEnterpriseNote(value.history,{...note,...changes,lastUpdated:new Date().toISOString()},source)}:value;});
  },[update]);
  const saveDocument=(preview:string,id=activeId.current)=>{
    if(expired||!preview.trim())throw new Error('No documentation is available to save.');
    if(!id)throw new Error('Start a documentation conversation first.');
    const existing=dataRef.current.history.find(n=>n.id===id);
    if(!existing&&id!==activeId.current)throw new Error('Documentation no longer exists.');
    const now=new Date().toISOString(),selected=dataRef.current;
    const note:SavedNote={id,title:getTemplate(selected.templateId).name,favoriteName:getTemplate(selected.templateId).name,modeId:selected.modeId,templateId:selected.templateId,createdAt:now,...existing,preview,lastUpdated:now};
    update(v=>({...v,history:upsertEnterpriseNote(v.history,note)}));return id;
  };
  const saveReviewedDocumentation=async(id:string|undefined,preview:string)=>{
    const savedId=saveDocument(preview,id);
    if(!demo){pendingRef.current={...dataRef.current,messages:chat.messages};await flush();}
    return savedId;
  };
  const ehrRequest=async(operation:string,body:unknown)=>{
    const response=await fetch(api+operation,{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(response.status===401)throw new Error(ehrMessages.expired);
    const result=await response.json();
    if(!response.ok)throw new Error(result&&typeof result==='object'&&'error' in result&&typeof result.error==='string'?result.error:ehrMessages.disabled);
    return result;
  };
  const prepareEhr=async(id:string,preview:string):Promise<EhrApproval>=>{
    if(expired)throw new Error(ehrMessages.expired);
    if(demo){
      if(isSubmissionLocked(demoReceipts.current.get(id)))throw new Error(ehrMessages.changed);
      demoApprovals.current.clear();const ticket=crypto.randomUUID();demoApprovals.current.set(ticket,{id,text:preview,expires:Date.now()+120000});
      return {ticket,destination:{ehr:'Simulated EHR (demo only)',patient:'Alex Morgan · Fictional patient DEMO-001',encounter:'Fictional demonstration visit DEMO-VISIT-001'}};
    }
    pendingRef.current={...dataRef.current,messages:chat.messages};await flush();
    return await ehrRequest('ehr-prepare',{documentId:id,text:preview}) as EhrApproval;
  };
  const submitEhr=async({id,text:preview,approval}:ApprovedNote):Promise<EhrReceipt>=>{
    if(expired)throw new Error(ehrMessages.expired);
    if(ehrBusy.current)throw new Error('A submission is already in progress.');
    if(demo){
      const reviewed=demoApprovals.current.get(approval.ticket),prior=demoReceipts.current.get(id);
      if(prior)return prior;
      if(!reviewed||reviewed.id!==id||reviewed.text!==preview||reviewed.expires<=Date.now())throw new Error('Review approval expired. Review the documentation again.');
      demoApprovals.current.delete(approval.ticket);
    }
    await saveReviewedDocumentation(id,preview);
    const saved=dataRef.current.history.find(note=>note.id===id);
    if(!saved)throw new Error('Documentation no longer exists.');
    ehrBusy.current=true;
    const setReceipt=(receipt:EhrReceipt)=>update(v=>({...v,history:v.history.map(n=>n.id===id?{...n,ehrReceipt:receipt}:n)}));
    const initialReceipt:EhrReceipt={submissionId:crypto.randomUUID(),state:'sending',revision:saved.contentRevision||1,at:new Date().toISOString()};
    setReceipt(initialReceipt);
    try{
      if(demo){
        demoReceipts.current.set(id,initialReceipt);
        await new Promise<void>(resolve=>setTimeout(resolve,650));
        const receipt:EhrReceipt={...initialReceipt,state:'simulated'};demoReceipts.current.set(id,receipt);setReceipt(receipt);return receipt;
      }
      const receipt=await ehrRequest('ehr-submit',{ticket:approval.ticket,approved:true}) as EhrReceipt;
      setReceipt(receipt);return receipt;
    }catch(error){
      // A lost browser response is never evidence of non-creation.
      setReceipt({...initialReceipt,state:'uncertain'});
      throw new Error(error instanceof Error&&error.message===ehrMessages.expired?ehrMessages.expired:ehrMessages.uncertain);
    }finally{
      if(!demo){
        try{
          const response=await fetch(api+'state',{credentials:'same-origin',cache:'no-store'});
          if(!response.ok)throw new Error();
          const current=await response.json() as {revision:string;workspace:ClinicianWorkspaceData};
          // A receipt changes the session revision, but must not grant a stale tab permission
          // to overwrite another tab's History/messages using that newer revision.
          if(JSON.stringify(parseClinicianWorkspace(current.workspace))!==JSON.stringify(parseClinicianWorkspace(JSON.parse(lastSaved.current))))throw new Error('Concurrent workspace change');
          revisionRef.current=current.revision;
          const receipt=current.workspace.history.find(n=>n.id===id)?.ehrReceipt;
          if(receipt)setReceipt(receipt);
          pendingRef.current={...dataRef.current,messages:chat.messages};
        }catch{setNotice('Submission status could not be refreshed. Reopen the workspace before further submissions.');}
      }
      ehrBusy.current=false;
      if(!demo)void flush().catch(()=>{});
    }
  };
  const updateWithAI=async(id:string,newInformation:string,existingNote?:string,operation:'update'|'summarize'='update')=>{
    const note=dataRef.current.history.find(n=>n.id===id);if(!note)throw new Error('Documentation not found.');
    const response=await fetch(api+'update',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({existingNote:existingNote??note.preview,newInformation,operation,modeId:note.modeId,templateId:note.templateId})});if(response.status===401)expire();if(!response.ok)throw new Error(demo?'Unable to update documentation. The demo may have reached its usage limit.':'Unable to update documentation. Reopen your workspace if your session has ended.');const result=await response.text();
    if(!result.trim())throw new Error('No documentation was returned. Your original note has not been changed.');
    updateHistoryNote(id,{preview:result,pendingInformation:''},'ai');return result;
  };
  const voiceRequest=useCallback<VoiceRequest>(async(body,signal)=>{
    const response=await fetch(api+'transcribe',{method:'POST',body,signal,credentials:'same-origin'});if(response.status===401)expire();return response;
  },[api,expire]);
  const unsupported=()=>{throw new Error('This action is not available in the Clinician Workspace.');};
  const value:NonNullable<ContextType<typeof ProductContext>>={
    welcomeMessage:welcome.text,welcomeAnimation:welcome.animation,documentationId:data.documentationId,saveCurrentDocumentation:preview=>{saveDocument(preview);},saveReviewedDocumentation:async(id,preview)=>{await saveReviewedDocumentation(id,preview);},
    duplicateHistory:(id,preview)=>{const note=dataRef.current.history.find(n=>n.id===id);if(note)update(v=>({...v,history:[duplicateEnterpriseNote(note,preview),...v.history]}));},
    mode:getMode(data.modeId),template:getTemplate(data.templateId),setMode:id=>{welcome.selectionChanged();update(v=>({...v,modeId:id,templateId:getTemplate(v.templateId).modeIds.includes(id)?v.templateId:CUSTOM_TEMPLATE_ID}));},setTemplate:id=>{welcome.selectionChanged();update(v=>({...v,templateId:id}));},
    theme,setTheme,compact:false,setCompact:()=>{},primaryColor:'#176b4c',setPrimaryColor:()=>{},recentTemplates:[],favorites:[],history:data.history,historyReadOnly:expired,customTemplates:data.customTemplates,
    addFavorite:unsupported,deleteFavorite:unsupported,duplicateFavorite:unsupported,updateFavorite:unsupported,updateFavoriteWithAI:async()=>unsupported(),
    saveToHistory:note=>update(v=>({...v,history:upsertEnterpriseNote(v.history,note)})),updateHistoryNote,
    updateHistoryWithAI:(id,information,note)=>updateWithAI(id,information,note),summarizeHistory:(id,note)=>updateWithAI(id,'',note,'summarize'),
    saveCustomTemplate:template=>update(v=>({...v,customTemplates:[{...template,id:crypto.randomUUID(),createdAt:new Date().toISOString()},...v.customTemplates]})),deleteHistory:id=>update(v=>({...v,history:v.history.filter(n=>n.id!==id)})),
    messages,status,error:chat.error?new Error(demo?'Unable to generate documentation. The demo may have reached its usage limit; try again later.':'Unable to generate documentation. Check your connection or reopen the workspace.'):generationError,sendMessage,regenerate:()=>{setGenerationError(undefined);void chat.regenerate({body:{modeId:data.modeId,templateId:data.templateId}});},clearChat,
  };
  if(expired)return <div className="grid h-dvh place-items-center p-6"><StatusMessage variant="info">{demo?'Your demo session has ended. Reload the demo to continue.':'Your workspace session has ended. Reopen ShiftNote from your EHR.'}</StatusMessage></div>;
  return <ProductContext.Provider value={value}><VoiceRequestContext.Provider value={voiceRequest}>
    {notice&&<StatusMessage variant="error">{notice} <button onClick={()=>void flush().catch(()=>{})}>Retry save</button></StatusMessage>}
    {!demo&&<p role="status" className="shrink-0 bg-[var(--card)] px-3 py-1 text-[10px] text-[var(--muted-foreground)]">{saving?'Saving workspace…':'History is saved securely for this EHR session.'}</p>}
    <SubmissionContext.Provider value={{prepare:prepareEhr,submit:submitEhr}}>{children}</SubmissionContext.Provider>
  </VoiceRequestContext.Provider></ProductContext.Provider>;
}
