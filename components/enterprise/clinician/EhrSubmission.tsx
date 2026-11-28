"use client";
import { createContext, useContext, useEffect, useRef, useState } from 'react';
import { LoaderCircle, Send, X } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { StatusMessage } from '@/components/ui/status-message';
import type { SavedNote } from '@/components/product/ProductProvider';
import { ehrMessages, isSubmissionLocked, receiptMessage, type EhrApproval, type EhrReceipt } from '@/lib/enterprise/ehr-submission';

type Pending={id:string;text:string;approval:EhrApproval};
type SubmissionContext={open:(text:string,id?:string)=>void;busyId?:string;notes:SavedNote[]};
const Context=createContext<SubmissionContext|null>(null);
export const useEhrSubmission=()=>useContext(Context);
export function EhrSubmissionProvider({children,notes,prepare,submit}:{children:React.ReactNode;notes:SavedNote[];prepare:(id:string,text:string)=>Promise<EhrApproval>;submit:(pending:Pending)=>Promise<EhrReceipt>}){
  const [pending,setPending]=useState<Pending|null>(null),[busyId,setBusyId]=useState<string>(),[message,setMessage]=useState('');
  const lock=useRef(false),dialog=useRef<HTMLDialogElement>(null),returnFocus=useRef<HTMLElement|null>(null);
  useEffect(()=>{
    if(pending){returnFocus.current=document.activeElement as HTMLElement;dialog.current?.showModal();}
    else returnFocus.current?.focus();
  },[pending]);
  const open=async(text:string,id?:string)=>{
    if(lock.current||pending||!id||!text.trim())return;
    const receipt=notes.find(n=>n.id===id)?.ehrReceipt;
    if(isSubmissionLocked(receipt)){setMessage(receiptMessage(receipt!));return;}
    lock.current=true;setBusyId(id);setMessage('');
    try{const approval=await prepare(id,text);setPending({id,text,approval});}
    catch(error){setMessage(error instanceof Error?error.message:ehrMessages.disabled);}
    finally{lock.current=false;setBusyId(undefined);}
  };
  const confirm=async()=>{
    if(!pending||lock.current)return;
    lock.current=true;setBusyId(pending.id);
    try{setMessage(receiptMessage(await submit(pending)));}
    catch(error){setMessage(error instanceof Error?error.message:ehrMessages.uncertain);}
    finally{lock.current=false;setBusyId(undefined);setPending(null);}
  };
  return <Context.Provider value={{open,busyId,notes}}>
    {message&&<StatusMessage variant="info">{message}<button aria-label="Dismiss EHR message" className="ml-3" onClick={()=>setMessage('')}><X className="size-3" /></button></StatusMessage>}
    {children}
    {pending&&<dialog ref={dialog} aria-labelledby="ehr-confirm-title" aria-describedby="ehr-confirm-description" onCancel={event=>{event.preventDefault();if(!lock.current)setPending(null);}} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 text-[var(--foreground)] shadow-2xl backdrop:bg-black/35 backdrop:backdrop-blur-sm">
      <h3 id="ehr-confirm-title" className="font-semibold">Send to EHR</h3>
      <p id="ehr-confirm-description" className="mt-3 text-sm text-[var(--muted-foreground)]">Confirm that you have reviewed this documentation and that it is accurate and ready to be sent to the patient&apos;s chart.</p>
      <dl className="mt-4 space-y-2 text-xs">
        <div><dt className="text-[var(--muted-foreground)]">Connected EHR</dt><dd>{pending.approval.destination.ehr}</dd></div>
        <div><dt className="text-[var(--muted-foreground)]">Patient/resident</dt><dd>{pending.approval.destination.patient}</dd></div>
        {pending.approval.destination.encounter&&<div><dt className="text-[var(--muted-foreground)]">Encounter/visit</dt><dd>{pending.approval.destination.encounter}</dd></div>}
      </dl>
      <div className="mt-6 flex flex-wrap justify-end gap-3"><Button variant="outline" disabled={!!busyId} onClick={()=>setPending(null)}>Cancel</Button><Button disabled={!!busyId} onClick={()=>void confirm()}>{busyId?<><LoaderCircle className="size-3.5 animate-spin" />Sending to EHR…</>:'Confirm & Send'}</Button></div>
    </dialog>}
  </Context.Provider>;
}
// Only rendered in Enterprise; Professional buttons/actions remain unchanged.
export function EhrSendButton({id,text,onClick,disabled=false}:{id?:string;text:string;onClick:()=>void;disabled?:boolean}){
  const context=useEhrSubmission(),note=context?.notes.find(n=>n.id===id),receipt=note?.ehrReceipt;
  const busy=!!id&&context?.busyId===id,locked=isSubmissionLocked(receipt);
  const changed=receipt&&['sent','simulated'].includes(receipt.state)&&(receipt.revision!==note?.contentRevision||text!==note?.preview);
  const label=busy?'Sending to EHR…':receipt?.state==='sent'?'Sent to EHR':receipt?.state==='simulated'?'Demo: Sent':receipt?.state==='uncertain'||receipt?.state==='sending'?'Verify in EHR':receipt?.state==='failed'?'Retry':'Send to EHR';
  return <><Button size="sm" disabled={disabled||busy||locked} onClick={onClick} title={changed?ehrMessages.changed:receipt?receiptMessage(receipt):undefined}>{busy?<LoaderCircle className="size-3.5 animate-spin" />:<Send className="size-3.5" />}{label}</Button>{changed&&<span role="status" className="text-xs text-[var(--muted-foreground)]">Edited locally since submission; EHR version unchanged.</span>}</>;
}
