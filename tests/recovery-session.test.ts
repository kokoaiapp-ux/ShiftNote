import test from 'node:test';
import assert from 'node:assert/strict';
import {isRecoverySession} from '../lib/recovery-session';
test('reset requires verified recent recovery claims for the same user',()=>{
 const now=1800000000000, seconds=now/1000;
 const claims={sub:'test-user',exp:seconds+300,amr:[{method:'recovery',timestamp:seconds-60}]};
 assert.equal(isRecoverySession(claims,'test-user',now),true);
 for(const candidate of [null,{...claims,sub:'other'},{...claims,exp:seconds-1},{...claims,amr:[{method:'password',timestamp:seconds-60}]},{...claims,amr:[{method:'recovery',timestamp:seconds-3601}]},{...claims,amr:[{method:'recovery',timestamp:seconds+60}]}])assert.equal(isRecoverySession(candidate,'test-user',now),false);
});
