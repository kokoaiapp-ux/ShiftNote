// Wording only: preserve the authored actions without inventing findings,
// timing, outcomes, or a third-person documenting clinician.
export function clinicalNarrativeStyle(text:string,style:number,_modeId:string){
  void _modeId; // Preserve the shared renderer signature; perspective is universal.
  if(style===0)return text;
  return text.replace(/^([^.!?]+)\. ([^.!?]+)\./,(_,first:string,second:string)=>{
    const continuation=second.charAt(0).toLowerCase()+second.slice(1);
    if(style===1)return `${first}, and ${continuation}.`;
    if(style===2)return `${first}; ${continuation}.`;
    // "Also" connects two already-authored statements, not a new clinical act.
    const linked=second.replace(/\b(was|were)\b/,'$1 also');
    if(style===3)return `${first}. ${linked}.`;
    if(style===4)return `${first}; ${linked.charAt(0).toLowerCase()+linked.slice(1)}.`;
    return `${first}. ${second}.`;
  });
}
