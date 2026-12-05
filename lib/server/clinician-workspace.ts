import 'server-only';
import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { getSmartSession } from './smart/service';
import { getCookie, sessionCookie } from './smart/core';
import { encryptionKey, hash, unseal } from './smart/crypto';
import { emptyClinicianWorkspace } from '@/lib/enterprise/clinician-workspace';
import { EnterpriseError } from '@/lib/enterprise/validation';
import type { WorkflowDatabase } from '@/types/workflows';
import { clearExpiredClinicalContent } from './clinical-retention';
import { templateService } from './reusable-templates';
import { clinicianUsage } from './clinician-usage';

export async function requireClinician(request:Request,requireBinding=false) {
  const session=await getSmartSession(request);
  if(!session)throw new EnterpriseError('Your workspace session has ended. Reopen ShiftNote from your EHR.',401);
  // This opaque, keyed binding is not a patient identifier or an authorization credential.
  const contextBinding=createHmac('sha256',encryptionKey(process.env.SMART_SESSION_ENCRYPTION_KEY)).update(JSON.stringify([
    getCookie(request,sessionCookie),session.organizationId,session.issuer,session.identity.fhirUser,session.tokens.patient,session.tokens.encounter,
  ])).digest('hex');
  if(requireBinding&&request.headers.get('X-Workspace-Context')!==contextBinding)throw new EnterpriseError('The verified chart context changed. Reopen ShiftNote from your EHR.',409);
  return {organizationId:session.organizationId,expiresAt:session.expiresAt,contextBinding};
}
export async function workspaceRecord(request:Request) {
  const scope=await requireClinician(request);
  const handle=getCookie(request,sessionCookie);if(!handle)throw new EnterpriseError('Workspace session required.',401);
  const sessionHash=hash(handle),db=createClient<WorkflowDatabase>(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await db.from('smart_sessions').select('*').eq('session_hash',sessionHash).eq('organization_id',scope.organizationId).is('revoked_at',null).gt('expires_at',new Date().toISOString()).single();
  if(error||!data)throw new EnterpriseError('Workspace unavailable.',503);
  const key=encryptionKey(process.env.SMART_SESSION_ENCRYPTION_KEY),context=`session:${sessionHash}:${scope.organizationId}`;
  const payload=unseal<Record<string,unknown>>(data.encrypted_payload,key,context);
  return {db,data,key,context,payload,scope};
}
export async function loadClinicianWorkspace(request:Request) {
  const {scope,db,key}=await workspaceRecord(request);
  // Authorized, tenant-bound opportunistic cleanup of expired legacy content only.
  // Active-session records and every Professional table are excluded by construction.
  try{await clearExpiredClinicalContent(db,key,{organizationId:scope.organizationId,apply:true});}catch{/* Retry on the next authorized workspace load. */}
  const policies=await db.from('enterprise_documentation_policies').select('required_fields').eq('organization_id',scope.organizationId).maybeSingle();
  if(policies.error)throw new EnterpriseError('Documentation policy unavailable.',503);
  // Never restore legacy clinical content or expose submission journals. Only expired
  // Enterprise workspace bodies are scrubbed; no Professional record is changed.
  const customTemplates=await(await templateService(request,'enterprise',false)).list();
  try{await(await clinicianUsage(request))('session_active',new Date().toISOString().slice(0,10));}catch{/* Analytics must not deny an otherwise authorized workspace. */}
  return {workspace:{...emptyClinicianWorkspace(),customTemplates},expiresAt:scope.expiresAt,contextBinding:scope.contextBinding,requiredFields:policies.data?.required_fields||[]};
}
