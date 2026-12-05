"use client";

import { useEffect, useRef, useState } from 'react';
import { Check, CircleDot } from 'lucide-react';
import { modes } from '@/lib/product-data';

export function ModeSwitcher({ modeId, onSelect, disabled }: { modeId: string; onSelect: (id: string) => void; disabled: boolean }) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDivElement>(null);
  const trigger = useRef<HTMLButtonElement>(null);
  useEffect(() => {
    if (!open) return;
    root.current?.querySelector<HTMLButtonElement>('[aria-checked="true"]')?.focus();
    const outside = (event: PointerEvent) => { if (!root.current?.contains(event.target as Node)) setOpen(false); };
    document.addEventListener('pointerdown', outside);
    return () => document.removeEventListener('pointerdown', outside);
  }, [open]);
  return <div ref={root} className="shrink-0" onBlur={event => { if (!event.currentTarget.contains(event.relatedTarget as Node)) setOpen(false); }}>
    <button ref={trigger} type="button" title="Switch Mode" aria-label="Switch Mode" aria-haspopup="menu" aria-expanded={open} disabled={disabled} onClick={() => setOpen(value => !value)} className="grid size-10 shrink-0 place-items-center rounded-xl text-[var(--muted-foreground)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary)] disabled:opacity-[0.6]"><CircleDot className="size-[18px]" /></button>
    {open && <div role="menu" aria-label="Clinical modes" className="absolute bottom-full left-2 z-50 mb-2 max-h-[min(36dvh,12.5rem)] w-52 max-w-[80vw] overflow-y-auto rounded-xl border border-[var(--border)] bg-[var(--card)] p-2 shadow-xl" onKeyDown={event => {
      const items = Array.from(event.currentTarget.querySelectorAll<HTMLButtonElement>('[role="menuitemradio"]'));
      const index = items.indexOf(document.activeElement as HTMLButtonElement);
      if (event.key === 'Escape') { event.preventDefault(); setOpen(false); trigger.current?.focus(); }
      if (['ArrowDown', 'ArrowUp', 'Home', 'End'].includes(event.key)) {
        event.preventDefault();
        const next = event.key === 'Home' ? 0 : event.key === 'End' ? items.length - 1 : (index + (event.key === 'ArrowDown' ? 1 : -1) + items.length) % items.length;
        items[next]?.focus();
      }
    }}>
      <div role="presentation" className="sticky -top-2 z-10 -mt-2 mb-2 bg-[var(--card)] px-2 py-2 text-xs font-semibold text-[var(--muted-foreground)]">SELECT MODE</div>
      {modes.map(mode => <button key={mode.id} type="button" role="menuitemradio" aria-checked={mode.id === modeId} className={`flex w-full items-center justify-between gap-2 rounded-lg p-2 text-left text-xs hover:bg-[var(--muted)] focus-visible:outline focus-visible:outline-[var(--primary)] ${mode.id === modeId ? 'bg-[var(--primary-soft)] text-[var(--primary)]' : ''}`} onClick={() => { if (mode.id !== modeId) onSelect(mode.id); setOpen(false); trigger.current?.focus(); }}>{mode.name}{mode.id === modeId && <Check className="size-4 shrink-0" />}</button>)}
    </div>}
  </div>;
}
