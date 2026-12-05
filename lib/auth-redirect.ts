/** Only same-origin absolute paths may be authentication destinations. */
export function safeAuthNext(value: string | null | undefined, fallback = "/dashboard") {
  if (!value || !value.startsWith("/") || value.startsWith("//") || /[\\\u0000-\u0020]/.test(value)) return fallback;
  try { const base = "https://redirect.invalid"; const url = new URL(value, base); url.searchParams.delete('_rsc'); return url.origin === base ? `${url.pathname}${url.search}${url.hash}` : fallback; }
  catch { return fallback; }
}
export function passwordValidation(password: string, confirmation: string) {
  if (password.length < 8) return "Use a password with at least 8 characters.";
  if (password !== confirmation) return "Passwords do not match.";
  return null;
}
