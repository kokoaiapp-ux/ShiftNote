import 'server-only';
import { createHmac } from 'node:crypto';
import { createClient } from '@supabase/supabase-js';
import { requireProAccess } from './subscription-access';
import { requireClinician, workspaceRecord } from './clinician-workspace';
import { demoTemplateScope } from './clinician-demo';
import { getSmartSession } from './smart/service';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { autoTemplate } from '@/lib/auto-generate/catalog';
import { genericDefinition } from '@/lib/auto-generate/generic';
import type { WorkflowDatabase, PersonalTemplateDefinition } from '@/types/workflows';

export type TemplateAudience='professional'|'enterprise'|'demo';
const uuid=(value:unknown)=>typeof value==='string'&&/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(value);
export async function templateService(request:Request,audience:TemplateAudience,bindingRequired=true){
  const db=createClient<WorkflowDatabase>(process.env.NEXT_PUBLIC_SUPABASE_URL!,process.env.SUPABASE_SERVICE_ROLE_KEY!,{auth:{persistSession:false,autoRefreshToken:false}});
  let owner:{user_id?:string;organization_id?:string;clinician_key?:string;connection_id?:string;demo_key?:string;expires_at?:string};
  if(audience==='professional'){try{const {user}=await requireProAccess(request);owner={user_id:user.id};}catch(error){const code=error instanceof Error?error.message:'';throw new EnterpriseError(code==='PRO_REQUIRED'?'ShiftNote Pro is required.':code==='AUTH_REQUIRED'?'Sign in to manage templates.':'Subscription authorization unavailable.',code==='PRO_REQUIRED'?403:code==='AUTH_REQUIRED'?401:503);}}
  else if(audience==='demo'){const session=demoTemplateScope(request);owner={demo_key:session.demoKey,expires_at:session.expiresAt};
  }
  else{
    await requireClinician(request,bindingRequired);const session=await getSmartSession(request),row=await workspaceRecord(request);
    if(!session)throw new EnterpriseError('Workspace session expired.',401);
    const clinician_key=createHmac('sha256',row.key).update(JSON.stringify(['generic-template',row.scope.organizationId,row.data.connection_id,session.identity.fhirUser])).digest('hex');
    owner={organization_id:row.scope.organizationId,connection_id:row.data.connection_id,clinician_key};
  }
  function scoped(){let q=db.from('personal_template_definitions').select('*');if(owner.demo_key)q=q.eq('demo_key',owner.demo_key).gt('expires_at',new Date().toISOString());else q=q.eq('organization_id',owner.organization_id!).eq('clinician_key',owner.clinician_key!).eq('connection_id',owner.connection_id!);return q;}
  function metadata(row:PersonalTemplateDefinition){const purpose=autoTemplate(row.purpose_id);if(!purpose)throw new EnterpriseError('Template purpose unavailable.',409);return {id:row.template_id,name:`Reusable ${purpose.name}`,modeId:purpose.modeId,description:`Generic ${purpose.name.toLowerCase()} structure; no patient information.`,content:JSON.stringify({version:1,purposeId:purpose.id}),createdAt:row.created_at};}
  return {
    async list(){if(owner.user_id){const result=await db.from('custom_templates').select('*').eq('user_id',owner.user_id).order('created_at',{ascending:false});if(result.error)throw new EnterpriseError('Templates unavailable.',503);return result.data.map(t=>({id:t.id,name:t.template_name,modeId:t.mode,description:t.description||'Personal template',content:t.template_content,createdAt:t.created_at}));}const result=await scoped().order('created_at',{ascending:false}).limit(100);if(result.error)throw new EnterpriseError('Templates unavailable.',503);return result.data.map(metadata);},
    async create(body:Record<string,unknown>){
      if(!uuid(body.id)||body.reviewed!==true)throw new EnterpriseError('Review the generic definition before saving.',400);
      let definition;try{definition=genericDefinition(body.definition);}catch{throw new EnterpriseError('Invalid generic template definition.',400);}
      const id=body.id as string,purpose=autoTemplate(definition.purposeId)!;
      // Raw source notes, names, measurements and arbitrary browser text are never persisted.
      if(owner.user_id){
        const existing=await db.from('custom_templates').select('*').eq('id',id).eq('user_id',owner.user_id).maybeSingle();
        if(existing.error)throw new EnterpriseError('Unable to read template.',503);
        if(existing.data)return {id:existing.data.id,name:existing.data.template_name,modeId:existing.data.mode,description:existing.data.description||'Personal template',content:existing.data.template_content,createdAt:existing.data.created_at};
        if(!existing.data){const saved=await db.from('custom_templates').insert({id,user_id:owner.user_id,mode:purpose.modeId,template_name:`Reusable ${purpose.name}`,template_content:JSON.stringify(definition),description:'Generic reusable clinical structure.'});if(saved.error)throw new EnterpriseError('Unable to save template.',503);}
        return {id,name:`Reusable ${purpose.name}`,modeId:purpose.modeId,description:`Generic ${purpose.name} structure`,content:JSON.stringify(definition),createdAt:new Date().toISOString()};
      }
      const existing=await scoped().eq('template_id',id).maybeSingle();if(existing.error)throw new EnterpriseError('Unable to read template.',503);
      if(existing.data){if(existing.data.purpose_id!==purpose.id)throw new EnterpriseError('This template already has a reviewed purpose.',409);return metadata(existing.data);}
      const result=await db.from('personal_template_definitions').insert({organization_id:owner.organization_id,connection_id:owner.connection_id,clinician_key:owner.clinician_key,demo_key:owner.demo_key,expires_at:owner.expires_at,template_id:id,purpose_id:purpose.id}).select('*').single();
      if(result.error){const retry=await scoped().eq('template_id',id).maybeSingle();if(retry.data?.purpose_id===purpose.id)return metadata(retry.data);throw new EnterpriseError('Unable to save generic template.',503);}
      return metadata(result.data);
    },
    async initialize(_id:unknown){
      void _id;
      throw new EnterpriseError('Auto Generate is available only for predefined templates. Use Template to continue in AI Copilot.',410);
    },
  };
}
