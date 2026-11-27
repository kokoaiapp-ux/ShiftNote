"use client";
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { useCallback, useEffect, useMemo, useRef, useState, type ContextType } from 'react';
import { ProductContext, type SavedNote, type NoteVersion } from '@/components/product/ProductProvider';
import { VoiceRequestContext, type VoiceRequest } from '@/components/product/VoiceRequestProvider';
import { CUSTOM_TEMPLATE_ID, getMode, getTemplate } from '@/lib/product-data';
import { demoNote, demoTranscript, type ClinicianWorkspaceData } from '@/lib/enterprise/clinician-workspace';
import { StatusMessage } from '@/components/ui/status-message';

type Props={demo:boolean;initial:ClinicianWorkspaceData;revision?:string;expiresAt?:string;children:React.ReactNode};
function text(message?:UIMessage){return message?.parts.filter(p=>p.type==='text').map(p=>p.text).join('')||'';}
const api='/api/enterprise/clinician/';
export function WorkspaceProvider({demo,initial,revision,expiresAt,children}:Props) {
  const [data,setData]=useState(initial),[theme,setTheme]=useState<'light'|'dark'|'system'>('system');
  const [demoMessages,setDemoMessages]=useState<UIMessage[]>([]),[demoBusy,setDemoBusy]=useState(false);
  const [notice,setNotice]=useState<string|null>(null),[expired,setExpired]=useState(false),[saving,setSaving]=useState(false);
  const dataRef=useRef(data),revisionRef=useRef(revision),lastSaved=useRef(JSON.stringify(initial));
  const savingRef=useRef(false),pendingRef=useRef<ClinicianWorkspaceData|null>(null),storedMessages=useRef(new Set(initial.messages.filter(m=>m.role==='assistant').map(m=>m.id)));
  const generationRef=useRef(0),demoTimer=useRef<ReturnType<typeof setTimeout>|null>(null);
  const transport=useMemo(()=>new DefaultChatTransport({api:api+'chat',credentials:'same-origin'}),[]);
  const chat=useChat({transport,messages:initial.messages});
  const messages=demo?demoMessages:chat.messages,status=demo?(demoBusy?'submitted':'ready'):chat.status;
  const update=useCallback((fn:(value:ClinicianWorkspaceData)=>ClinicianWorkspaceData)=>{const next=fn(dataRef.current);dataRef.current=next;setData(next);},[]);
  const expire=useCallback(()=>{setExpired(true);pendingRef.current=null;dataRef.current={...initial,messages:[],history:[],customTemplates:[]};setData(dataRef.current);},[initial]);
  const flush=useCallback(async()=>{
    if(demo||expired||savingRef.current||!pendingRef.current)return;
    savingRef.current=true;setSaving(true);
    try {
      while(pendingRef.current){
        const workspace=pendingRef.current;pendingRef.current=null;
        const response=await fetch(api+'state',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({workspace,revision:revisionRef.current})});
        if(response.status===401){expire();return;}
        if(!response.ok){pendingRef.current=pendingRef.current||workspace;throw new Error(response.status===409?'Workspace changed in another window. Reload before saving.':'Workspace has not been saved. Retry before closing this window.');}
        const result=await response.json() as {revision:string};revisionRef.current=result.revision;lastSaved.current=JSON.stringify(workspace);setNotice(null);
      }
    }catch(error){setNotice(error instanceof Error?error.message:'Workspace has not been saved.');}
    finally{savingRef.current=false;setSaving(false);}
  },[demo,expire,expired]);
  useEffect(()=>{
    if(demo||expired)return;
    const workspace={...data,messages};
    if(status==='streaming'||status==='submitted'||JSON.stringify(workspace)===lastSaved.current)return;
    pendingRef.current=workspace;
    const timer=setTimeout(()=>void flush(),200);return()=>clearTimeout(timer);
  },[data,demo,expired,flush,messages,status]);
  useEffect(()=>{
    if(!expiresAt||demo)return;
    const timer=setTimeout(expire,Math.max(0,Date.parse(expiresAt)-Date.now()));return()=>clearTimeout(timer);
  },[demo,expire,expiresAt]);
  useEffect(()=>{
    const beforeUnload=(event:BeforeUnloadEvent)=>{if(!demo&&(savingRef.current||pendingRef.current)){event.preventDefault();event.returnValue='';}};
    window.addEventListener('beforeunload',beforeUnload);return()=>window.removeEventListener('beforeunload',beforeUnload);
  },[demo]);
  useEffect(()=>()=>{if(demoTimer.current)clearTimeout(demoTimer.current);generationRef.current++;},[]);
  useEffect(()=>{
    const assistant=[...messages].reverse().find(m=>m.role==='assistant');const preview=text(assistant);
    if(status!=='ready'||!assistant||!preview||storedMessages.current.has(assistant.id))return;
    storedMessages.current.add(assistant.id);
    const now=new Date().toISOString(),selected=dataRef.current;
    queueMicrotask(()=>update(value=>({...value,history:[{id:assistant.id,title:getTemplate(selected.templateId).name,favoriteName:getTemplate(selected.templateId).name,preview,modeId:selected.modeId,templateId:selected.templateId,createdAt:now,lastUpdated:now},...value.history]})));
  },[messages,status,update]);
  const sendDemo=useCallback((input:string)=>{
    if(demoBusy)return;
    const generation=++generationRef.current;
    setDemoMessages(value=>[...value,{id:crypto.randomUUID(),role:'user',parts:[{type:'text',text:input}]}]);setDemoBusy(true);
    demoTimer.current=setTimeout(()=>{if(generation!==generationRef.current)return;setDemoMessages(value=>[...value,{id:crypto.randomUUID(),role:'assistant',parts:[{type:'text',text:demoNote}]}]);setDemoBusy(false);},350);
  },[demoBusy]);
  const sendMessage=(input:string)=>{if(expired)return;if(demo){sendDemo(input);return;}void chat.sendMessage({text:input},{body:{modeId:data.modeId,templateId:data.templateId}});};
  const clearChat=(reset=true)=>{generationRef.current++;if(demoTimer.current)clearTimeout(demoTimer.current);setDemoBusy(false);setDemoMessages([]);void chat.stop();chat.setMessages([]);if(reset)update(value=>({...value,templateId:CUSTOM_TEMPLATE_ID}));};
  const updateHistoryNote=useCallback((id:string,changes:Partial<Pick<SavedNote,'title'|'preview'|'attachments'|'pendingInformation'>>,source:NoteVersion['source']='auto-save')=>{
    update(value=>({...value,history:value.history.map(note=>note.id!==id?note:{...note,...changes,versions:changes.preview!==undefined&&changes.preview!==note.preview?[{id:crypto.randomUUID(),preview:note.preview,savedAt:new Date().toISOString(),source},...(note.versions||[])].slice(0,30):note.versions,lastUpdated:new Date().toISOString()})}));
  },[update]);
  const updateWithAI=async(id:string,newInformation:string,existingNote?:string,operation:'update'|'summarize'='update')=>{
    const note=dataRef.current.history.find(n=>n.id===id);if(!note)throw new Error('Documentation not found.');
    let result=demoNote;
    if(!demo){const response=await fetch(api+'update',{method:'POST',credentials:'same-origin',headers:{'Content-Type':'application/json'},body:JSON.stringify({existingNote:existingNote??note.preview,newInformation,operation,modeId:note.modeId,templateId:note.templateId})});if(response.status===401)expire();if(!response.ok)throw new Error('Unable to update documentation. Reopen your workspace if your session has ended.');result=await response.text();}
    updateHistoryNote(id,{preview:result,pendingInformation:''},'ai');return result;
  };
  const voiceRequest=useCallback<VoiceRequest>(async(body,signal)=>{
    if(demo)return Response.json({text:demoTranscript});
    const response=await fetch(api+'transcribe',{method:'POST',body,signal,credentials:'same-origin'});if(response.status===401)expire();return response;
  },[demo,expire]);
  const unsupported=()=>{throw new Error('This action is not available in the Clinician Workspace.');};
  const value:NonNullable<ContextType<typeof ProductContext>>={
    mode:getMode(data.modeId),template:getTemplate(data.templateId),setMode:id=>update(v=>({...v,modeId:id,templateId:getTemplate(v.templateId).modeIds.includes(id)?v.templateId:CUSTOM_TEMPLATE_ID})),setTemplate:id=>update(v=>({...v,templateId:id})),
    theme,setTheme,compact:false,setCompact:()=>{},primaryColor:'#176b4c',setPrimaryColor:()=>{},recentTemplates:[],favorites:[],history:data.history,historyReadOnly:expired,customTemplates:data.customTemplates,
    addFavorite:unsupported,deleteFavorite:unsupported,duplicateFavorite:unsupported,updateFavorite:unsupported,updateFavoriteWithAI:async()=>unsupported(),
    saveToHistory:note=>update(v=>({...v,history:[note,...v.history.filter(n=>n.id!==note.id)]})),updateHistoryNote,
    updateHistoryWithAI:(id,information,note)=>updateWithAI(id,information,note),summarizeHistory:(id,note)=>updateWithAI(id,'',note,'summarize'),
    saveCustomTemplate:template=>update(v=>({...v,customTemplates:[{...template,id:crypto.randomUUID(),createdAt:new Date().toISOString()},...v.customTemplates]})),deleteHistory:id=>update(v=>({...v,history:v.history.filter(n=>n.id!==id)})),
    messages,status,error:chat.error?new Error('Unable to generate documentation. Check your connection or reopen the workspace.'):undefined,sendMessage,regenerate:()=>{if(demo)sendDemo('Regenerate demonstration note');else void chat.regenerate({body:{modeId:data.modeId,templateId:data.templateId}});},clearChat,
  };
  if(expired)return <div className="grid h-dvh place-items-center p-6"><StatusMessage variant="info">Your workspace session has ended. Reopen ShiftNote from your EHR.</StatusMessage></div>;
  return <ProductContext.Provider value={value}><VoiceRequestContext.Provider value={voiceRequest}>
    {notice&&<StatusMessage variant="error">{notice} <button onClick={()=>void flush()}>Retry save</button></StatusMessage>}
    {!demo&&<p role="status" className="shrink-0 bg-[var(--card)] px-3 py-1 text-[10px] text-[var(--muted-foreground)]">{saving?'Saving workspace…':'History is saved securely for this EHR session.'}</p>}
    {children}
  </VoiceRequestContext.Provider></ProductContext.Provider>;
}
