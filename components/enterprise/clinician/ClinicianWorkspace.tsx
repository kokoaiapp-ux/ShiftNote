"use client";
import { useEffect, useState } from 'react';
import { Moon, Sparkles, Sun } from 'lucide-react';
import { PipShell } from '@/components/floating-assistant/PipShell';
import { ChatInterface } from '@/components/floating-assistant/ChatInterface';
import { useProduct } from '@/components/product/ProductProvider';
import { Button } from '@/components/ui/button';
import { WorkspaceProvider, useWorkspaceSubmission } from './WorkspaceProvider';
import { EhrSubmissionProvider, useEhrSubmission } from './EhrSubmission';
import { emptyClinicianWorkspace, type ClinicianWorkspaceData } from '@/lib/enterprise/clinician-workspace';
import styles from './workspace.module.css';

type Loaded={workspace:ClinicianWorkspaceData;contextBinding?:string;requiredFields?:string[];expiresAt?:string};
export function ClinicianWorkspace({demo=false}:{demo?:boolean}) {
  const [loaded,setLoaded]=useState<Loaded|null>(null),[error,setError]=useState(false),[attempt,setAttempt]=useState(0);
  useEffect(()=>{
    const controller=new AbortController();let active=true;
    const minimum=new Promise<void>(resolve=>setTimeout(resolve,3000));
    const timeout=setTimeout(()=>controller.abort(),20000);
    const load=demo?fetch('/api/enterprise/clinician-demo/session',{method:'POST',credentials:'same-origin',signal:controller.signal}).then(async response=>{if(!response.ok)throw new Error('Demo unavailable');const session=await response.json() as {expiresAt:string;customTemplates?:ClinicianWorkspaceData["customTemplates"]};return {workspace:{...emptyClinicianWorkspace(),customTemplates:session.customTemplates||[]},expiresAt:session.expiresAt};}):fetch('/api/enterprise/clinician/state',{cache:'no-store',credentials:'same-origin',signal:controller.signal}).then(async response=>{if(!response.ok)throw new Error('Workspace unavailable');return response.json() as Promise<Loaded>;});
    Promise.all([minimum,load]).then(([,value])=>{if(active){setLoaded(value);setError(false);}}).catch(()=>{if(active)setError(true);});
    return()=>{active=false;clearTimeout(timeout);controller.abort();};
  },[demo,attempt]);
  if(!loaded)return <div className={styles.transition}>
    <div className="grid size-14 place-items-center rounded-2xl bg-[var(--primary)] text-white"><Sparkles className="size-7" /></div>
    <h1 className="mt-5 text-xl font-semibold">ShiftNote Clinician Workspace</h1>
    {error?<><p className="mt-3 text-sm text-[var(--muted-foreground)]">{demo?'Demo temporarily unavailable or usage limit reached. Please try again later.':'Unable to open your workspace. Reopen ShiftNote from your EHR or try again.'}</p><Button className="mt-4" onClick={()=>{setError(false);setAttempt(v=>v+1);}}>Try again</Button></>:<p role="status" className="mt-3 text-sm text-[var(--muted-foreground)] motion-safe:animate-pulse">Opening your workspace…</p>}
  </div>;
  return <div className={styles.container}><WorkspaceProvider demo={demo} initial={loaded.workspace} contextBinding={loaded.contextBinding} requiredFields={loaded.requiredFields} expiresAt={loaded.expiresAt}><Workspace demo={demo} /></WorkspaceProvider></div>;
}
function Workspace({demo}:{demo:boolean}) {
  const product=useProduct(),submission=useWorkspaceSubmission();
  const [systemDark,setSystemDark]=useState(false);
  useEffect(()=>{const media=window.matchMedia('(prefers-color-scheme: dark)');const update=()=>setSystemDark(media.matches);queueMicrotask(update);media.addEventListener('change',update);return()=>media.removeEventListener('change',update);},[]);
  const dark=product.theme==='dark'||(product.theme==='system'&&systemDark);
  return <div className={`${styles.workspace} ${dark?'dark':''}`} data-theme={dark?'dark':'light'} data-clinician-mode={demo?'demo':'live'}>
    {demo&&<p className="shrink-0 border-b border-[var(--border)] bg-[var(--card)] px-3 py-1 text-[10px] text-[var(--muted-foreground)]">Demo only · Enter fictional clinical information only · AI processes your text and recordings · Nothing is sent to an EHR</p>}
    <EhrSubmissionProvider notes={submission.notes} prepare={submission.prepare} submit={submission.submit}><WorkspaceChat dark={dark} /></EhrSubmissionProvider>
  </div>;
}
function WorkspaceChat({dark}:{dark:boolean}){
  const product=useProduct(),sendToEhr=useEhrSubmission()!.open;
  return <div className="min-h-0 flex-1"><PipShell enterprise={{sendToEhr,themeSwitch:<Button className="w-full" variant="outline" size="sm" onClick={()=>product.setTheme(dark?'light':'dark')}>{dark?<Sun className="size-4" />:<Moon className="size-4" />}{dark?'Light mode':'Dark mode'}</Button>}}>
      <ChatInterface key={product.workspaceContentEpoch} messages={product.messages} status={product.status} error={product.error} onSend={product.sendMessage} onNewConversation={()=>product.clearChat(false)} onSendToEhr={sendToEhr} floating />
    </PipShell></div>;
}
