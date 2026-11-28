import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { hash, seal, unseal } from '../lib/server/smart/crypto.ts';
import { emptyClinicianWorkspace } from '../lib/enterprise/clinician-workspace.ts';

test('authenticated workspace loads and saves encrypted session data; no tokens or cross-organization access; stale writers denied',async(t)=>{
  const previous={...process.env};
  const key=randomBytes(32),handle=randomBytes(32).toString('base64url'),sessionHash=hash(handle);
  const organization='11111111-1111-4111-8111-111111111111',connection='22222222-2222-4222-8222-222222222222';
  const version=new Date().toISOString(),context=`session:${sessionHash}:${organization}`;
  const tokens={access_token:'synthetic-access-private',refresh_token:'synthetic-refresh-private',patient:'synthetic-patient-private',encounter:'synthetic-encounter-private',scope:'mock/notes.create'};
  const payload={tokens,identity:{subject:'synthetic-clinician',fhirUser:'Practitioner/synthetic-private'},issuer:'https://ehr.example.com/fhir',clientId:'synthetic-client'};
  let row={id:'33333333-3333-4333-8333-333333333333',organization_id:organization,connection_id:connection,launch_id:'44444444-4444-4444-8444-444444444444',session_hash:sessionHash,encrypted_payload:seal(payload,key,context),expires_at:new Date(Date.now()+3600000).toISOString(),updated_at:version,revoked_at:null};
  let foreign=false,writes=0;const calls=[];
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://synthetic.supabase.co';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-service-key';process.env.SMART_SESSION_ENCRYPTION_KEY=key.toString('base64');
  t.after(()=>{for(const name of ['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SMART_SESSION_ENCRYPTION_KEY']){if(previous[name]===undefined)delete process.env[name];else process.env[name]=previous[name];}});
  t.mock.method(globalThis,'fetch',async(input,init)=>{
    const request=new Request(input,init),url=new URL(request.url),table=url.pathname.split('/').at(-1);
    calls.push({table,method:request.method});
    // All HTTP is intercepted. This fixture cannot contact Supabase, Epic, or OpenAI.
    let data=[];
    if(table==='smart_connections')data=[{id:connection,organization_id:foreign?'foreign-organization':organization,enabled:true,vendor:'smart',client_id:'synthetic-client',updated_at:version}];
    else if(table==='enterprise_rate_limit')return Response.json(true);
    else if(table==='organizations')data=[{status:'Active'}];
    else if(table==='smart_launch_sessions')data=[{connection_version:version}];
    else if(table==='smart_sessions'){
      assert.equal(url.searchParams.get('revoked_at'),'is.null');assert.match(url.searchParams.get('expires_at'),/^gt\./);
      if(request.method==='PATCH'){
        assert.equal(url.searchParams.get('organization_id'),'eq.'+organization);
        if(url.searchParams.get('updated_at')==='eq.'+row.updated_at){const patch=await request.json();assert.deepEqual(Object.keys(patch),['encrypted_payload']);row={...row,...patch,updated_at:new Date(Date.parse(row.updated_at)+1).toISOString()};writes++;data=[{updated_at:row.updated_at}];}
      }else if(!row.revoked_at&&Date.parse(row.expires_at)>Date.now())data=[row];
    }else throw new Error('Unexpected outbound request in isolated fixture.');
    return Response.json(request.headers.get('accept')?.includes('vnd.pgrst.object')?data[0]??null:data);
  });
  const {default:worker}=await import('../dist/server/index.js');
  const request=(path,body)=>worker.fetch(new Request('https://www.shiftnote.care'+path,{method:body?'POST':'GET',headers:{cookie:'__Host-shiftnote-smart-session='+handle,origin:'https://www.shiftnote.care','Content-Type':'application/json'},...(body?{body:JSON.stringify(body)}:{})}),{NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-key',SMART_SESSION_ENCRYPTION_KEY:key.toString('base64'),ASSETS:{fetch:async()=>new Response('',{status:404})}},{waitUntil(){},passThroughOnException(){}});
  const demo=await request('/enterprise/clinician/demo');assert.equal(demo.status,200);
  const demoHtml=await demo.text();assert.doesNotMatch(demoHtml,/synthetic-access-private|synthetic-refresh-private|synthetic-clinician/);
  assert.deepEqual(calls,[],'Public demo must not read an existing authenticated SMART session');
  const first=await request('/api/enterprise/clinician/state');assert.equal(first.status,200,JSON.stringify(calls));const initial=await first.json();assert.deepEqual(initial.workspace,emptyClinicianWorkspace());assert.ok(!JSON.stringify(initial).includes('synthetic-access-private'));
  const workspace=emptyClinicianWorkspace();workspace.documentationId='note';workspace.history=[{id:'note',title:'Synthetic',favoriteName:'Synthetic',preview:'Synthetic clinical documentation',modeId:'nurse',templateId:workspace.templateId,createdAt:version,lastUpdated:version,ehrDelivery:{lastAttempt:'sent',lastSuccessfulRevision:1,editedSinceSubmission:false}}];
  const saved=await request('/api/enterprise/clinician/state',{workspace:{...workspace,organizationId:'foreign',tokens:{access_token:'forged'}},revision:initial.revision});assert.equal(saved.status,200);assert.equal(writes,1);
  assert.deepEqual((await saved.json()).documentRevisions,[{id:'note',revision:1}]);
  const stored=unseal(row.encrypted_payload,key,context);assert.deepEqual(stored.tokens,tokens);assert.equal(stored.workspace.organizationId,undefined);assert.equal(stored.workspace.tokens,undefined);assert.ok(!row.encrypted_payload.includes('Synthetic clinical documentation'));
  const loaded=await (await request('/api/enterprise/clinician/state')).json();assert.equal(loaded.workspace.history[0].preview,'Synthetic clinical documentation');
  assert.equal((await request('/api/enterprise/clinician/state',{workspace,revision:initial.revision})).status,409);assert.equal(writes,1);
  assert.equal(loaded.workspace.documentationId,'note');assert.equal(loaded.workspace.history[0].ehrDelivery,undefined,'Client cannot forge successful delivery');
  for(let i=0;i<3;i++){
    const current=await (await request('/api/enterprise/clinician/state')).json();
    current.workspace.history[0].preview='Updated fictional documentation';
    current.workspace.history[0].ehrDelivery={lastAttempt:'unavailable',editedSinceSubmission:false};
    assert.equal((await request('/api/enterprise/clinician/state',{workspace:current.workspace,revision:current.revision})).status,200);
  }
  const final=await (await request('/api/enterprise/clinician/state')).json();assert.equal(final.workspace.history.length,1);assert.equal(final.workspace.history[0].contentRevision,2);assert.equal(final.workspace.history[0].ehrDelivery.lastAttempt,'unavailable');
  const beforeDisabled=writes;
  for(const operation of ['ehr-prepare','ehr-submit']){
    const response=await request('/api/enterprise/clinician/'+operation,{documentId:'note',text:'Updated fictional documentation',ticket:'synthetic',approved:true,organizationId:'foreign',patient:'attacker'});
    assert.equal(response.status,503);assert.doesNotMatch(await response.text(),/synthetic-access-private|synthetic-refresh-private|synthetic-patient-private|synthetic-encounter-private|Practitioner/);
  }
  assert.equal(writes,beforeDisabled,'Unconfigured write-back cannot create submission claims or modify History');
  // Server journal is authoritative, encrypted, retained even if the local History entry is removed.
  const receipt={submissionId:'synthetic-submission',state:'sent',revision:2,at:version,noteStatus:'unsigned'};
  const journal={note:{binding:'synthetic',approvalHash:'synthetic',documentHash:'synthetic',approvedAt:version,receipt}};
  row.encrypted_payload=seal({...unseal(row.encrypted_payload,key,context),ehrSubmissions:journal},key,context);
  const withReceipt=await (await request('/api/enterprise/clinician/state')).json();assert.deepEqual(withReceipt.workspace.history[0].ehrReceipt,receipt);
  withReceipt.workspace.history[0].preview='Fictional edit after EHR submission';withReceipt.workspace.history[0].ehrReceipt={state:'failed'};
  assert.equal((await request('/api/enterprise/clinician/state',{workspace:withReceipt.workspace,revision:withReceipt.revision})).status,200);
  const afterEdit=await (await request('/api/enterprise/clinician/state')).json();assert.deepEqual(afterEdit.workspace.history[0].ehrReceipt,receipt);assert.equal(afterEdit.workspace.history[0].contentRevision,3);
  assert.equal((await request('/api/enterprise/clinician/state',{workspace:{...afterEdit.workspace,history:[]},revision:afterEdit.revision})).status,200);
  assert.deepEqual(unseal(row.encrypted_payload,key,context).ehrSubmissions,journal);
  assert.equal((await request('/enterprise/clinician')).headers.get('location'),'https://www.shiftnote.care/enterprise/clinician/workspace');
  foreign=true;assert.equal((await request('/api/enterprise/clinician/state')).status,401);foreign=false;
  row.revoked_at=new Date().toISOString();assert.equal((await request('/api/enterprise/clinician/state')).status,401);
  row.revoked_at=null;row.expires_at=new Date(Date.now()-1000).toISOString();assert.equal((await request('/api/enterprise/clinician/state')).status,401);
});
