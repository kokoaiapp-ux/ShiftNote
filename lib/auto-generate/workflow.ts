import { clinicalFieldErrors, hasUnresolvedFields, renderVariation, type AutoTemplate, type FieldChoice } from './catalog';

export type AutoDraft={id:string;template:AutoTemplate;index:number;fields:Record<string,FieldChoice>;text:string;edited:boolean;revision:number;approvedRevision:number|null};
export function startAutoDraft(template:AutoTemplate):AutoDraft{
  return {id:crypto.randomUUID(),template,index:0,fields:{},text:renderVariation(template,0,{}),edited:false,revision:1,approvedRevision:null};
}
export function editAutoDraft(draft:AutoDraft,text:string):AutoDraft{
  if(text===draft.text)return draft;
  return {...draft,text,edited:true,revision:draft.revision+1,approvedRevision:null};
}
export function updateAutoField(draft:AutoDraft,id:string,value:FieldChoice,discardEdits=false):AutoDraft{
  if(!draft.template.fields.some(field=>field.id===id))throw new Error('Unknown clinical field.');
  if(draft.edited&&!discardEdits)throw new Error('Review your edits before rebuilding this documentation from clinical fields.');
  const fields={...draft.fields,[id]:value};
  return {...draft,fields,text:renderVariation(draft.template,draft.index,fields),edited:false,revision:draft.revision+1,approvedRevision:null};
}
export function nextAutoVariation(draft:AutoDraft,discardEdits=false):AutoDraft{
  if(draft.edited&&!discardEdits)throw new Error('Changing variation will replace manual or AI-assisted wording. Your entered clinical fields will be retained.');
  const index=(draft.index+1)%20;
  return {...draft,index,text:renderVariation(draft.template,index,draft.fields),edited:false,revision:draft.revision+1,approvedRevision:null};
}
export function autoReviewErrors(draft:AutoDraft,required:string[]=[]){
  const errors=clinicalFieldErrors(draft.template,draft.fields,required);
  if(!draft.text.trim())errors.push('Documentation is empty.');
  if(hasUnresolvedFields(draft.text))errors.push('Complete or remove all bracketed draft fields before finalizing.');
  return errors;
}
export function approveAutoDraft(draft:AutoDraft,required:string[]=[]):AutoDraft{
  const errors=autoReviewErrors(draft,required);if(errors.length)throw new Error(errors.join(' '));
  return {...draft,approvedRevision:draft.revision};
}
export function finalAutoText(draft:AutoDraft,required:string[]=[]){
  if(draft.approvedRevision!==draft.revision)throw new Error('Review and confirm the current documentation before copying or submitting.');
  const errors=autoReviewErrors(draft,required);if(errors.length)throw new Error(errors.join(' '));
  return draft.text;
}
