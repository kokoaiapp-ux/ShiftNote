// Public, non-clinical receipt only. Destination and approved content never belong here.
export type EhrReceipt = {
  submissionId:string;
  state:'sending'|'sent'|'simulated'|'failed'|'uncertain';
  revision:number;
  at:string;
  noteStatus?:'unsigned'|'preliminary'|'final';
};
export type EhrDestination={ehr:string;patient:string;encounter?:string};
export type EhrApproval={ticket:string;destination:EhrDestination};
export const ehrMessages={
  success:'Documentation successfully sent to your EHR.',
  demo:'Demo: Documentation submission simulated successfully. Nothing was sent to an EHR.',
  failed:'Unable to send documentation to your EHR. Your documentation has been saved. Please try again.',
  expired:'Your EHR session has expired. Please reopen ShiftNote from your EHR.',
  context:'Unable to verify the destination chart. Please reopen ShiftNote from the correct patient chart.',
  uncertain:'Submission outcome is unknown. Verify the original submission in your EHR before any further submission. Automatic retry is blocked.',
  disabled:'EHR submission is not enabled for this connection. Nothing was sent to an EHR.',
  changed:'This documentation has changed since submission. The previously submitted version is unchanged. Automatic resubmission is blocked.',
} as const;
export const isSubmissionLocked=(receipt?:EhrReceipt)=>!!receipt&&receipt.state!=='failed';
export function receiptMessage(receipt:EhrReceipt){
  if(receipt.state==='simulated')return ehrMessages.demo;
  if(receipt.state==='failed')return ehrMessages.failed;
  if(receipt.state!=='sent')return ehrMessages.uncertain;
  return ehrMessages.success+(receipt.noteStatus==='unsigned'?' The EHR created an unsigned note.':receipt.noteStatus==='preliminary'?' The EHR created a preliminary note.':receipt.noteStatus==='final'?' The EHR confirmed final status.':' Note signing/finalization has not been confirmed.');
}
