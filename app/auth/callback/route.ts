import { NextResponse } from "next/server";
import { createServerSupabaseClient } from "@/lib/supabase-server";
import { safeAuthNext } from "@/lib/auth-redirect";

function safeNext(value: string | null) {
  return safeAuthNext(value);
}

export async function GET(request: Request) {
  const url = new URL(request.url);
  const code = url.searchParams.get("code");
  const requestedNext = safeNext(url.searchParams.get("next"));
  const next = requestedNext === '/update-password' ? '/reset-password' : requestedNext;
  if (code) {
    const supabase = await createServerSupabaseClient();
    const { error } = await supabase.auth.exchangeCodeForSession(code);
    if (!error) return NextResponse.redirect(new URL(next, url.origin));
  }
  const login = new URL(next === "/reset-password" ? "/forgot-password" : "/login", url.origin);
  login.searchParams.set("error", next === "/reset-password" ? "recovery_expired" : "Authentication could not be completed. Please try again.");
  return NextResponse.redirect(login);
}
