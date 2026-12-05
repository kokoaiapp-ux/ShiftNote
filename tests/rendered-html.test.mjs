import assert from "node:assert/strict";
import { readFile as readSource } from "node:fs/promises";
import test from "node:test";

// Follow the route's extracted implementation as well as its unchanged auth wrapper.
async function readFile(path, encoding) {
  const source = await readSource(path, encoding);
  const helpers = { '/app/api/chat/route.ts': 'generateDocumentation', '/app/api/chat/update/route.ts': 'updateDocumentation', '/app/api/transcribe/route.ts': 'transcribeDocumentation' };
  const match = Object.entries(helpers).find(([suffix]) => String(path).endsWith(suffix));
  return match ? source + '\n' + await readSource(new URL(`../lib/server/documentation/${match[1]}.ts`, import.meta.url), encoding) : source;
}

async function render(pathname = "/copilot") {
  const workerUrl = new URL("../dist/server/index.js", import.meta.url);
  workerUrl.searchParams.set("test", `${process.pid}-${Date.now()}-${pathname}`);
  const { default: worker } = await import(workerUrl.href);

  return worker.fetch(
    new Request(`http://localhost${pathname}`, {
      headers: { accept: "text/html" },
    }),
    {
      ASSETS: {
        fetch: async () => new Response("Not found", { status: 404 }),
      },
    },
    {
      waitUntil() {},
      passThroughOnException() {},
    },
  );
}

test("protects the clinical copilot and keeps the compact template switcher wired", async () => {
  const response = await render();
  assert.equal(response.status, 307);
  assert.match(response.headers.get("location") ?? "", /\/login\?returnTo=%2Fcopilot/);
  const chat = await readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8");
  assert.match(chat, /ShiftNote AI Clinical Copilot/);
  assert.match(chat, /Current template/i);
  assert.match(chat, /data-conversation-welcome/);
  assert.match(chat, /aria-label="Message ShiftNote"/);
  assert.match(chat, /aria-label="Send message"/);
  assert.match(chat, /aria-label="Select template"/);
  assert.doesNotMatch(chat, /Initial Documentation|Routine Follow-up|Change in Status/);
});
test("template switcher is mode-scoped and preserves the active conversation", async () => {
  const chat = await readFile(
    new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url),
    "utf8",
  );

  assert.match(chat, /getTemplatesForMode\(product\.mode\.id\)/);
  assert.match(chat, /product\.customTemplates\.filter\(template=>template\.modeId===product\.mode\.id\)/);
  assert.match(chat, /selectTemplate\(CUSTOM_TEMPLATE_ID\)/);
  assert.match(chat, /product\.setTemplate\(templateId\)/);
  assert.doesNotMatch(chat, /product\.clearChat/);
  assert.match(chat, /setTemplatePickerOpen\(false\)/);
  assert.doesNotMatch(chat, /selectTemplate[\s\S]*router\.(?:push|replace)/);
});

