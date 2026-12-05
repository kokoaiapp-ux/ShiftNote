import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { createSubmissionService, type AdapterResult, type EhrWriteAdapter, type SubmissionSnapshot, type VerifiedEhrContext } from '../lib/server/ehr/submission';
import { ehrMessages } from '../lib/enterprise/ehr-submission';
import { upsertEnterpriseNote, duplicateEnterpriseNote, reconcileEnterpriseReceipt } from '../lib/enterprise/documentation';

function fixture(){
  let now=Date.now(),calls=0,result:AdapterResult={state:'sent',reference:'synthetic-note',noteStatus:'unsigned'};
  let context:VerifiedEhrContext={sessionId:'session-a',organizationId:'org-a',clinician:'Practitioner/test',patient:'synthetic-patient',encounter:'synthetic-encounter',issuer:'https://synthetic.invalid/fhir',vendor:'mock',scopes:['mock/notes.create'],expiresAt:new Date(now+3600000).toISOString(),sandbox:true};
  let state:SubmissionSnapshot={version:'0',documents:[{id:'note-a',version:1,mode:'nurse',template:'progress',text:'Fictional patient died at 17:00.'}],journal:{}};
  const audit:{action:string;id:string;organization:string}[]=[],inputs:unknown[]=[];
  let failWrite=false,failTransport=false,invalidContext=false;
  const adapter:EhrWriteAdapter={ready:true,requiredScopes:['mock/notes.create'],noteType:'mock-progress',
    async verifyDestination(c){if(invalidContext||c.patient!=='synthetic-patient'||c.encounter!=='synthetic-encounter')throw new Error(ehrMessages.context);return {ehr:'Mock',patient:'Fictional Alex',encounter:'Fictional visit'};},
    async submit(input){calls++;inputs.push(input);if(failTransport)throw new Error('DO NOT LOG synthetic secret or clinical contents');return result;},
  };
  const service=createSubmissionService({key:randomBytes(32),enabled:true,adapter,context:async()=>context,now:()=>now,store:{
    async read(){return structuredClone(state);},
    async write(snapshot,journal){if(failWrite||state.version!==snapshot.version)return false;state={...state,version:String(Number(state.version)+1),journal:structuredClone(journal)};return true;},
    async audit(action,id,c){audit.push({action,id,organization:c.organizationId});},
  }});
  return {service,adapter,audit,inputs,get calls(){return calls;},get state(){return state;},get document(){return state.documents[0];},setContext(patch:Partial<VerifiedEhrContext>){context={...context,...patch};},edit(){state.documents[0]={...state.documents[0],version:2,text:'Fictional patient died at 17:00. Provider notified.'};state.version=String(Number(state.version)+1);},advance(ms:number){now+=ms;},setResult(value:AdapterResult){result=value;},setFailure(){failTransport=true;},setConflict(){failWrite=true;},setInvalid(){invalidContext=true;}};
}
test('approved exact version saved first; confirmed unsigned result; duplicate submission never calls vendor twice',async()=>{
  const f=fixture(),approval=await f.service.prepare(f.document);
  assert.equal(f.calls,0);assert.equal(approval.destination.patient,'Fictional Alex');
  assert.ok(!approval.ticket.includes('patient died'));
  const receipt=await f.service.submit(approval.ticket,true);
  assert.equal(receipt.state,'sent');assert.equal(receipt.noteStatus,'unsigned');assert.equal(f.calls,1);
  assert.deepEqual(await f.service.submit(approval.ticket,true),receipt);assert.equal(f.calls,1);
  assert.deepEqual(f.audit.map(a=>a.action),['requested','approved','successful']);
  assert.ok(!JSON.stringify(f.audit).includes('Fictional patient'));
});
test('cancel/absent approval and forged approval cannot submit',async()=>{
  const f=fixture(),a=await f.service.prepare(f.document);
  assert.equal(f.calls,0);assert.equal(Object.keys(f.state.journal).length,0);
  await assert.rejects(f.service.submit(a.ticket,false),/Explicit review/);
  await assert.rejects(f.service.submit('forged',true),/Invalid review/);assert.equal(f.calls,0);
});
test('latest saved manual edit must exactly match approved snapshot; outdated approval rejected',async()=>{
  const f=fixture(),a=await f.service.prepare(f.document);f.edit();
  await assert.rejects(f.service.submit(a.ticket,true),/Documentation changed/);assert.equal(f.calls,0);
  const b=await f.service.prepare(f.document);await f.service.submit(b.ticket,true);
  assert.equal((f.inputs[0] as {document:{text:string}}).document.text,f.document.text);
});
test('atomic claim prevents simultaneous repeated clinical notes',async()=>{
  const f=fixture(),a=await f.service.prepare(f.document);
  const results=await Promise.allSettled(Array.from({length:10},()=>f.service.submit(a.ticket,true)));
  assert.equal(f.calls,1);assert.ok(results.some(r=>r.status==='fulfilled'));
});
test('pre-send CAS conflict cannot invoke transport',async()=>{
  const f=fixture(),a=await f.service.prepare(f.document);f.setConflict();
  await assert.rejects(f.service.submit(a.ticket,true),/Another save/);assert.equal(f.calls,0);
});
test('only a vendor-confirmed non-creation is retryable with renewed clinician approval',async()=>{
  const f=fixture();f.setResult({state:'failed',definitelyNotCreated:true});
  const a=await f.service.prepare(f.document);assert.equal((await f.service.submit(a.ticket,true)).state,'failed');
  assert.equal((await f.service.submit(a.ticket,true)).state,'failed');assert.equal(f.calls,1,'Failed attempt approval cannot be replayed');
  f.setResult({state:'sent',reference:'synthetic-note',noteStatus:'preliminary'});
  const b=await f.service.prepare(f.document);assert.equal((await f.service.submit(b.ticket,true)).state,'sent');
  assert.equal(f.calls,2);assert.ok(f.audit.some(a=>a.action==='retried'));
});
test('timeout or transport exception is uncertain, remains durable, and cannot be blindly retried',async()=>{
  const f=fixture();f.setFailure();const a=await f.service.prepare(f.document);
  assert.equal((await f.service.submit(a.ticket,true)).state,'uncertain');
  assert.equal((await f.service.submit(a.ticket,true)).state,'uncertain');
  await assert.rejects(f.service.prepare(f.document),/unknown/);assert.equal(f.calls,1);
  assert.ok(f.audit.some(a=>a.action==='uncertain'));
});
test('an invalid successful response is never presented as success',async()=>{
  const f=fixture();f.setResult({state:'sent',reference:''});const a=await f.service.prepare(f.document);
  assert.equal((await f.service.submit(a.ticket,true)).state,'uncertain');
});
for(const [name,patch,match] of [
  ['expired session',{expiresAt:'2000-01-01'},/expired/],
  ['missing write permission',{scopes:[]},/permission/],
  ['missing patient',{patient:''},/destination chart/],
  ['missing clinician',{clinician:''},/destination chart/],
  ['production data',{sandbox:false},/not enabled/],
] as const)test(name+' denied before transport',async()=>{
  const f=fixture();f.setContext('scopes' in patch?{scopes:[...patch.scopes]}:patch);await assert.rejects(f.service.prepare(f.document),match);assert.equal(f.calls,0);
});
for(const field of ['organizationId','patient','encounter','clinician','sessionId'] as const)test('approval cannot cross '+field,async()=>{
  const f=fixture(),a=await f.service.prepare(f.document);f.setContext({[field]:'foreign'});
  await assert.rejects(f.service.submit(a.ticket,true));assert.equal(f.calls,0);
});
test('invalid patient/encounter association rejected; expired approval rejected',async()=>{
  const f=fixture();f.setInvalid();await assert.rejects(f.service.prepare(f.document),/destination chart/);
  const g=fixture(),a=await g.service.prepare(g.document);g.advance(120001);await assert.rejects(g.service.submit(a.ticket,true),/approval expired/);
});
test('adapter unavailable cannot be bypassed by flag; no unverified scope implied',async()=>{
  const f=fixture();Object.assign(f.adapter,{ready:false});await assert.rejects(f.service.prepare(f.document),/not enabled/);assert.equal(f.calls,0);
});
test('post-send edits preserve receipt and prohibit automatic resubmission; intentional duplicate clears receipt',async()=>{
  const f=fixture(),a=await f.service.prepare(f.document),receipt=await f.service.submit(a.ticket,true);f.edit();
  await assert.rejects(f.service.prepare(f.document),/changed since submission/);assert.equal(f.calls,1);
  const note={id:'note-a',title:'Fictional',favoriteName:'Fictional',preview:'old',modeId:'nurse',templateId:'custom',createdAt:'now',lastUpdated:'now',contentRevision:1,ehrReceipt:receipt};
  const updated=upsertEnterpriseNote([note],{...note,preview:'edited'})[0];assert.deepEqual(updated.ehrReceipt,receipt);assert.equal(updated.contentRevision,2);
  const duplicate=duplicateEnterpriseNote(updated);assert.notEqual(duplicate.id,note.id);assert.equal(duplicate.ehrReceipt,undefined);
  assert.equal(reconcileEnterpriseReceipt({...note,ehrReceipt:receipt}).ehrReceipt,undefined);
});
test('ephemeral reviewed body can be submitted without persistent documents; journal contains no clinical text',async()=>{
  const f=fixture(),document=structuredClone(f.document),approval=await f.service.prepare(document);
  f.state.documents.splice(0);
  const receipt=await f.service.submit(approval.ticket,true,document);
  assert.equal(receipt.state,'sent');assert.equal(f.calls,1);assert.equal(f.state.documents.length,0);
  assert.doesNotMatch(JSON.stringify(f.state.journal),/Fictional patient|17:00|text/);
  assert.deepEqual(await f.service.submit(approval.ticket,true,document),receipt);assert.equal(f.calls,1);
});
test('ephemeral document cannot substitute another body, version, mode or template after approval',async()=>{
  for(const change of [{text:'Different fictional note.'},{version:2},{mode:'physician'},{template:'another'}]){
    const f=fixture(),document=structuredClone(f.document),approval=await f.service.prepare(document);f.state.documents.splice(0);
    await assert.rejects(f.service.submit(approval.ticket,true,{...document,...change}),/Documentation changed/);assert.equal(f.calls,0);
  }
});
