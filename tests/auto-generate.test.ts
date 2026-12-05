import test from 'node:test';
import assert from 'node:assert/strict';
import { templates, modes, CUSTOM_TEMPLATE_ID } from '../lib/product-data';
import { autoTemplates, autoTemplate, renderVariation } from '../lib/auto-generate/catalog';
import { startAutoDraft, nextAutoVariation, updateAutoField, editAutoDraft, approveAutoDraft, finalAutoText } from '../lib/auto-generate/workflow';
import { validateAutoAiEdit } from '../lib/auto-generate/clinical-safety';
import { materializeGeneric, validateVariationPlans } from '../lib/auto-generate/generic';
import { clinicalNarrativeStyle } from '../lib/auto-generate/writing-style';

test('every predefined template across all modes has exactly twenty configured variations',()=>{
  assert.equal(modes.length,12);assert.equal(templates.length,83);assert.equal(autoTemplates.length,83);
  assert.equal(autoTemplate(CUSTOM_TEMPLATE_ID),undefined);
  for(const template of autoTemplates){
    assert.equal(template.variations.length,20,template.id);
    assert.equal(new Set(template.variations.map(v=>v.pattern)).size,20,template.id);
    assert.ok(!template.fields.some(f=>f.id==='facts'||f.id==='care'));assert.equal(new Set(template.fields.map(f=>f.id)).size,template.fields.length);
    const fields=Object.fromEntries(template.fields.map(field=>[field.id,{choice:'include' as const,value:`Fictional ${field.id} detail`}]))
    assert.equal(new Set(template.variations.map((_,index)=>renderVariation(template,index,fields))).size,20,`${template.id} rendered variations`);
  }
});
test('every initial catalog draft contains complete narrative sentences, not empty frameworks',()=>{
  let reviewed=0;
  for(const template of autoTemplates){
    for(let index=0;index<20;index++){
      const text=renderVariation(template,index,{});
      assert.doesNotMatch(text,/\[[^\]]*\]|\{[^}]*\}|TBD|TODO|Enter verified/);
      assert.doesNotMatch(text,/\b(?:the assessment addressed|the review considered|the documentation focused|during this encounter|the review distinguished|care addressed|follow-up assessment considered|as part of the care review|in the course of care|for this care encounter)\b/i,template.id);
      assert.doesNotMatch(text,/\d/,`${template.id}: no prefilled numeric patient facts`);
      assert.ok(text.split(/\s+/).length>=75,template.id);
      assert.ok((text.match(/\./g)||[]).length>=6,template.id);
      assert.throws(()=>finalAutoText({...startAutoDraft(template),index,text}),/Review/);
      reviewed++;
    }
  }
  assert.equal(reviewed,1660);
});
test('manual editing replaces suggested wording without adding it back on approval',()=>{
  const template=autoTemplate('nurse-general-progress-note')!;
  const draft=editAutoDraft(startAutoDraft(template),'Fictional patient died at 17:00. Clinician notified at 17:05.');
  const text=finalAutoText(approveAutoDraft(draft));
  assert.match(text,/died at 17:00/);
  assert.doesNotMatch(text,/Care was provided|Subsequent observations|patient was assessed/);
});
test('reusable structured plans inherit complete drafts without another AI request',()=>{
  const plans=Array.from({length:20},(_,i)=>({order:i%2?[1,0,2]:[0,1,2],paragraphs:i<10,style:i%5}));
  for(const base of autoTemplates){
    const reusable=materializeGeneric('test','Reusable',base.id,plans);
    for(let index=0;index<20;index++){
      const text=renderVariation(reusable,index,{});
      assert.doesNotMatch(text,/\[|\{/);
      assert.doesNotMatch(text,/\b(?:assessment addressed|review considered|during this encounter|review distinguished|care addressed)\b/i);
      assert.doesNotMatch(text,/\b(?:by the (?:nurse|physician|therapist|pharmacist|clinician)|The (?:nurse|physician|therapist|pharmacist|clinician) (?:assessed|reviewed|completed|evaluated)|An assessment of|The pharmacist’s)/,base.id);
      assert.ok(text.split(/\s+/).length>=20,base.id);
    }
  }
});
test('all five writing styles retain the authored action and correct singular or plural agreement',()=>{
  const singular='The patient’s condition was assessed. Care was explained.';
  const plural='The patient’s transfers were assessed. Assistance was provided.';
  assert.deepEqual(Array.from({length:5},(_,style)=>clinicalNarrativeStyle(singular,style,'nurse')),[
    singular,
    'The patient’s condition was assessed, and care was explained.',
    'The patient’s condition was assessed; care was explained.',
    'The patient’s condition was assessed. Care was also explained.',
    'The patient’s condition was assessed; care was also explained.',
  ]);
  assert.equal(clinicalNarrativeStyle(plural,3,'physical-therapist'),'The patient’s transfers were assessed. Assistance was also provided.');
  for(const template of autoTemplates){
    const rendered=template.variations.map((_,i)=>renderVariation(template,i,{}));
    assert.equal(new Set(rendered).size,20,template.id);
    for(const note of rendered) assert.doesNotMatch(note,/\b(?:by the (?:nurse|physician|therapist|pharmacist|clinician)|The (?:nurse|physician|therapist|pharmacist|clinician) (?:assessed|reviewed|completed|evaluated)|An assessment of|The pharmacist’s)/,template.id);
  }
});
test('AI edit numerical guard preserves values and requires explicit old/new correction',()=>{
  assert.doesNotThrow(()=>validateAutoAiEdit('BP 123/76 mmHg. Glucose 105 mg/dL at 14:06.','At 14:06 glucose was 105 mg/dL. BP 123/76 mmHg.',''));
  assert.throws(()=>validateAutoAiEdit('BP 123/76 mmHg.','BP 120/80 mmHg.','Summarize'),/introduced/);
  assert.throws(()=>validateAutoAiEdit('Glucose 105 mg/dL.','Glucose reviewed.','Summarize'),/omitted/);
  assert.doesNotThrow(()=>validateAutoAiEdit('Glucose 105 mg/dL.','Glucose 150 mg/dL.','Correct glucose 105 to 150 mg/dL.'));
});
test('generic AI structures cannot persist arbitrary text, measurements or source documents',()=>{
  const plans=Array.from({length:20},(_,i)=>({order:i%2?[1,0,2]:[0,1,2],paragraphs:i<10,style:i%5}));
  assert.equal(validateVariationPlans(plans).length,20);
  const template=materializeGeneric('generic-id','Reusable nursing note','nurse-general-progress-note',plans);
  assert.equal(template.variations.length,20);
  const unsafe=plans.map(plan=>({...plan,patient:'DO NOT PERSIST',transcript:'DO NOT PERSIST'}));
  assert.doesNotMatch(JSON.stringify(validateVariationPlans(unsafe)),/DO NOT PERSIST/);
  assert.throws(()=>validateVariationPlans(plans.slice(1)),/Exactly 20/);
  assert.throws(()=>validateVariationPlans(Array(20).fill(plans[0])),/distinct/);
  const repeatedWithoutMeasurements=plans.map(p=>({...p}));
  repeatedWithoutMeasurements[19]={...plans[0],order:[0,2,1]};
  assert.equal(new Set(repeatedWithoutMeasurements.map(p=>JSON.stringify(p))).size,20);
  assert.throws(()=>validateVariationPlans(repeatedWithoutMeasurements),/without optional measurements/);
  assert.throws(()=>validateVariationPlans(plans.map(plan=>({...plan,style:'Patient appears comfortable'}))));
});
test('regeneration cycles once without an AI request and preserves entered measurements exactly',()=>{
  let draft=startAutoDraft(autoTemplate('nurse-change-of-condition')!);
  draft=updateAutoField(draft,'vitals',{choice:'include',value:'BP 123/76 mmHg at 14:05'});
  draft=updateAutoField(draft,'glucose',{choice:'include',value:'105 mg/dL at 14:06'});
  const seen=new Set<string>();
  for(let i=0;i<20;i++){
    assert.equal(draft.index,i);assert.ok(!seen.has(draft.text));seen.add(draft.text);
    assert.match(draft.text,/123\/76 mmHg at 14:05/);assert.match(draft.text,/105 mg\/dL at 14:06/);
    draft=nextAutoVariation(draft);
  }
  assert.equal(draft.index,0);
});
test('field defaults are unset; excluded values never appear and do not imply that care was not provided',()=>{
  const template=autoTemplate('physician-patient-education')!;
  assert.deepEqual(template.fields,[]);
  const draft=startAutoDraft(template);assert.deepEqual(draft.fields,{});
  const text=renderVariation(autoTemplate('nurse-general-progress-note')!,0,{vitals:{choice:'exclude',value:'PRIVATE EXCLUDED VALUE'}},false);
  assert.doesNotMatch(text,/PRIVATE EXCLUDED VALUE|not provided|not performed/);
});
test('review, unresolved fields, required fields, and changed-version approval are enforced',()=>{
  let draft=startAutoDraft(autoTemplate('nurse-general-progress-note')!);
  assert.throws(()=>finalAutoText(draft),/Review/);
  assert.doesNotThrow(()=>approveAutoDraft(draft),'Exact narrative may be confirmed without arbitrary optional details');
  assert.throws(()=>approveAutoDraft(draft,['vitals']),/Vital Signs/);
  draft=approveAutoDraft(draft);assert.ok(finalAutoText(draft));
  draft=editAutoDraft(draft,draft.text+' Fictional additional observation.');
  assert.throws(()=>finalAutoText(draft));assert.throws(()=>nextAutoVariation(draft),/replace manual/);
  const changed=nextAutoVariation(draft,true);assert.deepEqual(changed.fields,draft.fields);assert.equal(changed.approvedRevision,null);
});
test('genuine validation failures survive optional-field removal',()=>{
  let draft=startAutoDraft(autoTemplate('nurse-skilled-nursing-note')!);
  draft=updateAutoField(draft,'vitals',{choice:'include',value:''});
  assert.throws(()=>approveAutoDraft(draft),/Complete Vital Signs/);
  draft=updateAutoField(draft,'vitals',{choice:'exclude',value:''});
  assert.throws(()=>approveAutoDraft(draft,['vitals']),/Complete Vital Signs/);
  assert.throws(()=>approveAutoDraft(draft,['unsupported']),/organization-required/);
  assert.throws(()=>approveAutoDraft(editAutoDraft(draft,'Assessment [complete finding].')),/bracketed/);
  assert.throws(()=>approveAutoDraft(editAutoDraft(draft,'')),/empty/);
  draft=approveAutoDraft(draft);
  const edited=updateAutoField(draft,'pain',{choice:'include',value:'Fictional pain 3/10.'});
  assert.equal(edited.approvedRevision,null);
  assert.throws(()=>finalAutoText(edited),/Review/);
});
test('all templates support optional-free review, and all applicable fields retain values through review and regeneration',()=>{
  for(const template of autoTemplates){
    let draft=startAutoDraft(template);
    assert.ok(finalAutoText(approveAutoDraft(draft)));
    for(const field of template.fields){
      draft=updateAutoField(draft,field.id,{choice:'include',value:`Fictional ${field.id} measured detail`});
      draft=approveAutoDraft(draft);
      assert.match(finalAutoText(draft),new RegExp(`Fictional ${field.id} measured detail`));
      draft={...draft,approvedRevision:null};
      assert.equal(draft.fields[field.id].value,`Fictional ${field.id} measured detail`);
      draft=nextAutoVariation(draft);assert.equal(draft.approvedRevision,null);
      assert.ok(draft.text.includes(`Fictional ${field.id} measured detail`));
      draft=updateAutoField(draft,field.id,{choice:'exclude',value:draft.fields[field.id].value});
      assert.ok(!draft.text.includes(`Fictional ${field.id} measured detail`));
    }
  }
});
