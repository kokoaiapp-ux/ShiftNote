import 'server-only';
import { createClient } from '@supabase/supabase-js';
import { getSmartSession } from './smart/service';
import { getCookie, sessionCookie } from './smart/core';
import { encryptionKey, hash, seal, unseal } from './smart/crypto';
import { emptyClinicianWorkspace, parseClinicianWorkspace } from '@/lib/enterprise/clinician-workspace';
import { EnterpriseError } from '@/lib/enterprise/validation';
import type { SmartDatabase } from '@/types/smart';
import { reconcileEnterpriseReceipt } from '@/lib/enterprise/documentation';
import type { SubmissionJournal } from './ehr/submission';

export async function requireClinician(request:Request) {
  const session=await getSmartSession(request);
  if(!session)throw new EnterpriseError('Your workspace session has ended. Reopen ShiftNote from your EHR.',401);
  // Never return provider credentials, patient context, or clinician claims to the client.
  return {organizationId:session.organizationId,expiresAt:session.expiresAt};
}
export async function workspaceRecord(request:Request) {
  const scope=await requireClinician(request);
  const handle=getCookie(request,sessionCookie);if(!handle)throw new EnterpriseError('Workspace session required.',401);
  const sessionHash=hash(handle),db=createClient<SmartDatabase>(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
  const {data,error}=await db.from('smart_sessions').select('*').eq('session_hash',sessionHash).eq('organization_id',scope.organizationId).is('revoked_at',null).gt('expires_at',new Date().toISOString()).single();
  if(error||!data)throw new EnterpriseError('Workspace unavailable.',503);
  const key=encryptionKey(process.env.SMART_SESSION_ENCRYPTION_KEY),context=`session:${sessionHash}:${scope.organizationId}`;
  const payload=unseal<Record<string,unknown>>(data.encrypted_payload,key,context);
  return {db,data,key,context,payload,scope};
}
export async function loadClinicianWorkspace(request:Request) {
  const {payload,scope,data}=await workspaceRecord(request);
  const workspace=payload.workspace===undefined?emptyClinicianWorkspace():parseClinicianWorkspace(payload.workspace);
  const journal=(payload.ehrSubmissions||{}) as SubmissionJournal;
  workspace.history=workspace.history.map(note=>({...note,ehrReceipt:Object.hasOwn(journal,note.id)?journal[note.id].receipt:undefined}));
  return {workspace,expiresAt:scope.expiresAt,revision:data.updated_at};
}
export async function saveClinicianWorkspace(request:Request,workspace:unknown,revision:unknown) {
  const clean=parseClinicianWorkspace(workspace);
  const {db,data,key,context,payload,scope}=await workspaceRecord(request);
  if(typeof revision!=='string'||revision!==data.updated_at)throw new EnterpriseError('Workspace changed in another window. Reload before saving.',409);
  const previous=payload.workspace===undefined?emptyClinicianWorkspace():parseClinicianWorkspace(payload.workspace);
  clean.history=clean.history.map(note=>reconcileEnterpriseReceipt(note,previous.history.find(old=>old.id===note.id)));
  const encrypted=seal({...payload,workspace:clean},key,context);
  const updated=await db.from('smart_sessions').update({encrypted_payload:encrypted}).eq('id',data.id).eq('organization_id',scope.organizationId).eq('updated_at',revision).is('revoked_at',null).gt('expires_at',new Date().toISOString()).select('updated_at').maybeSingle();
  if(updated.error)throw new EnterpriseError('Unable to save workspace.',503);
  if(!updated.data)throw new EnterpriseError('Workspace changed or expired. Reload before saving.',409);
  return {revision:updated.data.updated_at,documentRevisions:clean.history.map(note=>({id:note.id,revision:note.contentRevision||1}))};
}
