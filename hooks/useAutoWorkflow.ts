"use client";
import { useState } from 'react';
import { autoTemplate } from '@/lib/auto-generate/catalog';
import { startAutoDraft, type AutoDraft } from '@/lib/auto-generate/workflow';

export function useAutoWorkflow(){
  const [selection,setSelection]=useState<string|null>(null),[draft,setDraft]=useState<AutoDraft|null>(null),[visible,setVisible]=useState(false);
  return {selection,draft,visible,setDraft,
    select:(id:string)=>{setSelection(autoTemplate(id)?id:null);setVisible(false);},
    useTemplate:()=>{setSelection(null);setVisible(false);},
    generate:(id:string)=>{const template=autoTemplate(id);if(!template)throw new Error('Auto Generate is available only for predefined templates.');setDraft(startAutoDraft(template));setSelection(null);setVisible(true);},
    back:()=>setVisible(false),
    clear:()=>{setSelection(null);setDraft(null);setVisible(false);},
  };
}