test("new conversations reset to Custom Template and the AI stays documentation-focused", async () => {
  const [provider, route, chat] = await Promise.all([
    readFile(new URL("../components/product/ProductProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/chat/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(provider, /useState\(CUSTOM_TEMPLATE_ID\)/);
  assert.match(provider, /setTemplateId\(CUSTOM_TEMPLATE_ID\)/);
  assert.match(provider, /clearChat: \(resetTemplate = true\)/);
  assert.match(route, /scope is strictly healthcare documentation/);
  assert.match(route, /When the user says add, remove, change, correct, revise, or update/);
  assert.match(route, /CUSTOM TEMPLATE BEHAVIOR/);
  assert.match(route, /STRUCTURED TEMPLATE BEHAVIOR/);
  assert.match(chat, /★ Custom Template/);
  assert.match(chat, /<textarea aria-label="Message ShiftNote"/);
  assert.match(chat, /max-h-32/);
  assert.match(chat, /event\.currentTarget\.form\?\.requestSubmit\(\)/);
});

test("professional modes and generic UI use clinical documentation terminology", async () => {
  const [data, route, updateRoute, chat, dashboard, favorites, history] = await Promise.all([
    readFile(new URL("../lib/product-data.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/chat/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/chat/update/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/favorites/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/history/page.tsx", import.meta.url), "utf8"),
  ]);
  for (const mode of ["nursing", "physician", "nurse practitioner", "pharmacy", "physical therapy", "respiratory therapy", "occupational therapy", "nutrition", "CNA", "social work", "home health"]) {
    assert.match(data, new RegExp(`your ${mode} documentation assistant`, "i"));
  }
  assert.match(route, /final documentation/);
  assert.match(route, /Do not use dash based lists/);
  assert.match(updateRoute, /complete updated documentation/);
  assert.match(chat, /Documentation actions/);
  assert.match(dashboard, /Start documentation/);
  assert.match(favorites, /redirect\("\/history"\)/);
  assert.match(history, /No saved documentation yet/);
});

test("send validity reacts to controlled text and attachments", async () => {
  const chat = await readFile(
    new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url),
    "utf8",
  );

  assert.match(chat, /const hasValidInput = input\.trim\(\)\.length > 0 \|\| attachments\.length > 0/);
  assert.match(chat, /const canSend = !isGenerating && hasValidInput/);
  assert.match(chat, /disabled=\{!canSend\}/);
  assert.match(chat, /if \(!canSend\) return/);
  assert.match(chat, /setInput\(\[speechBaseRef\.current, text\]\.filter\(Boolean\)\.join\(" "\)\)/);
  assert.match(chat, /console\.info\("Input state updated:", \{ characters: input\.length \}\)/);
  assert.match(chat, /console\.info\("Send button enabled:", true\)/);
  assert.match(chat, /console\.info\("Message successfully sent:", \{ characters: value\.length, attachments: attachments\.length \}\)/);
  assert.match(chat, /onChange=\{\(event\) => \{ setInput\(event\.target\.value\)/);
});

test("dashboard metrics use authenticated Supabase counts without dummy values", async () => {
  const [dashboard, route, provider, migration] = await Promise.all([
    readFile(new URL("../app/dashboard/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/dashboard/metrics/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/product/ProductProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608070001_dashboard_metrics_indexes.sql", import.meta.url), "utf8"),
  ]);
  assert.doesNotMatch(dashboard, /length \|\| 7|38 min|length \|\| 5|length \|\| 12/);
  assert.match(dashboard, /timeSavedMinutes/);
  assert.match(dashboard, /useState\(\(\) => greetingForHour\(new Date\(\)\.getHours\(\)\)\)/);
  assert.match(dashboard, /auth\.profile\?\.full_name \|\| auth\.user\?\.displayName/);
  assert.match(dashboard, /text-xs uppercase text-white\/70/);
  assert.doesNotMatch(dashboard, /Good morning, Maria/);
  assert.match(dashboard, /new Date\(now\.getFullYear\(\), now\.getMonth\(\), now\.getDate\(\)\)/);
  assert.match(route, /generatedToday \* 5/);
  assert.match(route, /count: "exact", head: true/);
  assert.match(route, /\.eq\("user_id", user\.id\)/);
  assert.match(route, /\.eq\("role", "assistant"\)/);
  assert.match(provider, /notifyDashboardMetricsChanged/);
  assert.match(migration, /where role = 'assistant'/);
});

test("secret credentials remain server-only and sensitive content is not logged", async () => {
  const [chat, recorder, auth, provider, guard] = await Promise.all([
    readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8"),
    readFile(new URL("../hooks/useAudioTranscription.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/ProductProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../scripts/verify-secret-boundaries.mjs", import.meta.url), "utf8"),
  ]);

  assert.doesNotMatch(chat, /console\.info\("Input state updated:", input\)/);
  assert.doesNotMatch(chat, /console\.info\("Message successfully sent:", value\)/);
  assert.doesNotMatch(recorder, /console\.info\("Transcript received:", transcript\)/);
  assert.doesNotMatch(recorder, /deviceId: device\.deviceId|track\?\.getSettings\(\)/);
  assert.doesNotMatch(provider, /console\.error\([^\n]*, error\)/);
  assert.match(auth, /return "Authentication could not be completed\. Please try again\."/);
  for (const secret of ["OPENAI_API_KEY", "STRIPE_SECRET_KEY", "STRIPE_WEBHOOK_SECRET", "SUPABASE_SERVICE_ROLE_KEY"]) {
    assert.match(guard, new RegExp(`"${secret}"`));
  }
  assert.match(guard, /NEXT_PUBLIC_\(\?:OPENAI\|STRIPE_SECRET/);
  assert.match(guard, /configuredSecretValues/);
  assert.match(guard, /--git-history/);
});
test("MediaRecorder audio is uploaded to OpenAI and inserts the returned transcript", async () => {
  const [recorder, route, chat] = await Promise.all([
    readFile(new URL("../hooks/useAudioTranscription.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/transcribe/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(recorder, /navigator\.mediaDevices\.getUserMedia/);
  assert.match(recorder, /new MediaRecorder/);
  assert.match(recorder, /new File\(\[segment\]/);
  assert.match(recorder, /MediaRecorder chunk received:/);
  assert.match(recorder, /MediaRecorder stopped and finalized:/);
  assert.match(recorder, /OpenAI transcription upload started:/);
  assert.match(recorder, /debugRecordingUrl/);
  assert.match(recorder, /formData\.append\("audio"/);
  assert.match(recorder, /fetch\("\/api\/transcribe"/);
  assert.match(recorder, /const accessToken = voiceRequest \? null : await auth\?\.accessToken\(\)/);
  assert.match(recorder, /Authorization: `Bearer \$\{accessToken\}`/);
  assert.match(recorder, /onTranscriptRef\.current\(transcript\)/);
  assert.match(recorder, /completedSegmentsRef\.current\.push\(segment\)/);
  assert.match(recorder, /Microphone access was denied/);
  assert.match(recorder, /requires HTTPS or localhost/);
  assert.doesNotMatch(recorder, /webkitSpeechRecognition|SpeechRecognition/);

  assert.match(route, /process\.env\.OPENAI_API_KEY/);
  assert.match(route, /process\.env\.OPENAI_TRANSCRIPTION_MODEL \?\? "gpt-transcribe"/);
  assert.match(route, /api\.openai\.com\/v1\/audio\/transcriptions/);
  assert.match(route, /openAIForm\.append\("language", "en"\)/);
  assert.match(chat, /speech\.startListening\(true\)/);
  assert.match(chat, /setRecordingPhase\("transcribing"\)/);
  assert.match(chat, /Transcribing audio/);
  assert.doesNotMatch(chat, /Download Recording/);
  assert.match(chat, /speech\.stopListening\("user-stop", false\)/);
  assert.match(chat, /Preview/);
  assert.match(chat, /Send voice recording/);
  assert.match(chat, /Recording microphone/);
  assert.match(chat, /No microphone signal detected/);
  assert.match(chat, /speech\.transcribeRecording\(\)/);
  assert.match(chat, /onSend\(transcript/);
  assert.match(chat, /const MAX_RECORDING_SECONDS = 150/);
  assert.match(chat, /next >= MAX_RECORDING_SECONDS/);
  assert.match(chat, /stopSpeechListening\("maximum-duration", false\)/);
  assert.match(chat, /\.then\(\(\) => setRecordingPhase\("paused"\)\)/);
  assert.match(chat, /recordingSeconds < MAX_RECORDING_SECONDS && <button[\s\S]*>Continue<\/button>/);
  assert.doesNotMatch(chat, /setRecordingPhase\("transcribing"\);\s*void stopSpeechListening\("maximum-duration"/);
});

test("summarize, Nurse reports, Custom Documentation wording, and signup routing stay scoped", async () => {
  const [chat, data, landing, signup, onboarding, history, favorite, recorder, updateRoute, provider] = await Promise.all([
    readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/product-data.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthCard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/onboarding/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/HistoryWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/favorites/[id]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/UpdateVoiceRecorder.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/chat/update/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/product/ProductProvider.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /label="Summarize"/);
  assert.match(chat, /one concise continuous professional note with no paragraph breaks/);
  assert.match(chat, /Preserve all important clinical information, chronology, professional terminology, and medical accuracy/);
  assert.match(chat, /Already saved/);
  assert.match(chat, /savedResponsesRef/);
  assert.match(chat, /product\.history\.some/);
  assert.doesNotMatch(chat, /Start your Custom Documentation|Start your \$\{product\.template\.name\}/);
  assert.match(chat, /data-conversation-welcome/);
  assert.match(chat, /product\.welcomeMessage/);
  for (const template of ["Admission Report", "Discharge Report"]) assert.match(data, new RegExp(template));
  for (const scenario of ["New admission", "Hospital admission", "Facility admission", "Initial assessment", "Admission after transfer", "Routine discharge", "Hospital transfer", "Home discharge", "Hospice discharge", "Discharge summary"]) assert.match(data, new RegExp(scenario));
  assert.equal((landing.match(/href="\/signup"/g) || []).length, 2);
  assert.match(signup, /safeAuthNext\(params\.get\("returnTo"\), mode === "signup" \? "\/onboarding" : "\/dashboard"\)/);
  assert.match(onboarding, /router\.push\("\/subscription\?source=onboarding"\)/);
  assert.match(history, /UpdateVoiceRecorder/);
  assert.match(favorite, /redirect\("\/history\/"\+encodeURIComponent\(id\)\)/);
  assert.match(recorder, /useAudioTranscription/);
  assert.match(recorder, /Recording microphone/);
  assert.match(recorder, /Preview/);
  assert.match(recorder, /Continue/);
  assert.match(recorder, /Send voice recording/);
  assert.match(recorder, /const MAX_RECORDING_SECONDS = 150/);
  assert.match(history, /"Summarize"/);
  assert.match(history, /product.summarizeHistory/);
  assert.match(updateRoute, /operation === "summarize"/);
  assert.match(updateRoute, /one continuous polished professional note/);
  assert.match(provider, /operation: "update" \| "summarize"/);
  assert.match(provider, /summarizeHistory/);
});

test("AI generation feedback appears immediately and yields to streamed content", async () => {
  const [chat, history, favorite, indicator] = await Promise.all([
    readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/HistoryWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/favorites/[id]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/GenerationIndicator.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(chat, /status === "submitted"/);
  assert.match(chat, /status === "streaming" && !messageText\(messages\.at\(-1\)\)/);
  assert.match(chat, /<GenerationIndicator/);
  assert.match(history, /\(isUpdating \|\| isSummarizing\) && <GenerationIndicator/);
  assert.match(favorite, /redirect\("\/history\/"\+encodeURIComponent\(id\)\)/);
  assert.match(indicator, /Generating documentation\.\.\./);
  assert.match(indicator, /Structuring your clinical note\.\.\./);
  assert.match(indicator, /Reviewing clinical details\.\.\./);
  assert.match(indicator, /Preparing your documentation\.\.\./);
  assert.match(indicator, /animate-pulse/);
});

test("mobile Copilot constrains scrolling to messages and stacks the composer", async () => {
  const [shell, page, chat] = await Promise.all([
    readFile(new URL("../components/product/AppShell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/copilot/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(shell, /pathname === "\/copilot"/);
  assert.match(shell, /pathname === "\/copilot" \? "hidden" : "flex"/);
  assert.match(shell, /h-\[calc\(100dvh-3rem\)\] overflow-hidden/);
  assert.match(shell, /lg:h-\[100dvh\]/);
  assert.match(shell, /pathname === "\/copilot" && <header className="flex h-12/);
  assert.match(page, /h-full min-h-0 overflow-hidden/);
  assert.match(chat, /ShiftNote AI Clinical Copilot/);
  assert.match(chat, /Current Template:/);
  assert.match(chat, /New Conversation/);
  assert.match(page, /onNewConversation=\{\(\) => product\.clearChat\(false\)\}/);
  assert.doesNotMatch(page, /AI workspace|xl:grid-cols/);
  assert.match(chat, /min-h-0 flex-1 overflow-y-auto/);
  assert.match(chat, /flex flex-wrap items-end gap-1/);
  assert.match(chat, /order-first[\s\S]*basis-full/);
  assert.doesNotMatch(chat, /sm:order-none|sm:flex-nowrap|sm:ml-0/);
  assert.match(chat, /workspace && "p-3 lg:pb-12"/);
  assert.match(await readFile(new URL("../components/floating-assistant/FloatingAssistant.tsx", import.meta.url), "utf8"), /fixed bottom-5 right-5[\s\S]*px-4 py-3\.5 text-sm/);
});

test("production authentication and billing redirects use the canonical ShiftNote origin", async () => {
  const [origin, auth, billing] = await Promise.all([
    readFile(new URL("../lib/app-url.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/billing.ts", import.meta.url), "utf8"),
  ]);
  assert.match(origin, /PRODUCTION_APP_URL = "https:\/\/shiftnote\.care"/);
  assert.match(origin, /"shiftnote\.care", "www\.shiftnote\.care"/);
  assert.match(origin, /return window\.location\.origin/);
  assert.match(auth, /new URL\("\/auth\/callback", browserAppUrl\(\)\)/);
  assert.doesNotMatch(auth, /emailRedirectTo|emailConfirmationRequired/);
  assert.match(auth, /redirectTo: `\$\{browserAppUrl\(\)\}\/auth\/callback/);
  assert.doesNotMatch(auth, /location\.origin/);
  assert.match(billing, /process\.env\.NODE_ENV === "production" \? PRODUCTION_APP_URL/);
  assert.doesNotMatch(billing, /NEXT_PUBLIC_APP_URL/);
  const checkout = await readFile(new URL("../app/api/billing/checkout/route.ts", import.meta.url), "utf8");
  assert.match(checkout, /\/dashboard\?checkout=success&session_id=/);
});
test("PIP opens at the wider default size", async () => {
  const pip = await readFile(new URL("../hooks/useDocumentPip.ts", import.meta.url), "utf8");
  assert.match(pip, /width: 680/);
  assert.match(pip, /height: 760/);
  assert.match(pip, /colorSchemeMeta\.name = "color-scheme"/);
  assert.match(pip, /themeColorMeta\.name = "theme-color"/);
  assert.match(pip, /style\.colorScheme = isDark \? "dark" : "light"/);
  assert.match(pip, /themeColorMeta\.content = background/);
  assert.match(pip, /new MutationObserver\(syncPipTheme\)/);
  assert.match(pip, /isMobileDevice\(\)/);
  assert.match(pip, /if \(isMobileDevice\(\)\) return/);
  assert.match(pip, /MOBILE_VIEWPORT = "\(max-width: 767px\)"/);
  const floating = await readFile(new URL("../components/floating-assistant/FloatingAssistant.tsx", import.meta.url), "utf8");
  assert.match(floating, /if \(pip\.isMobile\) return null/);
  assert.match(floating, /hidden items-center[^"]*lg:flex/);
});

test("intentional History saves and updates remain wired and legacy Favorites links redirect", async () => {
  const [provider, workspace, favoriteEditor] = await Promise.all([
    readFile(new URL("../components/product/ProductProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/HistoryWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/favorites/[id]/page.tsx", import.meta.url), "utf8"),
  ]);

  assert.match(provider, /persistNote\(requireSupabase\(\)/);
  assert.doesNotMatch(provider, /addFavoriteRecord/);
  assert.match(provider, /updateStoredNote\(requireSupabase\(\)/);
  assert.match(provider, /updateHistoryWithAI/);
  assert.match(workspace, /"auto-save"/);
  assert.match(workspace, /"manual"/);
  assert.match(workspace, /product\.updateHistoryWithAI/);
  assert.match(favoriteEditor, /redirect\("\/history\/"\+encodeURIComponent\(id\)\)/);
  assert.match(workspace, /product\.updateHistoryNote/);
});

test("status messages use shared theme-aware accessible styles", async () => {
  const [css, chat, history, favorite, copilot, statusComponent] = await Promise.all([
    readFile(new URL("../app/globals.css", import.meta.url), "utf8"),
    readFile(new URL("../components/floating-assistant/ChatInterface.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/HistoryWorkspace.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/favorites/[id]/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/copilot/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/ui/status-message.tsx", import.meta.url), "utf8"),
  ]);

  for (const variant of ["error", "warning", "success", "info", "neutral"]) {
    assert.match(css, new RegExp(`\\.status-message--${variant}`));
    assert.match(css, new RegExp(`\\.dark \\.status-message--${variant}`));
  }
  assert.match(statusComponent, /role=\{variant === "error" \? "alert" : "status"\}/);
  assert.match(statusComponent, /aria-live=\{variant === "error" \? "assertive" : "polite"\}/);
  assert.match(chat, /StatusMessage[\s\S]*variant="error"/);
  assert.match(chat, /StatusMessage[\s\S]*variant="warning"/);
  assert.match(history, /StatusMessage[\s\S]*variant="error"/);
  assert.match(favorite, /redirect\("\/history\/"\+encodeURIComponent\(id\)\)/);
  assert.doesNotMatch([chat, history, favorite, copilot].join("\n"), /text-red-600|bg-red-50|bg-amber-50/);

  const contrastPairs = [
    ["#7f1d1d", "#fff1f2"], ["#fecaca", "#450a0a"],
    ["#78350f", "#fffbeb"], ["#fde68a", "#451a03"],
    ["#14532d", "#f0fdf4"], ["#bbf7d0", "#052e16"],
    ["#1e3a8a", "#eff6ff"], ["#bfdbfe", "#172554"],
    ["#334155", "#f8fafc"], ["#e2e8f0", "#1e293b"],
    ["#586b63", "#f6f8f7"], ["#586b63", "#ffffff"],
  ];
  for (const [foreground, background] of contrastPairs) {
    assert.ok(contrastRatio(foreground, background) >= 4.5, `${foreground} on ${background} must meet WCAG AA`);
  }
  for (const accent of ["#176b4c", "#2563eb", "#7c3aed", "#a94720"]) {
    assert.ok(contrastRatio("#ffffff", accent) >= 4.5, `white text on ${accent} must meet WCAG AA`);
  }
});

test("subscription pricing and value messaging stay exact and plan benefits match", async () => {
  const subscription = await readFile(new URL("../app/subscription/page.tsx", import.meta.url), "utf8");
  assert.match(subscription, /price: "\$19\.99"/);
  assert.match(subscription, /price: "\$13\.99"/);
  assert.match(subscription, /Billed \$83\.94 every 6 months/);
  assert.match(subscription, /Includes a 3 day free trial\./);
  assert.match(subscription, /Save 30%/);
  assert.match(subscription, /Choose Monthly/);
  assert.match(subscription, /Start 3 Day Free Trial/);
  assert.match(subscription, /Choose the plan that works best for you/);
  assert.match(subscription, /Spend less time documenting and more time caring for patients with ShiftNote Pro\./);
  for (const benefit of [
    "Save up to 1 hour of documentation every shift with AI.",
    "Access every professional mode",
    "Unlimited clinical documentation templates",
    "Edit, regenerate, save, and organize your documentation",
  ]) assert.match(subscription, new RegExp(benefit));
  assert.match(subscription, /benefits\.map/);
  assert.doesNotMatch(subscription, /min-h-\[35rem\]/);
  assert.match(subscription, /relative flex h-full/);
  assert.match(subscription, /mt-auto pt-7/);
  assert.doesNotMatch(subscription, /1 day free trial/i);
});

test("unconfigured authentication supports the temporary preview navigation flow", async () => {
  const [authCard, authProvider, onboarding, subscription] = await Promise.all([
    readFile(new URL("../components/auth/AuthCard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/onboarding/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/subscription/page.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(authCard, /if\(!auth\.configured\)\{router\.push\(target\);return;\}/);
  assert.match(authCard, /auth\.signInGoogle\(target\)/);
  assert.doesNotMatch(authCard, /emailConfirmationRequired|verification/i);
  assert.match(authProvider, /if \(!data\.session\) throw new Error/);
  assert.match(authCard, /type="submit"/);
  assert.match(authCard, /type="button"/);
  assert.match(authCard, /\/Mac\/i\.test\(platform\)&&navigator\.maxTouchPoints<2/);
  assert.match(authCard, /showApple&&<button/);
  assert.match(authCard, /noValidate=\{!auth\.configured\}/);
  assert.match(authCard, /required=\{auth\.configured\}/);
  assert.match(authCard, /safeAuthNext\(params\.get\("returnTo"\), mode === "signup" \? "\/onboarding" : "\/dashboard"\)/);
  assert.match(authProvider, /shiftnote-onboarding-draft/);
  assert.doesNotMatch(authProvider, /from\("profiles"\)\.update/);
  assert.match(authProvider, /signInWithPassword/);
  assert.doesNotMatch(authProvider, /firebase/i);
  assert.match(onboarding, /router\.push\("\/subscription\?source=onboarding"\)/);
  assert.match(onboarding, /modes\.find\(mode=>mode\.name===updated\.profession\)/);
  assert.match(onboarding, /localStorage\.setItem\("shiftnote-mode",selectedMode\.id\)/);
  assert.match(onboarding, /product\.setMode\(selectedMode\.id\)/);
  assert.match(subscription, /if \(!auth\.configured\)[\s\S]*router\.push\("\/dashboard"\)/);
});

test("subscription flow gates the primary paywall, preserves the discount until a primary purchase, and is tracked", async () => {
  const [flow, subscription, discount, signup, chrome, shell, settings, pipSettings, env] = await Promise.all([
    readFile(new URL("../lib/first-time-flow.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/subscription/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discount/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/signup/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/public/PublicChrome.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/AppShell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/settings/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/floating-assistant/PipShell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../.env.local.example", import.meta.url), "utf8"),
  ]);
  assert.match(flow, /hasPurchasedPrimaryPaywall/);
  assert.match(flow, /shiftnote-onboarding-complete/);
  assert.match(flow, /localStorage\.setItem\(PRIMARY_PAYWALL_PURCHASE_FLAG, "true"\)/);
  assert.match(flow, /shiftnote:analytics/);
  for (const event of ["paywall_view", "discount_view", "purchase_started", "purchase_completed", "purchase_failed", "paywall_declined", "discount_dismissed"]) assert.match(flow, new RegExp(event));
  assert.match(subscription, /stage === "entry"/);
  assert.match(subscription, /Continue through onboarding/);
  assert.doesNotMatch(subscription, /Maybe later|Skip|Not Now/);
  assert.match(subscription, /router\.push\("\/discount"\)/);
  assert.match(subscription, /aria-label="View discount offer"/);
  assert.match(subscription, /flow\.stage === "post-onboarding"/);
  assert.match(subscription, /subscriptionSource === "settings"/);
  assert.match(subscription, /aria-label="Go back"/);
  assert.match(subscription, /<Brand\/><\/div><\/header><div[^>]*paddingTop:"32px"[^>]*><button aria-label="Go back"/);
  assert.match(subscription, /subscriptionSource==="settings"\?"\/settings":"\/"/);
  assert.doesNotMatch(subscription, /<PublicPage>/);
  assert.match(subscription, /subscriptionSource === "onboarding"/);
  assert.match(settings, /\/subscription\?source=settings/);
  assert.match(subscription, /markPrimaryPaywallPurchased\(\)/);
  assert.match(discount, /40% OFF/);
  assert.match(discount, /Limited Offer Today/i);
  assert.match(discount, />ShiftNote Pro</);
  assert.doesNotMatch(discount, />6-Month ShiftNote Pro</);
  assert.doesNotMatch(discount, /first-time offer|one-time offer|first-time ShiftNote|new users/i);
  assert.match(discount, /\$11\.99/);
  assert.match(discount, /Billed \$71\.94 every 6 months/);
  assert.match(discount, /This limited price is only available if you subscribe today\./);
  assert.match(discount, /Spend less time documenting with today&apos;s limited offer\./);
  assert.match(discount, /Unlock 40% Discount/);
  assert.match(discount, /aria-label="Close discount offer"/);
  assert.match(discount, /function dismiss\(\) \{ trackPaywallEvent\("discount_dismissed"\); router\.push\("\/dashboard"\); \}/);
  assert.doesNotMatch(discount, /markPrimaryPaywallPurchased|completeFirstTimeFlow/);
  assert.match(signup, /<AuthCard mode="signup"/);
  assert.doesNotMatch(signup, /isFirstTimeFlowPending|router\.replace\("\/subscription/);
  assert.match(chrome, /subscription\?flow=first-time&stage=entry/);
  assert.match(chrome, /a\[href="\/signup"\]/);
  assert.match(chrome, /href=\{auth\.user \? "\/dashboard" : "\/"\}/);
  assert.match(chrome, /auth\.accessToken\(\).*token \? "\/dashboard" : "\/"/);
  assert.match(shell, /"\/discount"/);
  assert.match(shell, /"\/onboarding"/);
  for (const label of ["Subscription", "Contact Support", "Privacy Policy", "Terms of Service"]) assert.match(settings, new RegExp(label));
  for (const label of ["Contact Support", "Privacy Policy", "Terms of Service"]) assert.doesNotMatch(pipSettings, new RegExp(label));
  assert.match(env, /STRIPE_PROMOTIONAL_SIX_MONTH_DISCOUNT_PRODUCT_ID=/);
  assert.match(env, /STRIPE_PROMOTIONAL_SIX_MONTH_DISCOUNT_PRICE_ID=/);
  assert.match(env, /STRIPE_PROMOTIONAL_SIX_MONTH_RETENTION_PRODUCT_ID=/);
  assert.match(env, /STRIPE_PROMOTIONAL_SIX_MONTH_RETENTION_PRICE_ID=/);
});

test("onboarding captures a required discovery source before the final step", async () => {
  const [onboarding, auth, migration, databaseTypes] = await Promise.all([
    readFile(new URL("../app/onboarding/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608150001_onboarding_discovery_source.sql", import.meta.url), "utf8"),
    readFile(new URL("../types/database.ts", import.meta.url), "utf8"),
  ]);
  assert.ok(onboarding.indexOf('key:"discovery_source"') < onboarding.indexOf('key:"documentation"'));
  assert.match(onboarding, /How did you hear about ShiftNote\?/);
  assert.match(onboarding, /Help us understand what's working so we can continue improving ShiftNote\./);
  for (const label of ["TikTok", "Instagram", "Facebook", "Reddit", "Flyer", "A Friend or Colleague", "Google Search", "Other"]) assert.match(onboarding, new RegExp(label));
  for (const value of ["tiktok", "instagram", "facebook", "reddit", "flyer", "friend", "google_search", "other"]) assert.match(onboarding, new RegExp(`\\b${value}\\b`));
  assert.match(onboarding, /if\(!value\)/);
  assert.match(onboarding, /q\.key!=="discovery_source"/);
  assert.match(auth, /trackOnce\(`onboarding:\$\{user\?\.id \|\| "unknown"\}`, "onboarding_completed", \{ discovery_source: data\.discovery_source, user_role: account\.profile\?\.role \|\| "user" \}\)/);
  assert.match(migration, /add column discovery_source text/);
  assert.match(migration, /onboarding_answers_discovery_source_check/);
  assert.match(migration, /discovery_source = excluded\.discovery_source/);
  assert.match(databaseTypes, /discovery_source: string \| null/);
});
test("Pro routes use global server-backed subscription access without per-route authorization flashes", async () => {
  const [shell, floating, provider, layout, subscription, discount, access, accessRoute, stripeWebhook, migration] = await Promise.all([
    readFile(new URL("../components/product/AppShell.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/floating-assistant/FloatingAssistant.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/subscription/SubscriptionAccessProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/subscription/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discount/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/subscription-access.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/subscription/access/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/webhooks/stripe/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608080001_subscription_access_lifecycle.sql", import.meta.url), "utf8"),
  ]);
  for (const route of ["/copilot", "/modes", "/templates"]) assert.match(shell, new RegExp(route));
  assert.match(shell, /subscription\.access\.state !== "activeSubscription"/);
  assert.match(shell, /router\.replace\(proPaywallHref\(\)\)/);
  assert.doesNotMatch(shell, /allowedProPath/);
  assert.match(floating, /subscription\.access \|\| await subscription\.refresh\(\)/);
  assert.match(layout, /<ApplicationProviders>/);
  assert.match(await readFile(new URL("../components/ApplicationProviders.tsx", import.meta.url), "utf8"), /<SubscriptionAccessProvider>/);
  assert.match(provider, /REVALIDATE_INTERVAL_MS = 60_000/);
  assert.match(provider, /visibilitychange/);
  assert.match(provider, /postgres_changes/);
  assert.match(provider, /stripe_subscriptions/);
  assert.match(provider, /table: "profiles"/);
  assert.match(provider, /access\?\.expiresAt/);
  assert.match(subscription, /subscription\.access\.state === "neverSubscribed"/);
  assert.match(subscription, /active: discountEligible/);
  assert.match(discount, /subscription\.access\.state !== "neverSubscribed"/);
  for (const state of ["neverSubscribed", "activeSubscription", "expiredSubscription"]) assert.match(access, new RegExp(state));
  assert.doesNotMatch(access, /subscription_cache|revenuecat/i);
  assert.match(access, /stripe_subscriptions|currentSubscription/);
  assert.match(accessRoute, /resolveSubscriptionAccess/);
  assert.match(stripeWebhook, /invoice\.paid/);
  assert.match(stripeWebhook, /markSubscriptionPaid\(admin, customer\.user_id/);
  assert.match(stripeWebhook, /const firstPayment = !lifecycle\?\.has_subscribed_before/);
  assert.match(migration, /has_subscribed_before boolean not null default false/);
  assert.match(migration, /subscription_lifecycle_select_own/);
  assert.match(migration, /revoke insert, update, delete/);
});

test("founder access is database-assigned and enforced by shared server authorization", async () => {
  const [migration, roles, access, accessClient, subscription, settings, transcribe] = await Promise.all([
    readFile(new URL("../supabase/migrations/202608080002_founder_role.sql", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/roles.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/subscription-access.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/subscription-access-client.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/subscription/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/settings/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/transcribe/route.ts", import.meta.url), "utf8"),
  ]);
  assert.match(migration, /role text not null default 'user'/);
  assert.match(migration, /kokoaiapp@gmail\.com/);
  assert.match(migration, /update of email, last_sign_in_at on auth\.users/);
  assert.match(migration, /revoke update on public\.profiles from authenticated/);
  assert.match(migration, /grant update \(full_name, profession, workplace, default_mode, emr, place_of_work\)/);
  assert.match(roles, /data\?\.role === "founder"/);
  assert.match(access, /isFounder: true/);
  assert.match(access, /isTrial/);
  assert.match(access, /isPromotional/);
  assert.match(access, /provider/);
  assert.match(access, /plan/);
  assert.match(access, /status/);
  assert.match(access, /requireProAccess/);
  assert.doesNotMatch(accessClient, /kokoaiapp@gmail\.com/);
  assert.match(subscription, /subscription\.access\?\.isFounder/);
  assert.match(settings, /subscription\.access\?\.state === 'activeSubscription'/);
  assert.match(transcribe, /requireProAccess\(request\)/);
});

function contrastRatio(first, second) {
  const high = Math.max(relativeLuminance(first), relativeLuminance(second));
  const low = Math.min(relativeLuminance(first), relativeLuminance(second));
  return (high + 0.05) / (low + 0.05);
}

function relativeLuminance(hex) {
  const channels = hex.match(/[a-f\d]{2}/gi).map((value) => Number.parseInt(value, 16) / 255);
  const [red, green, blue] = channels.map((value) => value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4);
  return 0.2126 * red + 0.7152 * green + 0.0722 * blue;
}

test("Supabase billing architecture keeps Stripe billing authoritative", async () => {
  const [schema, stripeSchema, cleanup, settings, billing, portal, checkout, restore, account, stripeWebhook, product, pkg, access, provider] = await Promise.all([
    readFile(new URL("../supabase/migrations/202608040001_initial_shift_note.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202608050003_stripe_billing.sql", import.meta.url), "utf8"),
    readFile(new URL("../supabase/migrations/202609040001_remove_revenuecat.sql", import.meta.url), "utf8"),
    readFile(new URL("../app/settings/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/billing/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/billing/portal/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/billing/checkout/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/billing/restore/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/account/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/webhooks/stripe/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/product/ProductProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../package.json", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/subscription-access.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/subscription/SubscriptionAccessProvider.tsx", import.meta.url), "utf8"),
  ]);
  for (const table of ["profiles", "onboarding_answers", "conversations", "messages", "favorites", "custom_templates", "user_preferences", "subscription_cache"]) assert.match(schema, new RegExp(`create table public.${table}`));
  assert.match(cleanup, /drop table if exists public\.revenuecat_webhook_events/);
  assert.match(cleanup, /drop table if exists public\.subscription_cache/);
  for (const label of ["Account", "Billing"]) assert.match(settings, new RegExp(label));
  for (const label of ["Thinking about leaving", "Pause Subscription for 1 Month", "You&apos;ll lose access", "Too expensive", "Special Offer"]) assert.match(billing, new RegExp(label));
  assert.match(billing, /\$9\.99\/month/); assert.match(billing, /Billed \$59\.94 every 6 months/); assert.match(billing, /Save 50% compared to the monthly plan/);
  assert.match(billing, /Switch to 6 Months<\/span><span>\$13\.99\/month \(Save 30%\)/);
  assert.match(portal, /payment_method_update/); assert.match(portal, /subscription_cancel/);
  assert.match(checkout, /mode: "subscription"/); assert.match(checkout, /client_reference_id: user.id/);
  assert.match(restore, /getStripe\(\)\.subscriptions\.list/); assert.match(restore, /syncStripeSubscription/);
  assert.match(account, /admin.auth.admin.deleteUser/); assert.match(account, /cancel_at_period_end: true/);
  assert.match(stripeSchema, /create table public\.stripe_customers/);
  assert.match(stripeSchema, /create table public\.stripe_subscriptions/);
  assert.match(stripeSchema, /create table public\.stripe_webhook_events/);
  assert.match(stripeWebhook, /constructEvent/); assert.doesNotMatch(stripeWebhook, /revenuecat/i);
  assert.match(access, /currentSubscription/); assert.doesNotMatch(access, /revenuecat|subscription_cache/i);
  assert.match(provider, /table: "stripe_subscriptions"/);
  assert.match(product, /loadWorkspace\(requireSupabase\(\)/); assert.doesNotMatch(product, /user_workspaces/);
  assert.match(pkg, /@supabase\/supabase-js/); assert.doesNotMatch(pkg, /revenuecat|"firebase"/i);
});
test("Supabase confirmation email uses ShiftNote branding without changing auth flow", async () => {
  const [config, template, auth] = await Promise.all([
    readFile(new URL("../supabase/config.toml", import.meta.url), "utf8"),
    readFile(new URL("../supabase/templates/confirmation.html", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8"),
  ]);
  assert.match(config, /\[auth\.email\.template\.confirmation\]/);
  assert.match(config, /subject = "Confirm your ShiftNote account"/);
  assert.match(config, /content_path = "\.\/supabase\/templates\/confirmation\.html"/);
  assert.match(config, /# admin_email = "support@shiftnote\.care"/);
  assert.match(config, /# sender_name = "ShiftNote"/);
  assert.doesNotMatch(config, /^\[auth\.email\.smtp\]/m);
  for (const text of ["Welcome to ShiftNote", "Thanks for signing up for ShiftNote.", "Please confirm your email address to activate your account and start creating documentation faster.", "Confirm Email", "If you did not create a ShiftNote account, you can safely ignore this email."]) assert.match(template, new RegExp(text.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")));
  assert.match(template, /href="\{\{ \.ConfirmationURL \}\}"/);
  assert.doesNotMatch(template, /Supabase|Powered by/i);
  assert.doesNotMatch(auth, /emailRedirectTo|emailConfirmationRequired/);
});
test("GA4 is production-only and tracks navigation plus successful product actions", async () => {
  const [analytics, component, layout, auth, authCard, product, subscription, discount, billing, dashboardReturn, webhook, serverAnalytics, verify, env] = await Promise.all([
    readFile(new URL("../lib/analytics.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/analytics/GoogleAnalytics.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthCard.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/product/ProductProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/subscription/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discount/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/billing/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/dashboard/DashboardCheckoutReturn.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/webhooks/stripe/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/google-analytics.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/billing/checkout/verify/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../.env.local.example", import.meta.url), "utf8"),
  ]);
  assert.match(analytics, /process\.env\.NODE_ENV === "production"/);
  assert.match(analytics, /NEXT_PUBLIC_GA_MEASUREMENT_ID/);
  assert.doesNotMatch(analytics, /API_KEY|SECRET/);
  assert.match(analytics, /browserGtag\(\)\?\.\("event", name, parameters\)/);
  assert.match(component, /googletagmanager\.com\/gtag/); assert.match(component, /usePathname|useSearchParams/);
  assert.match(component, /send_page_view:false/); assert.match(component, /lastPageView\.current === path/); assert.doesNotMatch(component, /@next\/third-parties|third-party-capital/);
  assert.match(layout, /<GoogleAnalytics \/>/);
  assert.match(auth, /trackEvent\("logout"/);
  assert.match(auth, /trackOnce\(`onboarding:/); assert.match(auth, /discovery_source: data\.discovery_source, user_role:/);
  assert.match(authCard, /trackOnce\(`sign-up:/); assert.match(authCard, /"sign_up"/);
  for (const event of ["ai_documentation_generated", "documentation_saved"]) assert.match(product, new RegExp(event));
  assert.doesNotMatch(product,/trackEvent\("favorite_added"|trackEvent\("favorite_removed"/);
  assert.match(subscription, /view_subscription_paywall/); assert.match(subscription, /begin_checkout/);
  assert.match(discount, /view_subscription_paywall/); assert.match(discount, /begin_checkout/);
  for (const event of ["purchase", "billing_portal_opened"]) assert.match(billing, new RegExp(event));
  for (const event of ["trial_started", "subscription_purchased", "subscription_renewed", "subscription_cancelled"]) assert.match(webhook, new RegExp(event));
  assert.doesNotMatch(dashboardReturn, /trial_started|subscription_purchased/); assert.doesNotMatch(billing, /trial_started|subscription_purchased/);
  assert.match(webhook, /event\.type === "invoice\.paid"/); assert.doesNotMatch(webhook, /invoice\.payment_succeeded/);
  assert.match(webhook, /firstPayment \? "subscription_purchased" : "subscription_renewed"/); assert.match(webhook, /subscription\?\.status === "active"/);
  assert.match(webhook, /cancelledNow && !alreadyCancelled/);
  for (const parameter of ["plan", "value", "currency", "trial", "discovery_source", "user_role"]) assert.match(webhook, new RegExp(parameter));
  assert.match(serverAnalytics, /process\.env\.GA4_API_SECRET/); assert.match(analytics, /window\.localStorage/); assert.match(serverAnalytics, /catch \{ \/\* Analytics delivery must never affect/); assert.doesNotMatch(serverAnalytics, /user_id|email|clinical|throw new Error/);
  assert.match(verify, /no_payment_required/); assert.match(verify, /subscriptionStatus/);
  assert.match(env, /NEXT_PUBLIC_GA_MEASUREMENT_ID=G-GWBM5SN1X2/); assert.match(env, /GA4_API_SECRET=/);
});

test("TikTok Pixel and Events API use production gating, server secrets, and Stripe deduplication", async () => {
  const [client, pixel, server, route, layout, auth, subscription, discount, billing, verify, cancel, webhook, env] = await Promise.all([
    readFile(new URL("../lib/tiktok.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/analytics/TikTokPixel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/tiktok.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/events/tiktok/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/subscription/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discount/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/billing/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/billing/checkout/verify/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/billing/cancel/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/webhooks/stripe/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../.env.local.example", import.meta.url), "utf8"),
  ]);
  assert.match(client, /NODE_ENV === "production"/); assert.doesNotMatch(client, /TIKTOK_EVENTS_API_TOKEN/);
  assert.match(pixel, /analytics\.tiktok\.com/); assert.match(pixel, /trackTikTok\("PageView"/); assert.match(layout, /<TikTokPixel \/>/);
  assert.match(server, /process\.env\.TIKTOK_EVENTS_API_TOKEN/); assert.match(server, /open_api\/v1\.3\/event\/track/);
  assert.doesNotMatch(server, /email|external_id|user_agent|x-forwarded-for|ttclid|_ttp/);
  assert.match(route, /const allowed/); assert.doesNotMatch(route, /CompletePayment/);
  for (const event of ["CompleteRegistration", "Login", "CompleteOnboarding"]) assert.match(auth, new RegExp(event));
  assert.match(subscription, /ViewContent/); assert.match(subscription, /InitiateCheckout/); assert.match(discount, /InitiateCheckout/);
  assert.match(verify, /no_payment_required/); assert.match(verify, /paid: session\.payment_status === "paid"/); assert.match(verify, /stripe-invoice-/);
  assert.match(billing, /trackTikTokPixelOnly\("CompletePayment"/); assert.match(billing, /payment\.eventId/);
  assert.match(cancel, /stripe-cancel-/); assert.match(webhook, /SubscriptionRenewal/); assert.match(webhook, /CompletePayment/); assert.match(webhook, /SubscriptionCancellation/);
  assert.match(webhook, /const eventId = `stripe-invoice-\$\{invoice\.id\}`/); assert.match(env, /NEXT_PUBLIC_TIKTOK_PIXEL_ID/); assert.match(env, /TIKTOK_EVENTS_API_TOKEN/);
});

test("Meta Pixel and Conversions API are production-only, privacy-minimized, and Stripe-deduplicated", async () => {
  const [client, pixel, server, route, layout, auth, subscription, discount, billing, webhook, env] = await Promise.all([
    readFile(new URL("../lib/meta.ts", import.meta.url), "utf8"),
    readFile(new URL("../components/analytics/MetaPixel.tsx", import.meta.url), "utf8"),
    readFile(new URL("../lib/server/meta.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/api/events/meta/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../app/layout.tsx", import.meta.url), "utf8"),
    readFile(new URL("../components/auth/AuthProvider.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/subscription/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/discount/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/billing/page.tsx", import.meta.url), "utf8"),
    readFile(new URL("../app/api/webhooks/stripe/route.ts", import.meta.url), "utf8"),
    readFile(new URL("../.env.local.example", import.meta.url), "utf8"),
  ]);
  assert.match(client, /NODE_ENV === "production"/); assert.doesNotMatch(client, /META_CONVERSIONS_API_TOKEN/);
  assert.match(pixel, /connect\.facebook\.net/); assert.match(pixel, /trackMeta\("PageView"/); assert.match(pixel, /trackMeta\("ViewContent"/); assert.match(layout, /<MetaPixel \/>/);
  assert.match(server, /process\.env\.META_CONVERSIONS_API_TOKEN/); assert.match(server, /graph\.facebook\.com/); assert.match(server, /event_id/); assert.match(server, /user_data: \{ external_id: \[anonymousEventMatchKey\] \}/); assert.match(server, /createHash\("sha256"\)\.update\(input\.eventId\)/);
  assert.doesNotMatch(server, /email|patient|clinical|documentation|x-forwarded-for|user_agent|_fbp|_fbc/);
  assert.match(route, /productionOrigins/); assert.doesNotMatch(route, /"Purchase"/);
  for (const event of ["CompleteRegistration", "Login", "CompleteOnboarding"]) assert.match(auth, new RegExp(event));
  assert.match(subscription, /ViewPaywall/); assert.match(subscription, /InitiateCheckout/); assert.match(discount, /ViewPaywall/); assert.match(discount, /InitiateCheckout/);
  assert.match(billing, /trackMetaPixelOnly\("Purchase"/); assert.match(billing, /payment\.eventId/);
  for (const event of ["Purchase", "SubscriptionCreated", "SubscriptionRenewed", "SubscriptionCancelled"]) assert.match(webhook, new RegExp(event));
  assert.match(webhook, /const eventId = `stripe-invoice-\$\{invoice\.id\}`/);
  assert.match(env, /NEXT_PUBLIC_META_PIXEL_ID/); assert.match(env, /META_CONVERSIONS_API_TOKEN/);
});
