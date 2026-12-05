import 'server-only';
import { createHmac, randomBytes, timingSafeEqual } from 'node:crypto';
import { isIP } from 'node:net';
import { enterpriseService, checkOrigin } from './enterprise-auth';
import { EnterpriseError } from '@/lib/enterprise/validation';
import { modes, templates, CUSTOM_TEMPLATE_ID } from '@/lib/product-data';

// Separate from Auth/SMART. Only keyed, opaque quota identifiers are persisted.
const cookieName='__Host-shiftnote-clinician-demo';
const lifetime=3600;
function digest(value:string) {
  const key=process.env.SUPABASE_SERVICE_ROLE_KEY;
  if(!key)throw new EnterpriseError('Demo temporarily unavailable.',503);
  return createHmac('sha256',key).update('clinician-demo-v1:'+value).digest('base64url');
}
function visitor(request:Request) {
  // Vercel overwrites this header at ingress; never trust client-selected x-real-ip.
  // https://vercel.com/docs/headers/request-headers#x-vercel-forwarded-for
  const ip=process.env.VERCEL==='1'?request.headers.get('x-vercel-forwarded-for')?.split(',')[0]?.trim():'local';
  if(!ip||(ip!=='local'&&!isIP(ip)))throw new EnterpriseError('Demo temporarily unavailable.',503);
  return digest('ip:'+ip);
}
export function demoOrigin(request:Request) {
  checkOrigin(request);
  const site=request.headers.get('sec-fetch-site');
  if(site&&site!=='same-origin')throw new EnterpriseError('Invalid demo request.',403);
}
type Session={id:string;ip:string;expires:number};
export function demoTemplateScope(request:Request){
  demoOrigin(request);const session=readSession(request);
  if(!session)throw new EnterpriseError('Demo session ended. Reload the demo to continue.',401);
  return {demoKey:digest('templates:'+session.id),expiresAt:new Date(session.expires).toISOString()};
}
function readSession(request:Request):Session|null {
  const values=(request.headers.get('cookie')||'').split(';').map(v=>v.trim()).filter(v=>v.startsWith(cookieName+'='));
  if(values.length!==1)return null;
  const token=values[0].slice(cookieName.length+1);if(token.length>1024)return null;
  const [payload,signature,...extra]=token.split('.');if(!payload||!signature||extra.length)return null;
  const expected=Buffer.from(digest(payload)),received=Buffer.from(signature);
  if(expected.length!==received.length||!timingSafeEqual(expected,received))return null;
  try {const s=JSON.parse(Buffer.from(payload,'base64url').toString('utf8')) as Session;
    return /^[A-Za-z0-9_-]{43}$/.test(s.id)&&s.ip===visitor(request)&&Number.isSafeInteger(s.expires)&&s.expires>Date.now()&&s.expires<=Date.now()+lifetime*1000?s:null;
  }catch{return null;}
}
async function quota(bucket:string,max:number,seconds:number) {
  const {data,error}=await enterpriseService().rpc('enterprise_rate_limit',{p_bucket:digest('quota:'+bucket),p_limit:max,p_seconds:seconds});
  if(error)throw new EnterpriseError('Demo temporarily unavailable. Please try later.',503);
  if(data!==true)throw new EnterpriseError('Demo limit reached. Please try again later.',429);
}
export async function startDemo(request:Request) {
  demoOrigin(request);
  const existing=readSession(request);if(existing){const {templateService}=await import('./reusable-templates');return demoJson({expiresAt:new Date(existing.expires).toISOString(),customTemplates:await(await templateService(request,'demo')).list()});}
  const ip=visitor(request);
  // Fresh session-start allowance for this policy rollout only. AI request,
  // burst, daily and global counters keep their existing keys and usage.
  await quota('sessions:v2:'+ip,6,86400);
  await quota('sessions:global',300,86400);
  const session={id:randomBytes(32).toString('base64url'),ip,expires:Date.now()+lifetime*1000};
  const payload=Buffer.from(JSON.stringify(session)).toString('base64url');
  const response=demoJson({expiresAt:new Date(session.expires).toISOString()});
  response.headers.set('Set-Cookie',`${cookieName}=${payload}.${digest(payload)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${lifetime}`);
  return response;
}
export async function authorizeDemo(request:Request,operation:string) {
  demoOrigin(request);
  const session=readSession(request);
  if(!session)throw new EnterpriseError('Demo session ended. Reload the demo to continue.',401);
  // Atomic shared database quotas survive cold starts and parallel function instances.
  await quota('burst:'+session.ip,6,60);
  await quota('session:'+session.id,30,lifetime);
  await quota('daily:'+session.ip,60,86400);
  if(operation==='transcribe')await quota('audio:'+session.id,8,lifetime);
  await quota('requests:global',300,86400);
}
export async function demoBytes(request:Request,max:number) {
  const reader=request.body?.getReader();if(!reader)throw new EnterpriseError('Request required.',400);
  const chunks:Uint8Array[]=[];let size=0;
  while(true){const {done,value}=await reader.read();if(done)break;size+=value.length;if(size>max){await reader.cancel();throw new EnterpriseError('Demo input is too large.',413);}chunks.push(value);}
  return Buffer.concat(chunks);
}
export function demoSelection(body:Record<string,unknown>) {
  if(!modes.some(m=>m.id===body.modeId)||!(body.templateId===CUSTOM_TEMPLATE_ID||templates.some(t=>t.id===body.templateId&&t.modeIds.includes(String(body.modeId)))))throw new EnterpriseError('Select a valid mode and template.',400);
}
export function demoResponse(response:Response) {
  response.headers.set('Cache-Control','private, no-store');response.headers.set('Referrer-Policy','no-referrer');response.headers.set('X-Robots-Tag','noindex, nofollow');return response;
}
export function demoJson(value:unknown,status=200){return demoResponse(Response.json(value,{status}));}
export function demoFailure(error:unknown) {
  const status=error instanceof EnterpriseError?error.status:503;
  const response=demoJson({error:error instanceof EnterpriseError?error.message:'Demo AI is temporarily unavailable. Please try again.'},status);
  if(status===429)response.headers.set('Retry-After','60');return response;
}
