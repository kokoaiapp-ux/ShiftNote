"use client";
import { useChat } from '@ai-sdk/react';
import { DefaultChatTransport, type UIMessage } from 'ai';
import { createContext, useContext, useCallback, useEffect, useMemo, useRef, useState, type ContextType } from 'react';
import { ProductContext, type SavedNote } from '@/components/product/ProductProvider';
import { VoiceRequestContext, type VoiceRequest } from '@/components/product/VoiceRequestProvider';
import { CUSTOM_TEMPLATE_ID, getMode, getTemplate } from '@/lib/product-data';
import type { ClinicianWorkspaceData } from '@/lib/enterprise/clinician-workspace';
import { StatusMessage } from '@/components/ui/status-message';
import { useConversationWelcome } from '@/hooks/useConversationWelcome';
import { ehrMessages, isSubmissionLocked, type EhrApproval, type EhrReceipt } from '@/lib/enterprise/ehr-submission';
import { useAutoWorkflow } from '@/hooks/useAutoWorkflow';
import { finalAutoText } from '@/lib/auto-generate/workflow';
import type { ReviewedDocument } from '@/lib/server/ehr/submission';
import type { CustomTemplate } from '@/lib/product-data';
import { DiscardDraftDialog } from '@/components/product/DiscardDraftDialog';

