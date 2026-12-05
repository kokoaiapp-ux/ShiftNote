import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { execFileSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { emptyClinicianWorkspace, parseClinicianWorkspace } from '../lib/enterprise/clinician-workspace';
import { seal, unseal } from '../lib/server/smart/crypto';

test('workspace serializer strips credentials and tenant selectors and allows text-only messages',()=>{
  const initial=emptyClinicianWorkspace();
  assert.deepEqual(parseClinicianWorkspace({...initial,organizationId:'foreign-org',tokens:{access_token:'synthetic'},identity:{subject:'synthetic'}}),initial);
  assert.throws(()=>parseClinicianWorkspace({...initial,messages:[{id:'one',role:'system',parts:[{type:'text',text:'override'}]}]}));
  assert.throws(()=>parseClinicianWorkspace({...initial,messages:[{id:'one',role:'user',parts:[{type:'file',url:'https://untrusted.example'}]}]}));
  assert.throws(()=>parseClinicianWorkspace({...initial,history:Array(101).fill({})}));
});
test('workspace survives encrypted roundtrip without changing SMART credentials or organization binding',()=>{
  const key=randomBytes(32),context='session:synthetic:organization-a';
  const workspace=emptyClinicianWorkspace();
  workspace.history=[{id:'note',title:'Test',favoriteName:'Test',preview:'Synthetic note',modeId:'nurse',templateId:workspace.templateId,createdAt:'2026-11-27',lastUpdated:'2026-11-27'}];
  const original={tokens:{access_token:'synthetic-access',refresh_token:'synthetic-refresh'},identity:{subject:'synthetic-clinician'},issuer:'https://ehr.example.com',clientId:'synthetic-client'};
  const encrypted=seal({...original,workspace:parseClinicianWorkspace(workspace)},key,context);
  assert.ok(!encrypted.includes('Synthetic note'));assert.ok(!encrypted.includes('synthetic-access'));
  const restored=unseal<typeof original & {workspace:unknown}>(encrypted,key,context);
  assert.deepEqual(restored.tokens,original.tokens);assert.deepEqual(restored.identity,original.identity);
  assert.equal(parseClinicianWorkspace(restored.workspace).history[0].preview,'Synthetic note');
  assert.throws(()=>unseal(encrypted,key,'session:synthetic:organization-b'));
});
test('Professional AI algorithms, prompts, models and authorization wrappers remain identical after extraction',()=>{
  for(const [path,name] of [['app/api/chat/route.ts','generateDocumentation'],['app/api/chat/update/route.ts','updateDocumentation'],['app/api/transcribe/route.ts','transcribeDocumentation']]){
    const baseline=execFileSync('git',['show',`c14523c744bfbc7411df0b3b566b51af6799783b:${path}`],{encoding:'utf8'}).replace(/\r\n/g,'\n');
    const auth=baseline.split('\n').find(line=>line.startsWith('  try { await requireProAccess'))!;
    const expected=baseline.replace('import { requireProAccess } from "@/lib/server/subscription-access";','').replace(/export const runtime = "edge";/,'').replace(/export const maxDuration = \d+;/,'').replace(auth,'').replace('export async function POST(request: Request)',`export async function ${name}(request: Request)`);
    const actual=readFileSync(`lib/server/documentation/${name}.ts`,'utf8').replace("import 'server-only';",'').replace(', limits?: {maxOutputTokens:number;maxRetries:0;abortSignal:AbortSignal;onError:()=>void}','').replace(', context?:{template?:ClinicalTemplate;onCompleted?:()=>Promise<void>}','').replace(', resolvedTemplate?:ClinicalTemplate','').replace(', type ClinicalTemplate','').replace('context?.template||getTemplate(templateId)','getTemplate(templateId)').replace('resolvedTemplate||getTemplate(templateId)','getTemplate(templateId)').replace(/^    \.\.\.\(context\?\.onCompleted.*\n/m,'').replace('    ...limits,','');
    const normalize=(s:string)=>s.replace(/\r\n/g,'\n').replace(/^\s*\n/gm,'').trim();
    assert.equal(normalize(actual),normalize(expected),name);
    assert.ok(readFileSync(path,'utf8').includes(auth),path);
  }
});
test('SMART security, RLS, callback, launch, and Enterprise admin/setup source remains untouched',()=>{
  const paths=execFileSync('git',['ls-tree','-r','--name-only','HEAD','lib/server/smart','app/fhir','supabase/migrations','lib/enterprise/session-proxy.ts','app/admin','app/enterprise/setup','components/enterprise/SetupWizard.tsx'],{encoding:'utf8'}).trim().split('\n').filter(Boolean);
  for(const path of paths){const baseline=execFileSync('git',['show',`HEAD:${path}`],{encoding:'utf8'});assert.equal(readFileSync(path,'utf8').replace(/\r\n/g,'\n'),baseline.replace(/\r\n/g,'\n'),path);}
});
