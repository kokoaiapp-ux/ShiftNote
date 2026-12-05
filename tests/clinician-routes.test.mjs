import assert from 'node:assert/strict';
import test from 'node:test';
const {default:worker}=await import('../dist/server/index.js');
async function request(path,init={}){return worker.fetch(new Request('https://www.shiftnote.care'+path,init),{ASSETS:{fetch:async()=>new Response('',{status:404})}},{waitUntil(){},passThroughOnException(){}});}
test('clinician demo is public, isolated from analytics, and linked only from Enterprise',async()=>{
  const response=await request('/enterprise/clinician/demo');assert.equal(response.status,200);
  const html=await response.text();assert.match(html,/ShiftNote Clinician Workspace/);assert.match(html,/Opening your workspace/);assert.doesNotMatch(html,/googletagmanager\.com|connect\.facebook\.net|analytics\.tiktok\.com/);
  const landing=await (await request('/enterprise')).text();assert.match(landing,/href="\/enterprise\/clinician\/demo"/);assert.match(landing,/View Clinician Workspace Demo/);
});
test('real workspace cannot be opened with an admin, demo query, or absent SMART session',async()=>{
  for(const path of ['/enterprise/clinician/workspace','/enterprise/clinician/workspace?demo=true']){const response=await request(path);assert.equal(response.status,307);assert.match(response.headers.get('location'),/\/fhir\/error$/);}
  const response=await request('/api/enterprise/clinician/state?demo=true');assert.equal(response.status,401);assert.match(response.headers.get('cache-control'),/no-store/);
});
test('AI, voice, state and submission endpoints reject missing SMART sessions and cross-origin mutations',async()=>{
  for(const operation of ['chat','update','transcribe','templates','usage','ehr-prepare','ehr-submit']){
    const path='/api/enterprise/clinician/'+operation;
    const denied=await request(path,{method:'POST',headers:{origin:'https://attacker.example','Content-Type':'application/json'},body:'{}'});assert.equal(denied.status,403);
    const unauthenticated=await request(path,{method:'POST',headers:{origin:'https://www.shiftnote.care','Content-Type':'application/json'},body:JSON.stringify({demo:true,organizationId:'foreign'})});assert.equal(unauthenticated.status,401);
  }
});
test('no public EHR write-back endpoint is exposed',async()=>{
  assert.equal((await request('/api/enterprise/clinician/state',{method:'POST',headers:{origin:'https://www.shiftnote.care','Content-Type':'application/json'},body:'{}'})).status,404,'Clinical session auto-save endpoint removed');
  const response=await request('/api/enterprise/clinician/send-to-ehr',{method:'POST',headers:{origin:'https://www.shiftnote.care'}});assert.equal(response.status,404);
  for(const operation of ['ehr-prepare','ehr-submit']){
    const response=await request('/api/enterprise/clinician-demo/'+operation,{method:'POST',headers:{origin:'https://www.shiftnote.care','Content-Type':'application/json'},body:'{}'});assert.equal(response.status,404);
  }
});
