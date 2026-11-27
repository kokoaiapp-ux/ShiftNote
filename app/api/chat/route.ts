import { requireProAccess } from "@/lib/server/subscription-access";
import { generateDocumentation } from "@/lib/server/documentation/generateDocumentation";
export const runtime = "edge";
export const maxDuration = 30;
export async function POST(request: Request) {
  try { await requireProAccess(request); } catch (error) { const code = error instanceof Error ? error.message : ""; return Response.json({ error: code === "PRO_REQUIRED" ? "ShiftNote Pro is required." : code === "SUBSCRIPTION_ACCESS_UNAVAILABLE" ? "Subscription access is temporarily unavailable." : "Sign in to use AI Copilot." }, { status: code === "PRO_REQUIRED" ? 403 : code === "SUBSCRIPTION_ACCESS_UNAVAILABLE" ? 503 : 401 }); }
  return generateDocumentation(request);
}
