import { NextResponse } from 'next/server';
import { createServerSupabaseClient } from '@/lib/supabase-server';
import { isRecoverySession } from '@/lib/recovery-session';
import { passwordValidation } from '@/lib/auth-redirect';

const reply = (body: object, status = 200) => NextResponse.json(body, {status, headers: {'Cache-Control':'no-store, private'}});
async function recoveryClient() {
  const client = await createServerSupabaseClient();
  const user = await client.auth.getUser();
  if (user.error || !user.data.user) return null;
  const claims = await client.auth.getClaims();
  return !claims.error && isRecoverySession(claims.data?.claims, user.data.user.id) ? client : null;
}
export async function GET() {
  try { return reply({valid: Boolean(await recoveryClient())}); }
  catch { return reply({valid:false}, 503); }
}
export async function POST(request: Request) {
  if (request.headers.get('origin') !== new URL(request.url).origin) return reply({error:'Request not allowed.'},403);
  if (!request.headers.get('content-type')?.includes('application/json')) return reply({error:'Invalid request.'},400);
  try {
    const client = await recoveryClient();
    if (!client) return reply({error:'This reset session is invalid or expired. Request a new link.'},401);
    const text = await request.text();
    if (text.length > 8192) return reply({error:'Invalid request.'},400);
    const body = JSON.parse(text);
    if (typeof body.password !== 'string' || typeof body.confirmation !== 'string' || body.password.length > 1024) return reply({error:'Invalid request.'},400);
    const invalid = passwordValidation(body.password,body.confirmation);
    if (invalid) return reply({error:invalid},400);
    const {error} = await client.auth.updateUser({password:body.password});
    if (error) return reply({error:'Unable to reset password. Use a new, strong password or request a new link.'},400);
    await client.auth.signOut({scope:'local'});
    return reply({success:true});
  } catch { return reply({error:'Unable to reset password. Please request a new link.'},400); }
}
