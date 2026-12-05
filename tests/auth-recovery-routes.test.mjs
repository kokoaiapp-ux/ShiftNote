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
  for(const path of ['/forgot-password','/update-password']) assert.equal((await request(path)).status,200);
});
