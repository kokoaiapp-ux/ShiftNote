import { requireProAccess } from "@/lib/server/subscription-access";
import { transcribeDocumentation } from "@/lib/server/documentation/transcribeDocumentation";
export const runtime = "edge";
export const maxDuration = 60;
export async function POST(request: Request) {
  try { await requireProAccess(request); } catch (error) { const code = error instanceof Error ? error.message : ""; return Response.json({ error: code === "PRO_REQUIRED" ? "ShiftNote Pro is required." : code === "SUBSCRIPTION_ACCESS_UNAVAILABLE" ? "Subscription access is temporarily unavailable." : "Sign in to use voice input." }, { status: code === "PRO_REQUIRED" ? 403 : code === "SUBSCRIPTION_ACCESS_UNAVAILABLE" ? 503 : 401 }); }
  return transcribeDocumentation(request);
}
