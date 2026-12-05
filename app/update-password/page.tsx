"use client";
import Link from "next/link";
import { FormEvent, useEffect, useState } from "react";
import { useRouter } from "next/navigation";
import { friendlyAuthError, useAuth } from "@/components/auth/AuthProvider";
import { StatusMessage } from "@/components/ui/status-message";
import { Brand } from "@/components/public/PublicChrome";
import { passwordValidation } from "@/lib/auth-redirect";

export default function UpdatePasswordPage() {
  const auth = useAuth(); const router = useRouter();
  const [password, setPassword] = useState(""); const [confirmation, setConfirmation] = useState("");
  const [visible, setVisible] = useState(false); const [busy, setBusy] = useState(false);
  const [valid, setValid] = useState<boolean | null>(null); const [error, setError] = useState("");
  useEffect(() => { let active = true; async function check() { try { const response = await fetch('/api/auth/reset-password',{cache:'no-store'}); const data = await response.json() as {valid?:boolean}; if (active) setValid(response.ok && data.valid === true); } catch { if (active) setValid(false); } } void check(); return () => { active = false; }; }, []);
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy || !valid) return;
    const invalid = passwordValidation(password, confirmation); if (invalid) { setError(invalid); return; }
    setBusy(true); setError("");
    try { const response = await fetch('/api/auth/reset-password',{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({password,confirmation})}); const result = await response.json() as {error?:string}; if (!response.ok) throw new Error(result.error); await auth.signOut(); router.replace("/login"); }
    catch (e) { setError(friendlyAuthError(e)); } finally { setBusy(false); }
  }
  return <main className="grid min-h-screen place-items-center bg-[var(--background)] p-5"><form className="w-full max-w-md rounded-[28px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl sm:p-8" onSubmit={submit}>
    <div className="mb-6"><Brand /></div>
    <h1 className="text-2xl font-semibold">Reset your password</h1>
    {valid === null ? <p className="mt-5">Checking reset link…</p> : !valid ? <><StatusMessage className="mt-5" variant="error">This reset session is invalid or expired. Please request a new link.</StatusMessage><Link className="mt-5 inline-block text-[var(--primary)]" href="/forgot-password">Request a new reset link</Link></> : <>
      <p className="mt-2 text-sm text-[var(--muted-foreground)]">Enter and confirm a secure password for your ShiftNote account.</p>
      {error && <StatusMessage className="mt-5" variant="error">{error}</StatusMessage>}
      {[{label:"New password",value:password,set:setPassword},{label:"Confirm new password",value:confirmation,set:setConfirmation}].map(field => <label key={field.label} className="mt-6 block text-sm font-medium">{field.label}<input autoComplete="new-password" className="mt-1.5 h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-4 outline-none focus:border-[var(--primary)]" minLength={8} onChange={e=>field.set(e.target.value)} required type={visible ? "text" : "password"} value={field.value}/></label>)}
      <button type="button" aria-pressed={visible} onClick={()=>setVisible(!visible)} className="mt-3 text-sm text-[var(--primary)]">{visible ? "Hide passwords" : "Show passwords"}</button>
      <button className="mt-5 h-12 w-full rounded-xl bg-[var(--primary)] font-semibold text-white disabled:opacity-60" disabled={busy}>{busy ? "Updating…" : "Reset password"}</button>
    </>}
    <Link className="mt-5 inline-block text-sm text-[var(--primary)]" href="/login">Back to login</Link>
  </form></main>;
}
