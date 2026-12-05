"use client";
import { useEffect, useRef, useState } from 'react';
import { AlignLeft, ArrowLeft, Copy, FilePenLine, Pencil, RefreshCw, Sparkles, X } from 'lucide-react';
import { useProduct } from './ProductProvider';
import { Button } from '@/components/ui/button';
import { StatusMessage } from '@/components/ui/status-message';
import { UpdateVoiceRecorder } from './UpdateVoiceRecorder';
import { GenerationIndicator } from './GenerationIndicator';
import { EhrSendButton } from '@/components/enterprise/clinician/EhrSubmission';
import { approveAutoDraft, editAutoDraft, finalAutoText, nextAutoVariation, updateAutoField } from '@/lib/auto-generate/workflow';
import type { FieldChoice } from '@/lib/auto-generate/catalog';
import { validateAutoAiEdit } from '@/lib/auto-generate/clinical-safety';
import { getMode } from '@/lib/product-data';
import { DiscardDraftDialog } from './DiscardDraftDialog';

export function AutoGenerateWorkspace({onSendToEhr}:{onSendToEhr?:(text:string,id?:string)=>void}){
  const product=useProduct(),flow=product.autoWorkflow!;
  const [error,setError]=useState(''),[busy,setBusy]=useState(false),[voiceBusy,setVoiceBusy]=useState(false),[instructions,setInstructions]=useState(''),[editing,setEditing]=useState(false),[copied,setCopied]=useState(false);
  const [replace,setReplace]=useState<null|(()=>void)>(null);
  const draft=flow.draft!;
  const reviewed=draft.approvedRevision===draft.revision;
  const changeField=(id:string,value:FieldChoice)=>{
    const apply=()=>flow.setDraft(current=>current?updateAutoField(current,id,value,true):null);
    if(draft.edited){setReplace(()=>apply);return;}apply();
  };
  const regenerate=()=>{
    const apply=()=>flow.setDraft(current=>current?nextAutoVariation(current,true):null);
    if(draft.edited){setReplace(()=>apply);return;}apply();
  };
  const update=async(information:string,operation:'update'|'summarize'='update')=>{
    if(busy||!product.editDocumentation)return;
    setBusy(true);setError('');
    try{
      const text=await product.editDocumentation(draft.text,information,operation,draft.template.modeId,draft.template.id);
      if(!text.trim())throw new Error('No documentation was returned. Your original draft is unchanged.');
      validateAutoAiEdit(draft.text,text,information);
      flow.setDraft(current=>current&&current.id===draft.id&&current.revision===draft.revision?editAutoDraft(current,text):current);setInstructions('');
    }catch(error){setError(error instanceof Error?error.message:'Unable to update documentation.');}finally{setBusy(false);}
  };
  const copy=async()=>{try{await navigator.clipboard.writeText(finalAutoText(draft,product.requiredClinicalFields));setCopied(true);setTimeout(()=>setCopied(false),2000);setError('');}catch(error){setError(error instanceof Error?error.message:'Unable to copy.');}};
  return <section aria-label="Auto Generate documentation" className="h-full min-h-0 overflow-y-auto p-3 sm:p-5">
    <Button variant="ghost" size="sm" disabled={busy} onClick={flow.back}><ArrowLeft className="size-4" />Back</Button>
    <header className="mt-3"><h1 className="text-lg font-semibold">Auto Generate</h1><p className="mt-1 text-sm">{draft.template.name}</p><p className="text-xs text-[var(--muted-foreground)]">{getMode(draft.template.modeId).name} · {draft.index+1} of 20</p></header>
    {!reviewed&&<StatusMessage className="mt-3" variant="warning">Unverified draft. Review, complete or remove every clinical statement. Only document the care and findings you can confirm.</StatusMessage>}
    {error&&<StatusMessage className="mt-3" variant="error">{error}</StatusMessage>}
    <div className="mt-4 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4">
      {busy?<GenerationIndicator />:editing?<textarea aria-label="Edit documentation" className="min-h-56 w-full resize-y bg-transparent text-sm leading-6 outline-none" value={draft.text} onChange={event=>flow.setDraft(current=>current?editAutoDraft(current,event.target.value):null)} />:<p className="whitespace-pre-wrap break-words text-sm leading-6">{draft.text}</p>}
    </div>
    <div className="mt-3 flex flex-wrap gap-1">
      <Button variant="ghost" size="sm" disabled={busy} onClick={()=>void copy()}><Copy className="size-3.5" />{copied?'Copied':'Copy'}</Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={()=>setEditing(!editing)}><Pencil className="size-3.5" />Edit</Button>
      <Button variant="ghost" size="sm" disabled={busy} onClick={regenerate}><RefreshCw className="size-3.5" />Regenerate</Button>
      <Button variant="ghost" size="sm" disabled={busy||voiceBusy} onClick={()=>void update('','summarize')}><AlignLeft className="size-3.5" />Summarize</Button>
      {onSendToEhr&&<EhrSendButton id={draft.id} text={draft.text} disabled={busy} onClick={()=>{try{onSendToEhr(finalAutoText(draft,product.requiredClinicalFields),draft.id);}catch(error){setError(error instanceof Error?error.message:'Review documentation first.');}}} />}
    </div>
    <label className="mt-4 flex items-start gap-2 text-xs"><input type="checkbox" disabled={busy||voiceBusy} checked={reviewed} onChange={event=>{try{flow.setDraft(event.target.checked?approveAutoDraft(draft,product.requiredClinicalFields):{...draft,approvedRevision:null});setError('');}catch(error){setError(error instanceof Error?error.message:'Complete the documentation.');}}} />I reviewed this exact version and confirm that it accurately reflects the findings, care provided and clinical actions performed.</label>
    <div hidden={reviewed}>
    <div className="mt-5 space-y-4">{draft.template.fields.map(field=>{
      const current=draft.fields[field.id]||{choice:null,value:''};
      const required=field.required||product.requiredClinicalFields?.includes(field.id);
      return <fieldset key={field.id} disabled={busy} className="rounded-xl border border-[var(--border)] p-3"><legend className="px-1 text-xs font-medium">{field.label}{required?' (required)':''}</legend>
        <div className="flex flex-wrap gap-3 text-xs"><label className="flex items-center gap-1.5"><input type="radio" name={`${draft.id}-${field.id}`} checked={current.choice==='include'} onChange={()=>changeField(field.id,{...current,choice:'include'})} />Include in documentation</label><label className="flex items-center gap-1.5"><input disabled={required} type="radio" name={`${draft.id}-${field.id}`} checked={current.choice==='exclude'} onChange={()=>changeField(field.id,{...current,choice:'exclude'})} />Do not include</label></div>
        {current.choice==='include'&&<textarea aria-label={field.label} placeholder={field.placeholder} value={current.value} onChange={event=>changeField(field.id,{...current,value:event.target.value})} className="mt-3 min-h-20 w-full rounded-lg border border-[var(--border)] bg-[var(--background)] p-3 text-sm outline-none focus:border-[var(--primary)]" />}
      </fieldset>;
    })}</div>
    </div>
    <section className="mt-5 rounded-xl border border-[var(--border)] bg-[var(--card)] p-4"><h2 className="text-sm font-semibold">Edit with AI</h2><textarea aria-label="Edit with AI instructions" placeholder="Describe what you would like to add or change..." value={instructions} disabled={busy} onChange={event=>setInstructions(event.target.value)} className="mt-3 min-h-24 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-sm outline-none focus:border-[var(--primary)]" /><UpdateVoiceRecorder disabled={busy} onBusyChange={setVoiceBusy} onSend={async transcript=>{setInstructions(transcript);await update(transcript);}} /><Button className="mt-3 ml-2" disabled={busy||voiceBusy||!instructions.trim()} onClick={()=>void update(instructions)}><Sparkles className="size-4" />Edit with AI</Button></section>
    {replace&&<div role="dialog" aria-modal="true" aria-label="Replace edited wording?" className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-4"><div className="max-w-sm rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5"><h2 className="font-semibold">Replace edited wording?</h2><p className="mt-3 text-sm">Your manual or AI-assisted wording cannot be transferred automatically. Your entered clinical fields will be retained.</p><div className="mt-5 flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={()=>setReplace(null)}>Keep edits</Button><Button onClick={()=>{replace();setReplace(null);}}>Replace wording</Button></div></div></div>}
  </section>;
}

