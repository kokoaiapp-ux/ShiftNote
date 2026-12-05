// Conservative numerical guard for AI-assisted Auto Generate edits. Clinical review
// is still mandatory: this is not a medical-accuracy or semantic-equivalence checker.
export function clinicalNumbers(text:string){return text.match(/\b\d+(?:[.,/:]\d+)*(?:\s*%)?/g)?.map(value=>value.replace(/\s+/g,''))||[];}
export function validateAutoAiEdit(previous:string,next:string,instructions:string){
  const before=new Set(clinicalNumbers(previous)),after=new Set(clinicalNumbers(next)),provided=new Set(clinicalNumbers(instructions));
  for(const value of after)if(!before.has(value)&&!provided.has(value))throw new Error('The AI introduced a numerical value you did not provide. Your original documentation is unchanged.');
  const correction=/\b(correct|change|replace|remove|delete|instead|not|error)\b/i.test(instructions);
  for(const value of before)if(!after.has(value)&&!(correction&&provided.has(value)))throw new Error('The AI omitted or changed an existing numerical value. Your original documentation is unchanged. To correct a value, explicitly include both the old and new values in your instructions.');
}
