import { autoTemplate, sentenceFrames, type AutoTemplate } from './catalog';

// A generic definition contains catalog structure only, never a source note.
export type GenericDefinition={version:1;purposeId:string};
export function genericDefinition(value:unknown):GenericDefinition {
  if(!value||typeof value!=='object'||(value as GenericDefinition).version!==1||!autoTemplate((value as GenericDefinition).purposeId))throw new Error('Choose a supported clinical purpose and review the generic template.');
  return {version:1,purposeId:(value as GenericDefinition).purposeId};
}
export function readGenericDefinition(content:string):GenericDefinition|null{try{return genericDefinition(JSON.parse(content));}catch{return null;}}
export type VariationPlan={order:number[];paragraphs:boolean;style:number};
export function validateVariationPlans(value:unknown):VariationPlan[]{
  if(!Array.isArray(value)||value.length!==20)throw new Error('Exactly 20 reusable variations are required.');
  const plans=value.map((v:unknown)=>{
    if(!v||typeof v!=='object')throw new Error('Invalid variation.');const p=v as VariationPlan;
    if(!Array.isArray(p.order)||p.order.length!==3||new Set(p.order).size!==3||!p.order.every(n=>Number.isInteger(n)&&n>=0&&n<3)||!Number.isInteger(p.style)||p.style<0||p.style>=sentenceFrames.length||typeof p.paragraphs!=='boolean')throw new Error('Invalid variation structure.');
    return {order:p.order,paragraphs:p.paragraphs,style:p.style};
  });
  if(new Set(plans.map(p=>JSON.stringify(p))).size!==20)throw new Error('Reusable variations must be distinct.');
  // Optional measurements may be absent. Moving an empty measurements slot must
  // not count as another variation of the same clinical narrative.
  const coreStructures=plans.map(p=>JSON.stringify({order:p.order.filter(n=>n!==2),paragraphs:p.paragraphs,style:p.style}));
  if(new Set(coreStructures).size!==20)throw new Error('Reusable variations must remain distinct without optional measurements.');
  return plans;
}
export function materializeGeneric(id:string,name:string,purposeId:string,plans:unknown):AutoTemplate{
  const base=autoTemplate(purposeId);if(!base)throw new Error('Clinical purpose unavailable.');
  return {...base,id,name,variations:validateVariationPlans(plans).map((plan,i)=>({id:`${id}-v${i+1}`,title:`Reusable variation ${i+1}`,pattern:plan.order.map(index=>`{${['a','b','extra'][index]}:${plan.style}}`).join(plan.paragraphs?'\n\n':' ')}))};
}
