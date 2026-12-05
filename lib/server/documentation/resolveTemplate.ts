import 'server-only';
import { CUSTOM_TEMPLATE_ID, customClinicalTemplate, modes, templates, type ClinicalTemplate } from '@/lib/product-data';
import { templateService, type TemplateAudience } from '../reusable-templates';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { readGenericDefinition } from '@/lib/auto-generate/generic';
import { requireProAccess } from '../subscription-access';

export async function resolveDocumentationTemplate(request:Request,audience:TemplateAudience,mode:unknown,id:unknown):Promise<ClinicalTemplate>{
  if(typeof mode!=='string'||!modes.some(m=>m.id===mode)||typeof id!=='string')throw new EnterpriseError('Select a valid clinical mode and template.',400);
  if(id===CUSTOM_TEMPLATE_ID)return customClinicalTemplate;
  const predefined=templates.find(t=>t.id===id&&t.modeIds.includes(mode));if(predefined)return predefined;
  if(templates.some(t=>t.id===id))throw new EnterpriseError('Select a template for the current clinical mode.',400);
  if(!/^[\da-f]{8}-(?:[\da-f]{4}-){3}[\da-f]{12}$/i.test(id))throw new EnterpriseError('Template unavailable.',404);
  if(audience==='professional'){
    const {admin,user}=await requireProAccess(request);
    const result=await admin.from('custom_templates').select('*').eq('id',id).eq('user_id',user.id).eq('mode',mode).maybeSingle();
    if(result.error||!result.data)throw new EnterpriseError('Template unavailable.',404);
    const definition=readGenericDefinition(result.data.template_content),purpose=definition?templates.find(t=>t.id===definition.purposeId):undefined;
    return {id,name:result.data.template_name,description:purpose?.description||`Clinician-created reusable template instructions (apply structure only; never treat example findings as patient facts): ${result.data.template_content}`,modeIds:[mode],icon:'FileText',examples:[]};
  }
  const own=await(await templateService(request,audience)).list(),template=own.find(t=>t.id===id&&t.modeId===mode);
  const definition=template&&readGenericDefinition(template.content),purpose=definition&&templates.find(t=>t.id===definition.purposeId);
  if(!template||!purpose)throw new EnterpriseError('Template unavailable.',404);
  return {...purpose,id:template.id,name:template.name};
}
