/** Call only with Supabase-verified claims, never a decoded/unverified browser JWT. */
export function isRecoverySession(claims: Record<string, unknown> | null | undefined, userId: string, now = Date.now()) {
  const seconds = Math.floor(now / 1000);
  return Boolean(claims && claims.sub === userId && typeof claims.exp === 'number' && claims.exp > seconds &&
    Array.isArray(claims.amr) && claims.amr.some((entry: {method?: string; timestamp?: number}) =>
      entry?.method === 'recovery' && typeof entry.timestamp === 'number' && entry.timestamp <= seconds && seconds - entry.timestamp < 3600));
}
