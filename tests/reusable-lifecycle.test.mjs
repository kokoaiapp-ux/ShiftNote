import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';

test('application template lifecycle: owner-scoped persistence, disabled initialization, preserved library',async t=>{
  const previous={...process.env};const names=['SUPABASE_SERVICE_ROLE_KEY','OPENAI_API_KEY','OPENAI_MODEL','VERCEL'];
  Object.assign(process.env,{SUPABASE_SERVICE_ROLE_KEY:'synthetic-service',OPENAI_API_KEY:'synthetic-ai',OPENAI_MODEL:'synthetic-model',VERCEL:'1'});
  t.after(()=>{for(const key of names)if(previous[key]===undefined)delete process.env[key];else process.env[key]=previous[key];});
  const rows=[];let aiCalls=0;
  t.mock.method(globalThis,'fetch',async(input,init)=>{
    const request=new Request(input,init),url=new URL(request.url);
    if(url.hostname==='api.openai.com'){
      aiCalls++;throw new Error('Personal templates must never call OpenAI');
    }
    assert.ok(url.pathname.startsWith('/rest/v1/'));
    if(url.pathname.endsWith('/enterprise_rate_limit'))return Response.json(true);

    assert.ok(url.pathname.endsWith('/personal_template_definitions'));
    if(request.method==='DELETE')return Response.json([]);
    const matches=row=>[...url.searchParams].every(([k,v])=>!v.startsWith('eq.')||row[k]===v.slice(3));
    let found=rows.filter(matches);
    if(request.method==='POST'){
      const body=await request.json();assert.doesNotMatch(JSON.stringify(body),/FICTIONAL_SOURCE_MUST_NOT_PERSIST/);
      const row={...body,id:randomUUID(),created_at:new Date().toISOString()};rows.push(row);found=[row];
    }
    if(request.method==='PATCH'){const body=await request.json();for(const row of found)Object.assign(row,body);}
    return Response.json(request.headers.get('accept')?.includes('vnd.pgrst.object')?found[0]??null:found);
  });
  const {default:worker}=await import('../dist/server/index.js');const origin='https://www.shiftnote.care';let cookie='';
  const request=(op,body)=>worker.fetch(new Request(origin+'/api/enterprise/clinician-demo/'+op,{method:'POST',headers:{origin,cookie,'Content-Type':'application/json','x-vercel-forwarded-for':'192.0.2.1'},body:JSON.stringify(body)}),{ASSETS:{fetch:async()=>new Response('',{status:404})}},{waitUntil(){},passThroughOnException(){}});
  const session=await request('session',{});assert.equal(session.status,200);cookie=session.headers.get('set-cookie').split(';')[0];
  const create=async()=>{const id=randomUUID();assert.equal((await request('templates',{id,reviewed:true,definition:{version:1,purposeId:'nurse-pain-assessment'},source:'FICTIONAL_SOURCE_MUST_NOT_PERSIST'})).status,200);return id;};
  const id=await create();
  for(let i=0;i<4;i++)assert.equal((await request('templates',{action:'initialize',id})).status,410);
  const library=await(await request('templates',{action:'list'})).json();assert.equal(library.length,1);assert.equal(library[0].id,id);
  assert.equal(aiCalls,0);assert.equal(rows.length,1);
  const previousCookie=cookie;cookie='';const other=await request('session',{});cookie=other.headers.get('set-cookie').split(';')[0];
  assert.equal((await(await request('templates',{action:'list'})).json()).length,0,'Other session cannot read personal templates');
  cookie=previousCookie;assert.equal((await(await request('templates',{action:'list'})).json()).length,1,'Owner can reopen saved template');
});
