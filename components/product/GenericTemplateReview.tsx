"use client";
import { useState } from 'react';
import { getTemplatesForMode } from '@/lib/product-data';
import { autoTemplate } from '@/lib/auto-generate/catalog';
import { useProduct } from './ProductProvider';
import { Button } from '@/components/ui/button';
import { StatusMessage } from '@/components/ui/status-message';

export function GenericTemplateReview({existingId,modeId,onClose,onSaved}:{existingId?:string;modeId?:string;onClose:()=>void;onSaved?:()=>void}){
  const product=useProduct(),choices=getTemplatesForMode(modeId||product.mode.id);
  const [purpose,setPurpose]=useState(choices.some(t=>t.id===product.template.id)?product.template.id:choices[0].id);
  const [reviewed,setReviewed]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState('');
  const template=autoTemplate(purpose)!;
  return <div role="dialog" aria-modal="true" aria-labelledby="generic-template-title" className="fixed inset-0 z-50 grid place-items-center bg-black/35 p-4"><div className="max-h-[90dvh] w-full max-w-md overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 text-[var(--foreground)] shadow-xl">
    <h2 id="generic-template-title" className="font-semibold">{existingId?'Review reusable template':'Add to Template'}</h2>
    <p className="mt-3 text-sm text-[var(--muted-foreground)]">Choose the clinical purpose. Only the generic structure below will be saved. The original documentation, patient identifiers, measurements and medication details are not copied into the template.</p>
    <label className="mt-4 block text-xs">Clinical purpose<select value={purpose} disabled={busy} onChange={event=>{setPurpose(event.target.value);setReviewed(false);}} className="mt-2 w-full rounded-xl border border-[var(--border)] bg-[var(--background)] p-3 text-sm">{choices.map(t=><option key={t.id} value={t.id}>{t.name}</option>)}</select></label>
    <div className="mt-4 rounded-xl border border-[var(--border)] p-3 text-sm"><p className="font-medium">Reusable {template.name}</p><ul className="mt-2 list-disc space-y-1 pl-4">{template.fields.map(f=><li key={f.id}>{f.label} (empty clinical field)</li>)}</ul></div>
    <label className="mt-4 flex items-start gap-2 text-xs"><input type="checkbox" checked={reviewed} disabled={busy} onChange={event=>setReviewed(event.target.checked)} />I reviewed this generic structure. It contains no patient-specific information.</label>
    {error&&<StatusMessage className="mt-3" variant="error">{error}</StatusMessage>}
    <div className="mt-5 flex justify-end gap-2"><Button variant="outline" disabled={busy} onClick={onClose}>Cancel</Button><Button disabled={busy||!reviewed||!product.createGenericTemplate} onClick={async()=>{setBusy(true);setError('');try{await product.createGenericTemplate!(purpose,existingId);onSaved?.();onClose();}catch(error){setError(error instanceof Error?error.message:'Unable to save generic template.');}finally{setBusy(false);}}}>{busy?'Saving…':'Save generic template'}</Button></div>
  </div></div>;
}
