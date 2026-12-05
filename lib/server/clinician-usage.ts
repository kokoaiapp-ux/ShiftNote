import 'server-only';
import { createHmac } from 'node:crypto';
import { workspaceRecord } from './clinician-workspace';
import { getSmartSession } from './smart/service';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { CUSTOM_TEMPLATE_ID, modes, templates } from '@/lib/product-data';
import type { UsageEvent } from '@/types/workflows';

export async function clinicianUsage(request:Request){
  const row=await workspaceRecord(request),session=await getSmartSession(request);
  if(!session)throw new EnterpriseError('Workspace expired.',401);
  const digest=(value:unknown)=>createHmac('sha256',row.key).update(JSON.stringify(value)).digest('hex');
  const clinicianKey=digest(['usage',row.scope.organizationId,row.data.connection_id,session.identity.fhirUser]);
  return async(event:UsageEvent['event_type'],deduplicationKey:string,modeId?:unknown,templateId?:unknown)=>{
    const hash=digest(['usage-event',row.scope.organizationId,row.data.connection_id,clinicianKey,event,deduplicationKey]);
    const id=`${hash.slice(0,8)}-${hash.slice(8,12)}-${hash.slice(12,16)}-${hash.slice(16,20)}-${hash.slice(20,32)}`;
    // Restrict analytics dimensions to our catalog. Never persist browser-selected text.
    const mode=typeof modeId==='string'&&modes.some(m=>m.id===modeId)?modeId:null;
    const template=templateId===CUSTOM_TEMPLATE_ID?CUSTOM_TEMPLATE_ID:templates.find(t=>t.id===templateId)?.id||'reusable-template';
    const result=await row.db.from('enterprise_usage_events').upsert({id,organization_id:row.scope.organizationId,connection_id:row.data.connection_id,clinician_key:clinicianKey,event_type:event,mode_id:mode,template_key:template},{onConflict:'id',ignoreDuplicates:true});
    if(result.error)throw new EnterpriseError('Usage recording unavailable.',503);
  };
}
