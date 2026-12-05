"use client";
import Link from "next/link";
import { FormEvent, useState } from "react";
import { useSearchParams } from "next/navigation";
import { useAuth } from "@/components/auth/AuthProvider";
import { StatusMessage } from "@/components/ui/status-message";
import { Brand } from "@/components/public/PublicChrome";

export default function ForgotPasswordPage() {
  const auth = useAuth(); const params = useSearchParams();
  const [email, setEmail] = useState(""); const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false); const [error, setError] = useState("");
  async function submit(event: FormEvent) {
    event.preventDefault(); if (busy) return; setBusy(true); setError("");
    try { await auth.resetPassword(email.trim()); setSent(true); }
    catch { setError("Unable to send reset instructions. Please wait a moment and try again."); }
    finally { setBusy(false); }
  }
  return <main className="grid min-h-screen place-items-center bg-[var(--background)] p-5"><form onSubmit={submit} className="w-full max-w-md rounded-[28px] border border-[var(--border)] bg-[var(--card)] p-6 shadow-xl sm:p-8">
    <div className="mb-6"><Brand /></div>
    <h1 className="text-2xl font-semibold">Forgot your password?</h1>
    <p className="mt-2 text-sm text-[var(--muted-foreground)]">Enter your email address to request secure reset instructions. Open the email in this browser.</p>
    {params.get("error") && !sent && <StatusMessage className="mt-5" variant="error">This reset link is invalid or expired. Request a new link below.</StatusMessage>}
    {error && <StatusMessage className="mt-5" variant="error">{error}</StatusMessage>}
    {sent ? <StatusMessage className="mt-5" variant="success">If an account exists for that email, password reset instructions have been sent. Check your inbox and spam folder.</StatusMessage> : <><label className="mt-6 block text-sm font-medium">Email<input type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} className="mt-1.5 h-12 w-full rounded-xl border border-[var(--border)] bg-[var(--card)] px-4" /></label><button disabled={busy || !auth.configured} className="mt-5 h-12 w-full rounded-xl bg-[var(--primary)] font-semibold text-white disabled:opacity-60">{busy ? "Sending…" : "Send reset email"}</button></>}
    <Link href="/login" className="mt-5 inline-block text-sm text-[var(--primary)]">Back to login</Link>
  </form></main>;
}