type ApprovedNote={id:string;text:string;approval:EhrApproval};
const SubmissionContext=createContext<{notes:SavedNote[];prepare:(id:string,text:string)=>Promise<EhrApproval>;submit:(note:ApprovedNote)=>Promise<EhrReceipt>}|null>(null);
export function useWorkspaceSubmission(){const value=useContext(SubmissionContext);if(!value)throw new Error('Workspace required.');return value;}
type Props={demo:boolean;initial:ClinicianWorkspaceData;contextBinding?:string;requiredFields?:string[];expiresAt?:string;children:React.ReactNode};
function text(message?:UIMessage){return message?.parts.filter(p=>p.type==='text').map(p=>p.text).join('')||'';}
export function WorkspaceProvider({demo,initial,contextBinding,requiredFields=[],expiresAt,children}:Props) {
  const autoWorkflow=useAutoWorkflow();
  const api=demo?'/api/enterprise/clinician-demo/':'/api/enterprise/clinician/';
  // Clinical content exists only in these mounted React states. Never restore older session notes.
  const [data,setData]=useState({...initial,messages:[],history:[],documentationId:undefined} as ClinicianWorkspaceData);
  const [theme,setTheme]=useState<'light'|'dark'|'system'>('system');
  const [expired,setExpired]=useState(false),[generationError,setGenerationError]=useState<Error>();
  const [receipts,setReceipts]=useState<SavedNote[]>([]);
  const [contentVersion,setContentVersion]=useState(0);
  const [discardReset,setDiscardReset]=useState<boolean|null>(null);
  const alive=useRef(true),epoch=useRef(0),ehrBusy=useRef(false);
  const approvals=useRef(new Map<string,{document:ReviewedDocument;expires:number}>());
  const receiptMap=useRef(new Map<string,EhrReceipt>());
  const usageIds=useRef(new Set<string>());
  const activeId=useRef<string|undefined>(undefined);
  const headers=useMemo(()=>{const value:Record<string,string>={};if(!demo)value['X-Workspace-Context']=contextBinding||'';return value;},[demo,contextBinding]);
  const transport=useMemo(()=>new DefaultChatTransport({api:api+'chat',credentials:'same-origin',headers}),[api,headers]);
  const chat=useChat({transport,onFinish:({message})=>{if(!text(message).trim())setGenerationError(new Error('No documentation was returned. Please try again.'));}});
  const messages=chat.messages,status=chat.status;
  const welcome=useConversationWelcome(data.modeId,data.templateId,messages.length>0,false);
  const clearContent=useRef<()=>void>(()=>{});
  useEffect(()=>{clearContent.current=()=>{epoch.current++;setContentVersion(v=>v+1);void chat.stop();chat.setMessages([]);autoWorkflow.clear();activeId.current=undefined;approvals.current.clear();setData(v=>({...v,messages:[],history:[],documentationId:undefined}));};},[chat,autoWorkflow]);
  useEffect(()=>{if(expired&&messages.length)queueMicrotask(()=>chat.setMessages([]));},[expired,messages.length,chat]);
  const expire=useCallback(()=>{alive.current=false;clearContent.current();receiptMap.current.clear();setReceipts([]);setExpired(true);},[]);
  useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
  useEffect(()=>{
    const draft=autoWorkflow.draft;if(demo||!draft||expired||usageIds.current.has(draft.id))return;
    usageIds.current.add(draft.id);
    void fetch(api+'usage',{method:'POST',credentials:'same-origin',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify({event:'auto_generate_used',id:draft.id,modeId:draft.template.modeId,templateId:draft.template.id})}).catch(()=>{});
  },[api,autoWorkflow.draft,demo,expired,headers]);
  useEffect(()=>{
    if(!expiresAt)return;
    const timer=setTimeout(expire,Math.max(0,Date.parse(expiresAt)-Date.now()));return()=>clearTimeout(timer);
  },[expire,expiresAt]);
  useEffect(()=>{
    if(demo||expired)return;
    let pending=false;
    const check=async()=>{if(pending)return;pending=true;try{
      const response=await fetch(api+'context',{credentials:'same-origin',cache:'no-store'});
      if(response.status===401||response.status===403){expire();return;}
      if(!response.ok)return;
      const current=await response.json() as {contextBinding:string;expiresAt:string};
      if(current.contextBinding!==contextBinding||Date.parse(current.expiresAt)<=Date.now())expire();
    }catch{/* Network failure is not permission to submit; each API request reauthorizes. */}finally{pending=false;}};
    const interval=setInterval(()=>void check(),15000);
    const focus=()=>void check();window.addEventListener('focus',focus);
    return()=>{clearInterval(interval);window.removeEventListener('focus',focus);};
  },[api,contextBinding,demo,expire,expired]);
  useEffect(()=>{
    const beforeUnload=(event:BeforeUnloadEvent)=>{if(messages.length||autoWorkflow.draft){event.preventDefault();event.returnValue='';}};
    // Returning from the browser back-forward cache must not recover clinical content.
    const pageHide=()=>expire();
    window.addEventListener('beforeunload',beforeUnload);window.addEventListener('pagehide',pageHide);
    return()=>{window.removeEventListener('beforeunload',beforeUnload);window.removeEventListener('pagehide',pageHide);};
  },[messages.length,autoWorkflow.draft,expire]);
  const request=async(operation:string,body:unknown)=>{
    if(!alive.current||expired)throw new Error(ehrMessages.expired);
    const current=epoch.current;
    const response=await fetch(api+operation,{method:'POST',credentials:'same-origin',headers:{...headers,'Content-Type':'application/json'},body:JSON.stringify(body)});
    if(response.status===401){expire();throw new Error(ehrMessages.expired);}
    if(!alive.current||current!==epoch.current)throw new Error(ehrMessages.expired);
    if(!response.ok){const result=await response.json().catch(()=>null) as {error?:string}|null;if(result?.error?.startsWith('The verified chart context changed'))expire();throw new Error(typeof result?.error==='string'?result.error:'Unable to complete this request.');}
    return response;
  };
  const sendMessage=(input:string)=>{
    if(expired)return;welcome.start();activeId.current ||= crypto.randomUUID();setData(v=>({...v,documentationId:activeId.current}));setGenerationError(undefined);
    void chat.sendMessage({text:input},{body:{modeId:data.modeId,templateId:data.templateId,requestId:crypto.randomUUID()}});
  };
  const clearChat=(reset=true)=>{
    if(messages.length||autoWorkflow.draft){setDiscardReset(reset);return;}
    clearContent.current();welcome.reset();setGenerationError(undefined);if(reset)setData(v=>({...v,templateId:CUSTOM_TEMPLATE_ID}));
  };
  const currentDocument=(id:string,preview:string):ReviewedDocument=>{
    if(autoWorkflow.draft?.id===id){const d=autoWorkflow.draft;if(finalAutoText(d,requiredFields)!==preview)throw new Error(ehrMessages.changed);return {id,text:preview,version:d.revision,mode:d.template.modeId,template:d.template.id};}
    const last=[...chat.messages].reverse().find(message=>message.role==='assistant');
    if(id!==activeId.current||preview!==text(last)||status!=='ready')throw new Error(ehrMessages.changed);
    return {id,text:preview,version:chat.messages.filter(m=>m.role==='assistant').length||1,mode:data.modeId,template:data.templateId};
  };
  const prepareEhr=async(id:string,preview:string):Promise<EhrApproval>=>{
    if(!alive.current||expired)throw new Error(ehrMessages.expired);
    if(isSubmissionLocked(receiptMap.current.get(id)))throw new Error(ehrMessages.changed);
    const document=currentDocument(id,preview);
    const approval=demo?{ticket:crypto.randomUUID(),destination:{ehr:'Simulated EHR (demo only)',patient:'Alex Morgan · Fictional patient DEMO-001',encounter:'Fictional demonstration visit DEMO-VISIT-001'}}:await (await request('ehr-prepare',{document})).json() as EhrApproval;
    approvals.current.clear();approvals.current.set(approval.ticket,{document,expires:Date.now()+120000});return approval;
  };
  const submitEhr=async({id,text:preview,approval}:ApprovedNote):Promise<EhrReceipt>=>{
    if(!alive.current||expired)throw new Error(ehrMessages.expired);
    if(ehrBusy.current)throw new Error('A submission is already in progress.');
    const document=currentDocument(id,preview),reviewed=approvals.current.get(approval.ticket);
    if(!reviewed||reviewed.expires<=Date.now()||JSON.stringify(reviewed.document)!==JSON.stringify(document))throw new Error('Documentation changed or review expired. Review it again.');
    const prior=receiptMap.current.get(id);if(isSubmissionLocked(prior))return prior!;
    ehrBusy.current=true;approvals.current.delete(approval.ticket);
    const initialReceipt:EhrReceipt={submissionId:crypto.randomUUID(),state:'sending',revision:document.version,at:new Date().toISOString()};
    const setReceipt=(receipt:EhrReceipt)=>{receiptMap.current.set(id,receipt);setReceipts(v=>[...v.filter(n=>n.id!==id),{id,preview:'',title:'',favoriteName:'',modeId:document.mode,templateId:document.template,createdAt:receipt.at,lastUpdated:receipt.at,contentRevision:document.version,ehrReceipt:receipt}]);};
    setReceipt(initialReceipt);
    try{
      const receipt:EhrReceipt=demo?await new Promise(resolve=>setTimeout(()=>resolve({...initialReceipt,state:'simulated'}),650)):await (await request('ehr-submit',{ticket:approval.ticket,approved:true,document})).json();
      if(!alive.current)throw new Error(ehrMessages.expired);
      setReceipt(receipt);
      if(receipt.state==='sent'||receipt.state==='simulated'){clearContent.current();welcome.reset();}
      return receipt;
    }catch(error){if(alive.current)setReceipt({...initialReceipt,state:'uncertain'});throw error;}
    finally{ehrBusy.current=false;}
  };
  const voiceRequest=useCallback<VoiceRequest>(async(body,signal)=>{
    if(!alive.current)throw new Error(ehrMessages.expired);
    const response=await fetch(api+'transcribe',{method:'POST',headers,body,signal,credentials:'same-origin'});
    if(response.status===401||response.status===409)expire();return response;
  },[api,expire,headers]);
  const unsupported=()=>{throw new Error('This action is not available in the Clinician Workspace.');};
  const value:NonNullable<ContextType<typeof ProductContext>>={
    welcomeMessage:welcome.text,welcomeAnimation:welcome.animation,documentationId:data.documentationId,
    mode:getMode(data.modeId),template:getTemplate(data.templateId),setMode:id=>{welcome.selectionChanged();setData(v=>({...v,modeId:id,templateId:CUSTOM_TEMPLATE_ID}));},setTemplate:id=>{welcome.selectionChanged();setData(v=>({...v,templateId:id}));},
    theme,setTheme,compact:false,setCompact:()=>{},primaryColor:'#176b4c',setPrimaryColor:()=>{},recentTemplates:[],history:[],historyReadOnly:true,customTemplates:data.customTemplates,
    saveToHistory:unsupported,updateHistoryNote:unsupported,updateHistoryWithAI:async()=>unsupported(),summarizeHistory:async()=>unsupported(),deleteHistory:unsupported,
    messages,status,error:chat.error?new Error(demo?'Unable to generate documentation. The demo may have reached its usage limit; try again later.':'Unable to generate documentation. Check your connection or reopen the workspace.'):generationError,sendMessage,regenerate:()=>{setGenerationError(undefined);void chat.regenerate({body:{modeId:data.modeId,templateId:data.templateId}});},clearChat,
  };
  if(expired)return <div className="grid h-dvh place-items-center p-6"><StatusMessage variant="info">{demo?'Your demo session has ended. Reload the demo to continue.':'Your workspace session has ended or chart context changed. Reopen ShiftNote from your EHR.'}</StatusMessage></div>;
  const custom=data.customTemplates.find(template=>template.id===data.templateId);
  const extended={...value,autoWorkflow,workspaceContentEpoch:contentVersion,requiredClinicalFields:requiredFields,template:custom?{id:custom.id,name:custom.name,modeIds:[custom.modeId],description:custom.description,icon:'FileText',examples:[]}:value.template,
    setMode:(id:string)=>{value.setMode(id);autoWorkflow.useTemplate();},
    createGenericTemplate:async(purposeId:string,existingId?:string)=>{const template=await(await request('templates',{id:existingId||crypto.randomUUID(),definition:{version:1,purposeId},reviewed:true})).json() as CustomTemplate;setData(v=>({...v,customTemplates:[template,...v.customTemplates.filter(t=>t.id!==template.id)]}));},
    setTemplate:(id:string)=>{value.setTemplate(id);autoWorkflow.select(id);},
    editDocumentation:async(text:string,instructions:string,operation:'update'|'summarize',modeId:string,templateId:string)=>{
      const current=epoch.current,response=await request('update',{existingNote:text,newInformation:instructions,operation,modeId,templateId});
      const result=await response.text();if(!alive.current||current!==epoch.current)throw new Error(ehrMessages.expired);return result;
    },
  };
  return <ProductContext.Provider value={extended}><VoiceRequestContext.Provider value={voiceRequest}>
    {discardReset!==null&&<DiscardDraftDialog onCancel={()=>setDiscardReset(null)} onConfirm={()=>{clearContent.current();welcome.reset();setGenerationError(undefined);if(discardReset)setData(v=>({...v,templateId:CUSTOM_TEMPLATE_ID}));setDiscardReset(null);}} />}
    <SubmissionContext.Provider value={{notes:receipts,prepare:prepareEhr,submit:submitEhr}}>{children}</SubmissionContext.Provider>
  </VoiceRequestContext.Provider></ProductContext.Provider>;
}
