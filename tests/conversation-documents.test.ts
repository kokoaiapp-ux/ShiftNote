import assert from 'node:assert/strict';
import test from 'node:test';
import { conversationStarter, FIRST_CONVERSATION_WELCOME } from '../lib/conversation-welcome';
import { modes, templates, CUSTOM_TEMPLATE_ID } from '../lib/product-data';
import { duplicateEnterpriseNote, reconcileEnterpriseReceipt, upsertEnterpriseNote } from '../lib/enterprise/documentation';
import { emptyClinicianWorkspace, parseClinicianWorkspace } from '../lib/enterprise/clinician-workspace';
import type { SavedNote } from '../components/product/ProductProvider';
const note:SavedNote={id:'stable-document',title:'Test note',favoriteName:'Test note',preview:'Fictional knee pain 6/10.',modeId:'nurse',templateId:CUSTOM_TEMPLATE_ID,createdAt:'2026-11-27T00:00:00Z',lastUpdated:'2026-11-27T00:00:00Z'};
test('predefined starters cover every mode and applicable template without AI or patient facts',()=>{
  assert.match(FIRST_CONVERSATION_WELCOME,/Hello! I'm ShiftNote/);
  for(const mode of modes){assert.match(conversationStarter(mode.id,CUSTOM_TEMPLATE_ID),/speaking or typing/);for(const template of templates.filter(t=>t.modeIds.includes(mode.id))){const text=conversationStarter(mode.id,template.id);assert.ok(text.includes(template.name.toLowerCase()));assert.match(text,/Describe/);assert.ok(!text.includes('undefined'));}}
  assert.equal(conversationStarter('nurse','nurse-admission-report'),"Let's prepare your admission report. Describe the patient's condition and relevant clinical findings by speaking or typing.");
  assert.match(conversationStarter('physical-therapist','physical-therapist-daily-therapy-note'),/progress, interventions, and response to treatment/);
});
test('save, revise, save after review, and rapid repeat saves retain one stable record',()=>{
  let history:SavedNote[]=[];
  for(let i=0;i<10;i++)history=upsertEnterpriseNote(history,note);
  assert.equal(history.length,1);assert.equal(history[0].contentRevision,1);
  history=upsertEnterpriseNote(history,{...note,preview:'Fictional pain improved to 3/10.'});
  assert.equal(history.length,1);assert.equal(history[0].contentRevision,2);assert.equal(history[0].versions?.length,1);
  history[0].ehrDelivery={lastAttempt:'unavailable',editedSinceSubmission:false};
  history=upsertEnterpriseNote(history,history[0]);assert.equal(history.length,1);assert.equal(history[0].ehrDelivery?.lastAttempt,'unavailable');
});
test('saving edits never resends or changes a successful receipt; duplicate gets no receipt',()=>{
  const sent:SavedNote={...note,contentRevision:2,ehrDelivery:{lastAttempt:'sent',lastSuccessfulRevision:2,lastSuccessfulAt:note.createdAt,editedSinceSubmission:false}};
  const unchanged=upsertEnterpriseNote([sent],sent)[0];assert.deepEqual(unchanged.ehrDelivery,sent.ehrDelivery);
  const edited=upsertEnterpriseNote([sent],{...sent,preview:'Revised fictional note.'})[0];assert.equal(edited.ehrDelivery?.lastAttempt,'sent');assert.equal(edited.ehrDelivery?.editedSinceSubmission,true);
  const duplicate=duplicateEnterpriseNote(edited);assert.notEqual(duplicate.id,edited.id);assert.equal(duplicate.ehrDelivery,undefined);assert.equal(duplicate.contentRevision,1);assert.deepEqual(duplicate.versions,[]);
  const history=upsertEnterpriseNote([edited,duplicate],{...duplicate,preview:'Independent duplicate edit.'});assert.equal(history[0].preview,edited.preview);assert.equal(history[1].preview,'Independent duplicate edit.');
});
test('server strips forged successful deliveries and enforces unique persisted document IDs',()=>{
  const forged:SavedNote={...note,contentRevision:1,ehrDelivery:{lastAttempt:'sent',lastSuccessfulRevision:1,editedSinceSubmission:false}};
  assert.equal(reconcileEnterpriseReceipt(forged).ehrDelivery,undefined);
  const existing={...forged,contentRevision:1};const revised=reconcileEnterpriseReceipt({...forged,preview:'Changed'},existing);assert.equal(revised.ehrDelivery?.editedSinceSubmission,true);
  assert.throws(()=>parseClinicianWorkspace({...emptyClinicianWorkspace(),history:[note,note]}));
  const state=parseClinicianWorkspace({...emptyClinicianWorkspace(),documentationId:note.id,history:[note],messages:[{id:'assistant',role:'assistant',parts:[{type:'step-start'},{type:'text',text:note.preview}]}]});assert.equal(state.documentationId,note.id);assert.equal(state.messages[0].parts.length,1);assert.ok(!JSON.stringify(state).includes(FIRST_CONVERSATION_WELCOME));
});
