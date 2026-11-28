import type { SavedNote, NoteVersion } from '@/components/product/ProductProvider';
import type { EhrReceipt } from './ehr-submission';
export type EnterpriseDocumentMetadata={
  contentRevision?:number;
  ehrReceipt?:EhrReceipt;
  ehrDelivery?:{lastAttempt:'unavailable'|'sent';lastSuccessfulRevision?:number;lastSuccessfulAt?:string;editedSinceSubmission:boolean};
};
export function upsertEnterpriseNote(history:SavedNote[],input:SavedNote,source:NoteVersion['source']='manual'):SavedNote[] {
  const prior=history.find(n=>n.id===input.id);
  const changed=!!prior&&prior.preview!==input.preview;
  const revision=(prior?.contentRevision||1)+(changed?1:0);
  const delivery=prior?.ehrDelivery;
  const note:SavedNote={...input,ehrReceipt:prior?.ehrReceipt,createdAt:prior?.createdAt||input.createdAt,contentRevision:revision,
    versions:changed?[{id:crypto.randomUUID(),preview:prior.preview,savedAt:input.lastUpdated,source},...(prior.versions||[])].slice(0,30):prior?.versions||input.versions,
    ehrDelivery:delivery?{...delivery,editedSinceSubmission:delivery.lastSuccessfulRevision!==undefined&&delivery.lastSuccessfulRevision!==revision}:undefined};
  return prior?history.map(n=>n.id===note.id?note:n):[note,...history];
}
export function duplicateEnterpriseNote(note:SavedNote,preview=note.preview):SavedNote {
  const now=new Date().toISOString();
  return {...note,id:crypto.randomUUID(),conversationId:undefined,messageId:undefined,title:`${note.title} copy`,preview,createdAt:now,lastUpdated:now,versions:[],pendingInformation:'',contentRevision:1,ehrDelivery:undefined,ehrReceipt:undefined};
}
// Only an existing server-held successful receipt may survive a client workspace save.
export function reconcileEnterpriseReceipt(note:SavedNote,prior?:SavedNote):SavedNote {
  const contentRevision=(prior?.contentRevision||1)+(prior&&prior.preview!==note.preview?1:0);
  const old=prior?.ehrDelivery;
  const lastAttempt=note.ehrDelivery?.lastAttempt==='unavailable'?'unavailable':old?.lastAttempt;
  return {...note,ehrReceipt:prior?.ehrReceipt,contentRevision,ehrDelivery:lastAttempt?{lastAttempt,lastSuccessfulRevision:old?.lastSuccessfulRevision,lastSuccessfulAt:old?.lastSuccessfulAt,editedSinceSubmission:old?.lastSuccessfulRevision!==undefined&&old.lastSuccessfulRevision!==contentRevision}:undefined};
}
