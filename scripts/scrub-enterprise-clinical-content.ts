// Explicit operator command. Works against the existing production schema; no
// unrelated migration is needed to carry out the approved legacy-content scrub.
// Only aggregate counts are printed. Default is read-only; --apply mutates.
import { createClient } from '@supabase/supabase-js';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { isDeepStrictEqual } from 'node:util';
import { encryptionKey, unseal } from '../lib/server/smart/crypto';
import { expiredClinicalPayload } from '../lib/server/clinical-retention-core';
import type { SmartDatabase } from '../types/smart';

let stage='environment preflight';
async function main(){
  const env=parseEnv(readFileSync('.env.local','utf8'));
  const url=env.NEXT_PUBLIC_SUPABASE_URL,serviceKey=env.SUPABASE_SERVICE_ROLE_KEY;
  if(!url||!serviceKey||new URL(url).hostname!=='qzdvfmtfjasdeqrfdspm.supabase.co')throw new Error('Wrong project or missing credentials.');
  const key=encryptionKey(env.SMART_SESSION_ENCRYPTION_KEY);
  const db=createClient<SmartDatabase>(url,serviceKey,{auth:{persistSession:false,autoRefreshToken:false}});
  const apply=process.argv.includes('--apply'),now=Date.now(),cutoff=new Date(now).toISOString();
  const totals={scanned:0,clinicalContent:0,cleared:0,verified:0,alreadyEmpty:0,failed:0,conflicts:0};
  let cursor='';
  for(;;){
    stage='expired-session read';
    let query=db.from('smart_sessions').select('id,organization_id,session_hash,encrypted_payload,expires_at,updated_at').lt('expires_at',cutoff).order('id').limit(100);
    if(cursor)query=query.gt('id',cursor);
    const batch=await query;if(batch.error)throw new Error('Query failed.');
    if(!batch.data.length)break;
    for(const row of batch.data){
      totals.scanned++;
      try{
        const context=`session:${row.session_hash}:${row.organization_id}`;
        const original=unseal<Record<string,unknown>>(row.encrypted_payload,key,context);
        if(!Object.hasOwn(original,'workspace')){totals.alreadyEmpty++;continue;}
        totals.clinicalContent++;
        const encrypted=expiredClinicalPayload(row,key,now);
        if(!encrypted){totals.conflicts++;continue;}
        const {workspace:discard,...retained}=original;void discard;
        if(!isDeepStrictEqual(unseal(encrypted,key,context),retained))throw new Error('Preservation check failed.');
        if(!apply)continue;
        // The existing updated_at trigger and compare-and-swap prevent a cleanup
        // from overwriting concurrent receipt/token updates or a renewed session.
        const result=await db.from('smart_sessions').update({encrypted_payload:encrypted}).eq('id',row.id).eq('organization_id',row.organization_id).eq('updated_at',row.updated_at).lt('expires_at',cutoff).select('id').maybeSingle();
        if(result.error)throw new Error('Update failed.');
        if(!result.data){totals.conflicts++;continue;}
        totals.cleared++;
        const verified=await db.from('smart_sessions').select('encrypted_payload').eq('id',row.id).eq('organization_id',row.organization_id).single();
        if(verified.error||!isDeepStrictEqual(unseal(verified.data.encrypted_payload,key,context),retained))throw new Error('Readback failed.');
        totals.verified++;
      }catch{totals.failed++;}
    }
    cursor=batch.data.at(-1)!.id;
  }
  console.log(JSON.stringify({mode:apply?'apply':'dry-run',...totals}));
  if(totals.failed||totals.conflicts)process.exitCode=1;
}
main().catch(()=>{console.error(`Expired Enterprise clinical content verification failed at ${stage}. No secret values were logged.`);process.exitCode=1;});
