import assert from 'node:assert/strict';
import test from 'node:test';
import { randomBytes } from 'node:crypto';
import { hash, seal, unseal } from '../lib/server/smart/crypto.ts';
import { emptyClinicianWorkspace } from '../lib/enterprise/clinician-workspace.ts';

test('authenticated workspace keeps clinical bodies ephemeral; opaque context binding, receipt isolation, and revoked/foreign sessions denied',async(t)=>{
  const previous={...process.env};
  const key=randomBytes(32),handle=randomBytes(32).toString('base64url'),sessionHash=hash(handle);
  const organization='11111111-1111-4111-8111-111111111111',connection='22222222-2222-4222-8222-222222222222';
  const version=new Date().toISOString(),context=`session:${sessionHash}:${organization}`;
  const tokens={access_token:'synthetic-access-private',refresh_token:'synthetic-refresh-private',patient:'synthetic-patient-private',encounter:'synthetic-encounter-private',scope:'mock/notes.create'};
  const payload={tokens,identity:{subject:'synthetic-clinician',fhirUser:'Practitioner/synthetic-private'},issuer:'https://ehr.example.com/fhir',clientId:'synthetic-client'};
  let row={id:'33333333-3333-4333-8333-333333333333',organization_id:organization,connection_id:connection,launch_id:'44444444-4444-4444-8444-444444444444',session_hash:sessionHash,encrypted_payload:seal(payload,key,context),expires_at:new Date(Date.now()+3600000).toISOString(),updated_at:version,revoked_at:null};
  let foreign=false,writes=0,binding="";const calls=[],personalTemplates=[];
  process.env.NEXT_PUBLIC_SUPABASE_URL='https://synthetic.supabase.co';process.env.SUPABASE_SERVICE_ROLE_KEY='synthetic-service-key';process.env.SMART_SESSION_ENCRYPTION_KEY=key.toString('base64');
  t.after(()=>{for(const name of ['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','SMART_SESSION_ENCRYPTION_KEY']){if(previous[name]===undefined)delete process.env[name];else process.env[name]=previous[name];}});
  t.mock.method(globalThis,'fetch',async(input,init)=>{
    const request=new Request(input,init),url=new URL(request.url),table=url.pathname.split('/').at(-1);
    calls.push({table,method:request.method});
    // All HTTP is intercepted. This fixture cannot contact Supabase, Epic, or OpenAI.
    let data=[];
    if(table==='smart_connections')data=[{id:connection,organization_id:foreign?'foreign-organization':organization,enabled:true,vendor:'smart',client_id:'synthetic-client',updated_at:version}];
    else if(table==='enterprise_rate_limit')return Response.json(true);
    else if(table==='enterprise_documentation_policies')data=[];
    else if(table==='personal_template_definitions'){
      if(request.method==='POST'){const saved=await request.json();assert.equal(saved.organization_id,organization);assert.equal(saved.connection_id,connection);assert.match(saved.clinician_key,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(saved),/synthetic-patient-private|synthetic-encounter-private|MUST NOT PERSIST/);personalTemplates.push({...saved,id:'55555555-5555-4555-8555-555555555555',created_at:version});data=[personalTemplates.at(-1)];}
      else{assert.equal(url.searchParams.get('organization_id'),'eq.'+organization);assert.equal(url.searchParams.get('connection_id'),'eq.'+connection);data=personalTemplates.filter(r=>[...url.searchParams].every(([k,v])=>!v.startsWith('eq.')||r[k]===v.slice(3)));}
    }
    else if(table==='enterprise_usage_events'){
      const event=await request.json();assert.equal(event.organization_id,organization);assert.equal(event.connection_id,connection);
      assert.match(event.clinician_key,/^[a-f0-9]{64}$/);assert.doesNotMatch(JSON.stringify(event),/synthetic-patient-private|synthetic-encounter-private|Synthetic clinical documentation/);return Response.json([]);
    }
    else if(table==='organizations')data=[{status:'Active'}];
    else if(table==='smart_launch_sessions')data=[{connection_version:version}];
    else if(table==='smart_sessions'){
      if(url.searchParams.get('expires_at')?.startsWith('lt.')){assert.equal(request.method,'GET');assert.equal(url.searchParams.get('clinical_content_cleared_at'),'is.null');return Response.json([]);}
      assert.equal(url.searchParams.get('revoked_at'),'is.null');assert.match(url.searchParams.get('expires_at'),/^gt\./);
      if(request.method==='PATCH'){
        assert.equal(url.searchParams.get('organization_id'),'eq.'+organization);
        if(url.searchParams.get('updated_at')==='eq.'+row.updated_at){const patch=await request.json();assert.deepEqual(Object.keys(patch),['encrypted_payload']);row={...row,...patch,updated_at:new Date(Date.parse(row.updated_at)+1).toISOString()};writes++;data=[{updated_at:row.updated_at}];}
      }else if(!row.revoked_at&&Date.parse(row.expires_at)>Date.now())data=[row];
    }else throw new Error('Unexpected outbound request in isolated fixture.');
    return Response.json(request.headers.get('accept')?.includes('vnd.pgrst.object')?data[0]??null:data);
  });
  const {default:worker}=await import('../dist/server/index.js');
  const request=(path,body)=>worker.fetch(new Request('https://www.shiftnote.care'+path,{method:body?'POST':'GET',headers:{cookie:'__Host-shiftnote-smart-session='+handle,origin:'https://www.shiftnote.care','Content-Type':'application/json',...(binding?{'X-Workspace-Context':binding}:{})},...(body?{body:JSON.stringify(body)}:{})}),{NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.supabase.co',SUPABASE_SERVICE_ROLE_KEY:'synthetic-service-key',SMART_SESSION_ENCRYPTION_KEY:key.toString('base64'),ASSETS:{fetch:async()=>new Response('',{status:404})}},{waitUntil(){},passThroughOnException(){}});
  const demo=await request('/enterprise/clinician/demo');assert.equal(demo.status,200);
  const demoHtml=await demo.text();assert.doesNotMatch(demoHtml,/synthetic-access-private|synthetic-refresh-private|synthetic-clinician/);
  assert.deepEqual(calls,[],'Public demo must not read an existing authenticated SMART session');
  const first=await request('/api/enterprise/clinician/state');assert.equal(first.status,200,JSON.stringify(calls));const initial=await first.json();assert.deepEqual(initial.workspace,emptyClinicianWorkspace());assert.ok(!JSON.stringify(initial).includes('synthetic-access-private'));
  binding=initial.contextBinding;assert.match(binding,/^[a-f0-9]{64}$/);
  const templateId='66666666-6666-4666-8666-666666666666';
  assert.equal((await request('/api/enterprise/clinician/templates',{id:templateId,definition:{version:1,purposeId:'nurse-pain-assessment'},reviewed:true,clinician_key:'forged-client-owner',source:'MUST NOT PERSIST'})).status,200);
  assert.equal((await(await request('/api/enterprise/clinician/templates',{action:'list'})).json()).length,1);
  row.encrypted_payload=seal({...payload,identity:{...payload.identity,fhirUser:'Practitioner/different-clinician'}},key,context);
  binding=(await(await request('/api/enterprise/clinician/state')).json()).contextBinding;
  assert.equal((await(await request('/api/enterprise/clinician/templates',{action:'list'})).json()).length,0,'Another clinician in the same organization cannot view the template');
  row.encrypted_payload=seal(payload,key,context);binding=(await(await request('/api/enterprise/clinician/state')).json()).contextBinding;
  assert.equal((await(await request('/api/enterprise/clinician/templates',{action:'list'})).json()).length,1,'Verified owner regains their own generic template');
  const body={document:{id:'note',version:1,text:'Synthetic clinical documentation',mode:'nurse',template:'custom-template'},ticket:'synthetic',approved:true};
  assert.equal((await request('/api/enterprise/clinician/state',{workspace:{messages:[{text:'MUST NOT PERSIST'}]},revision:'forged'})).status,404);
  assert.equal(writes,0);assert.equal(unseal(row.encrypted_payload,key,context).workspace,undefined);
  for(const operation of ['ehr-prepare','ehr-submit']){
    const response=await request('/api/enterprise/clinician/'+operation,body);assert.equal(response.status,503);
    assert.doesNotMatch(await response.text(),/synthetic-access-private|synthetic-refresh-private|synthetic-patient-private|synthetic-encounter-private|Practitioner/);
  }
  assert.equal(writes,0,'Unconfigured adapters cannot create claims or persist notes');
  const receipt={submissionId:'synthetic-submission',state:'sent',revision:1,at:version};
  const journal={note:{binding:'synthetic',approvalHash:'synthetic',documentHash:'synthetic',approvedAt:version,receipt}};
  row.encrypted_payload=seal({...payload,ehrSubmissions:journal,workspace:{...emptyClinicianWorkspace(),history:[{preview:'LEGACY DO NOT RESTORE'}]}},key,context);
  const loaded=await(await request('/api/enterprise/clinician/state')).json();assert.deepEqual({...loaded.workspace,customTemplates:[]},emptyClinicianWorkspace());assert.equal(loaded.workspace.customTemplates[0].id,templateId,'Generic personal templates persist independently of clinical drafts');assert.doesNotMatch(JSON.stringify(loaded),/LEGACY DO NOT RESTORE|synthetic-submission/);
  assert.deepEqual(unseal(row.encrypted_payload,key,context).ehrSubmissions,journal,'Receipt journal is independent of browser clinical content');
  binding='forged';assert.equal((await request('/api/enterprise/clinician/ehr-prepare',body)).status,409);
  binding=initial.contextBinding;
  row.encrypted_payload=seal({...payload,tokens:{...tokens,patient:'different-fictional-patient'}},key,context);
  assert.equal((await request('/api/enterprise/clinician/ehr-prepare',body)).status,409,'Old browser draft cannot cross a verified chart change');
  const current=await(await request('/api/enterprise/clinician/context')).json();assert.notEqual(current.contextBinding,binding);
  assert.doesNotMatch(JSON.stringify(current),/different-fictional-patient|synthetic-access-private/);
  assert.equal((await request('/enterprise/clinician')).headers.get('location'),'https://www.shiftnote.care/enterprise/clinician/workspace');
  foreign=true;assert.equal((await request('/api/enterprise/clinician/state')).status,401);foreign=false;
  row.revoked_at=new Date().toISOString();assert.equal((await request('/api/enterprise/clinician/state')).status,401);
  row.revoked_at=null;row.expires_at=new Date(Date.now()-1000).toISOString();assert.equal((await request('/api/enterprise/clinician/state')).status,401);
});
