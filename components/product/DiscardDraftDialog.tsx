"use client";
import { useEffect, useRef } from 'react';
import { Button } from '@/components/ui/button';
export function DiscardDraftDialog({onCancel,onConfirm}:{onCancel:()=>void;onConfirm:()=>void}){
  const dialog=useRef<HTMLDialogElement>(null);
  useEffect(()=>{const previous=document.activeElement as HTMLElement;dialog.current?.showModal();return()=>previous?.focus();},[]);
  return <dialog ref={dialog} aria-labelledby="discard-draft-title" onCancel={event=>{event.preventDefault();onCancel();}} className="fixed inset-0 m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-sm overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-5 text-[var(--foreground)] shadow-xl backdrop:bg-black/35"><h2 id="discard-draft-title" className="font-semibold">Discard unsent documentation?</h2><p className="mt-3 text-sm">Starting a new draft replaces the current documentation. Unsaved clinical content cannot be recovered after it is discarded.</p><div className="mt-5 flex flex-wrap justify-end gap-2"><Button variant="outline" onClick={onCancel}>Keep draft</Button><Button onClick={onConfirm}>Discard and continue</Button></div></dialog>;
}