export function DocumentationCreationOptions(){
  const product=useProduct(),flow=product.autoWorkflow!;
  const [busy,setBusy]=useState(false),[error,setError]=useState(''),[discard,setDiscard]=useState(false);
  const dialog=useRef<HTMLDivElement>(null);
  useEffect(()=>{
    const previous=document.activeElement as HTMLElement|null;
    dialog.current?.querySelector<HTMLButtonElement>('button')?.focus();
    return ()=>{if(previous?.isConnected)previous.focus();};
  },[]);
  const generate=async(confirmed=false)=>{
    if(flow.draft?.edited&&!confirmed){setDiscard(true);return;}setDiscard(false);
    setBusy(true);setError('');
    try{flow.generate(flow.selection!);}
    catch(error){setError(error instanceof Error?error.message:'Unable to initialize variations. Retry.');}
    finally{setBusy(false);}
  };
  return <div className="absolute inset-0 z-50 grid place-items-center bg-black/35 p-4 backdrop-blur-sm">
    <div ref={dialog} role="dialog" aria-modal="true" aria-label="Documentation options" className="max-h-[80%] w-full max-w-sm overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 text-[var(--foreground)] shadow-2xl" onKeyDown={event=>{
      if(discard)return;
      if(event.key==='Escape'&&!busy){event.stopPropagation();flow.useTemplate();}
      if(event.key==='Tab'){
        const buttons=dialog.current?.querySelectorAll<HTMLButtonElement>('button:not(:disabled)');
        if(!buttons?.length)return;
        const first=buttons[0],last=buttons[buttons.length-1];
        if(event.shiftKey&&document.activeElement===first){event.preventDefault();last.focus();}
        else if(!event.shiftKey&&document.activeElement===last){event.preventDefault();first.focus();}
      }
    }}>
      <div className="flex items-center justify-between gap-3"><div><p className="text-[10px] text-[var(--muted-foreground)]">Current Mode</p><h3 className="text-sm font-semibold">{product.mode.name}</h3></div><button aria-label="Close documentation options" disabled={busy} onClick={flow.useTemplate} type="button"><X aria-hidden="true" className="size-4" /></button></div>
      <h2 className="mt-4 text-sm font-semibold">{product.template.name}</h2>
      <div className="mt-3 grid gap-2">
        <Button className="h-auto flex-col gap-1 whitespace-normal rounded-xl px-3 py-3" disabled={busy} onClick={()=>void generate()}><span className="flex items-center justify-center gap-2 text-sm"><Sparkles aria-hidden="true" className="size-4 shrink-0" />{busy?'Preparing variations...':'Auto Generate'}</span><span className="text-xs font-normal">Start with prewritten documentation.</span></Button>
        <Button className="h-auto flex-col gap-1 whitespace-normal rounded-xl px-3 py-3" variant="outline" disabled={busy} onClick={flow.useTemplate}><span className="flex items-center justify-center gap-2 text-sm"><FilePenLine aria-hidden="true" className="size-4 shrink-0" />Use Template</span><span className="text-xs font-normal">Speak or type your clinical facts.</span></Button>
      </div>
      {error&&<StatusMessage className="mt-3" variant="error">{error}</StatusMessage>}
    </div>
    {discard&&<DiscardDraftDialog onCancel={()=>setDiscard(false)} onConfirm={()=>void generate(true)} />}
  </div>;
}
