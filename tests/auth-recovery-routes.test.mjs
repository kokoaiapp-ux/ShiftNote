import test from 'node:test';
import assert from 'node:assert/strict';
import worker from '../dist/server/index.js';
const request = path => worker.fetch(new Request('http://localhost:3000'+path), {ASSETS:{fetch:async()=>new Response('',{status:404})}}, {waitUntil(){},passThroughOnException(){}});
test('missing recovery code cleans callback URL and offers a new reset link', async () => {
  const response=await request('/auth/callback?next=%2Fupdate-password&error=expired_token');
  assert.equal(response.status,307);
  assert.equal(response.headers.get('location'),'http://localhost:3000/forgot-password?error=recovery_expired');
});
test('external callback destinations cannot redirect off origin', async () => {
  for(const next of ['//evil.invalid','/\\evil.invalid','https://evil.invalid']){
    const response=await request('/auth/callback?next='+encodeURIComponent(next));
    assert.equal(new URL(response.headers.get('location')).origin,'http://localhost:3000');
  }
});
test('recovery request and reset pages render without authenticated access', async()=>{
  for(const path of ['/forgot-password','/reset-password','/update-password']) {
    const response=await request(path);assert.equal(response.status,200);
    const html=await response.text();
    assert.doesNotMatch(html,/Open ShiftNote assistant|Active workspace|Current mode|Current template/);
  }
});
test('password reset rejects cross-origin submissions',async()=>{
 const response=await worker.fetch(new Request('http://localhost:3000/api/auth/reset-password',{method:'POST',headers:{origin:'https://evil.invalid','content-type':'application/json'},body:'{}'}),{ASSETS:{fetch:async()=>new Response('',{status:404})}},{waitUntil(){},passThroughOnException(){}});
 assert.equal(response.status,403);
 assert.match(response.headers.get('cache-control'),/no-store/);
});
