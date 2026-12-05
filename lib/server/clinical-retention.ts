import 'server-only';
import type { SupabaseClient } from '@supabase/supabase-js';
import type { WorkflowDatabase } from '@/types/workflows';
import { expiredClinicalPayload } from './clinical-retention-core';

export async function clearExpiredClinicalContent(db:SupabaseClient<WorkflowDatabase>,key:Buffer,options:{organizationId?:string;apply:boolean;limit?:number}){
  const now=new Date(),cutoff=now.toISOString();
  let query=db.from('smart_sessions').select('id,organization_id,session_hash,encrypted_payload,expires_at,updated_at').is('clinical_content_cleared_at',null).lt('expires_at',cutoff).order('expires_at').limit(options.limit||20);
  if(options.organizationId)query=query.eq('organization_id',options.organizationId);
  const result=await query;if(result.error)throw new Error('Clinical retention query unavailable.');
  const totals={scanned:result.data.length,cleared:0,failed:0,conflicts:0};
  for(const row of result.data){
    try{
      const encrypted=expiredClinicalPayload(row,key,now.getTime());if(encrypted===null){totals.conflicts++;continue;}
      if(!options.apply)continue;
      const update=await db.from('smart_sessions').update({encrypted_payload:encrypted,clinical_content_cleared_at:cutoff}).eq('id',row.id).eq('organization_id',row.organization_id).eq('updated_at',row.updated_at).is('clinical_content_cleared_at',null).lt('expires_at',cutoff).select('id').maybeSingle();
      if(update.error)totals.failed++;else if(update.data)totals.cleared++;else totals.conflicts++;
    }catch{totals.failed++;}
  }
  return totals;
}
