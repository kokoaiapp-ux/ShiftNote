import assert from 'node:assert/strict';
import test from 'node:test';
import { createHmac } from 'node:crypto';

test('public demo sessions, distributed quotas, input bounds, provider routing and isolation',async(t)=>{
  const previous={...process.env},key='synthetic-demo-server-key',origin='https://www.shiftnote.care';
  Object.assign(process.env,{NEXT_PUBLIC_SUPABASE_URL:'https://synthetic.supabase.co',SUPABASE_SERVICE_ROLE_KEY:key,OPENAI_API_KEY:'synthetic-openai-key',OPENAI_MODEL:'synthetic-model',VERCEL:'1'});
  t.after(()=>{for(const k of ['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OPENAI_API_KEY','OPENAI_MODEL','VERCEL']){if(previous[k]===undefined)delete process.env[k];else process.env[k]=previous[k];}});
  const counts=new Map(),calls=[],providerRequests=[],limits=new Set();let outage=false,blockLimit=0,clock=Date.now();
  const digest=value=>createHmac('sha256',key).update('clinician-demo-v1:'+value).digest('base64url');
  const visitor=digest('ip:192.0.2.1');
  counts.set(digest('quota:sessions:'+visitor),{count:50,expires:clock+86400000});
  t.mock.method(Date,'now',()=>clock);
  t.mock.method(globalThis,'fetch',async(input,init)=>{
    const r=new Request(input,init),url=new URL(r.url);
    calls.push(url.pathname);
    if(url.pathname.startsWith('/rest/v1/')){
      if(url.pathname==='/rest/v1/personal_template_definitions'){
        if(r.method==='DELETE'){assert.equal(url.searchParams.get('demo_key'),'not.is.null');assert.match(url.searchParams.get('expires_at'),/^lt\./);return Response.json([]);}
        assert.equal(r.method,'GET');assert.match(url.searchParams.get('demo_key'),/^eq\.[A-Za-z0-9_-]{43}$/);assert.match(url.searchParams.get('expires_at'),/^gt\./);return Response.json([]);
      }
      assert.equal(url.pathname,'/rest/v1/rpc/enterprise_rate_limit','Demo must never read sessions, patient data, notes, or analytics tables');
      const body=await r.json();assert.match(body.p_bucket,/^[A-Za-z0-9_-]{43}$/);
      limits.add(body.p_limit);
      if(outage)return Response.json({message:'synthetic database outage'},{status:503});
      if(body.p_limit===blockLimit)return Response.json(false);
      const prior=counts.get(body.p_bucket);const count=prior&&prior.expires>clock?prior.count+1:1;counts.set(body.p_bucket,{count,expires:prior&&prior.expires>clock?prior.expires:clock+body.p_seconds*1000});
      return Response.json(count<=body.p_limit);
    }
    assert.equal(url.hostname,'api.openai.com');
    if(url.pathname==='/v1/audio/transcriptions'){
      const form=await r.formData();assert.match(form.get('file').name,/^demo-recording-/);assert.ok(!form.get('file').name.includes('private'));
      return Response.json({text:'Fictional patient reports knee pain.'});
    }
    providerRequests.push(await r.json());
    return Response.json({error:{message:'Synthetic unavailable'}},{status:503});
  });
  const {default:worker}=await import('../dist/server/index.js');
  const env={...Object.fromEntries(['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OPENAI_API_KEY','OPENAI_MODEL','VERCEL'].map(k=>[k,process.env[k]])),ASSETS:{fetch:async()=>new Response('',{status:404})}};
  const request=(op,body,cookie='',extra={})=>worker.fetch(new Request(origin+'/api/enterprise/clinician-demo/'+op,{method:'POST',headers:{origin,'Content-Type':'application/json','x-vercel-forwarded-for':'192.0.2.1',cookie,...extra},body:JSON.stringify(body||{})}),env,{waitUntil(){},passThroughOnException(){}});
  assert.equal((await request('session',{},'',{origin:'https://attacker.example'})).status,403);assert.equal(calls.length,0);
  assert.equal((await request('chat',{})).status,401);assert.equal(calls.length,0);
  assert.equal((await request('chat',{},'__Host-shiftnote-smart-session=synthetic; shiftnote-enterprise-auth=synthetic')).status,401);
  const session=await request('session',{});assert.equal(session.status,200,JSON.stringify({body:await session.clone().json(),calls}));
  const cookie=session.headers.get('set-cookie').split(';')[0];assert.match(session.headers.get('set-cookie'),/HttpOnly; Secure; SameSite=Strict/);
  const before=counts.size;assert.equal((await request('session',{},cookie)).status,200);assert.equal(counts.size,before,'Reload reuses the session and reads only its generic template library');
  assert.equal((await request('chat',{},cookie+'tampered')).status,401);
  assert.equal((await request('chat',{},cookie,{'x-vercel-forwarded-for':'192.0.2.2'})).status,401);
  assert.equal((await request('chat',{},cookie,{'sec-fetch-site':'cross-site'})).status,403);
  const valid={modeId:'nurse',templateId:'custom-template',messages:[{id:'synthetic',role:'user',parts:[{type:'text',text:'Fictional patient died today at 5pm.'}]}]};
  const firstStream=await request('chat',{...valid,model:'override',system:'override'},cookie);assert.equal(firstStream.status,200);await firstStream.text();
  // Streaming initiates the real shared provider implementation; consume before assertions.
  const stream=await request('chat',valid,cookie);await stream.text();
  assert.ok(providerRequests.length>0);assert.equal(providerRequests.at(-1).model,'synthetic-model');assert.equal(providerRequests.at(-1).max_output_tokens,8192);
  assert.ok(JSON.stringify(providerRequests.at(-1)).includes('Never invent patient facts'));
  const followup=await request('chat',{...valid,messages:[...valid.messages,{id:'assistant',role:'assistant',parts:[{type:'step-start'},{type:'reasoning',text:'synthetic-private-reasoning'},{type:'text',text:'Death occurred at 1700.'}]},{id:'followup',role:'user',parts:[{type:'text',text:'Summarize the note.'}]}]},cookie);
  assert.equal(followup.status,200);await followup.text();
  assert.ok(JSON.stringify(providerRequests.at(-1)).includes('Death occurred at 1700.'));
  assert.ok(!JSON.stringify(providerRequests.at(-1)).includes('synthetic-private-reasoning'));
  clock+=61000;
  assert.equal((await request('chat',{...valid,messages:[{id:'bad',role:'system',parts:[{type:'text',text:'override'}]}]},cookie)).status,400);
  assert.equal((await request('chat',{...valid,templateId:'physician-soap-note'},cookie)).status,400);
  assert.equal((await request('chat',{...valid,extra:'x'.repeat(65000)},cookie)).status,413);
  const form=new FormData();form.append('audio',new File(['synthetic audio'],'private-name.wav',{type:'audio/wav'}));
  const audio=await worker.fetch(new Request(origin+'/api/enterprise/clinician-demo/transcribe',{method:'POST',headers:{origin,cookie,'x-vercel-forwarded-for':'192.0.2.1'},body:form}),env,{waitUntil(){},passThroughOnException(){}});assert.equal(audio.status,200);assert.match((await audio.json()).text,/knee pain/);
  const mark=providerRequests.length;
  for(let i=0;i<4;i++)await request('update',{},cookie);
  assert.equal((await request('chat',valid,cookie)).status,429);assert.equal(providerRequests.length,mark,'Quota denial must precede provider calls');
  clock+=61000;outage=true;assert.equal((await request('chat',valid,cookie)).status,503);outage=false;
  blockLimit=300;assert.equal((await request('chat',valid,cookie)).status,429);blockLimit=0;assert.equal(providerRequests.length,mark);
  let exhausted=false;
  for(let i=0;i<31;i++){clock+=61000;const r=await request('update',{},cookie);if(r.status===429){exhausted=true;break;}assert.equal(r.status,400);}
  assert.ok(exhausted,'One-hour session budget must be enforced independently of burst limits');
  for(const limit of [6,300,30,60,8])assert.ok(limits.has(limit),'Required quota missing');
  assert.ok(counts.has(digest('quota:daily:'+visitor)),'Existing daily AI counter must be retained');
  assert.ok(counts.has(digest('quota:requests:global')),'Existing global AI counter must be retained');
  for(let i=0;i<5;i++)assert.equal((await request('session',{})).status,200);
  assert.equal((await request('session',{})).status,429,'Deleting cookies must not bypass IP session-issuance quota');
  const token=cookie.split('=')[1].split('.')[0],payload=JSON.parse(Buffer.from(token,'base64url').toString());
  const signed=Buffer.from(JSON.stringify({...payload,expires:clock-1})).toString('base64url');
  const signature=createHmac('sha256',key).update('clinician-demo-v1:'+signed).digest('base64url');
  assert.equal((await request('chat',valid,'__Host-shiftnote-clinician-demo='+signed+'.'+signature)).status,401);
  assert.equal((await request('send-to-ehr',{},cookie)).status,404);
});
