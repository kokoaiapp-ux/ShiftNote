import test from 'node:test';
import assert from 'node:assert/strict';
import { randomBytes } from 'node:crypto';
import { seal, unseal } from '../lib/server/smart/crypto';
import { expiredClinicalPayload } from '../lib/server/clinical-retention-core';
test('expired Enterprise scrub removes only clinical content; preserves receipts, tokens and context; active sessions untouched',()=>{
  const key=randomBytes(32),context='session:hash:org',now=Date.now();
  const retained={tokens:{access_token:'synthetic-only'},identity:{fhirUser:'Practitioner/synthetic'},ehrSubmissions:{one:{receipt:{state:'sent'},documentHash:'digest',reference:'synthetic-reference'}}};
  const row={session_hash:'hash',organization_id:'org',expires_at:new Date(now-1000).toISOString(),encrypted_payload:seal({...retained,workspace:{history:[{preview:'Fictional clinical body'}],messages:[{text:'Fictional transcript'}],customTemplates:[{content:'Fictional original note'}]}},key,context)};
  const cleared=expiredClinicalPayload(row,key,now)!;assert.deepEqual(unseal(cleared,key,context),retained);assert.doesNotMatch(cleared,/Fictional/);
  assert.equal(expiredClinicalPayload({...row,expires_at:new Date(now+1000).toISOString()},key,now),null);
  assert.equal(expiredClinicalPayload({...row,expires_at:'invalid'},key,now),null);
  assert.throws(()=>expiredClinicalPayload({...row,organization_id:'foreign'},key,now));
  assert.throws(()=>expiredClinicalPayload(row,randomBytes(32),now));
});
