"use client";
import { GenericTemplateReview } from '@/components/product/GenericTemplateReview';
import { ModeSwitcher } from '@/components/product/ModeSwitcher';
import { EhrSendButton } from '@/components/enterprise/clinician/EhrSubmission';
import { AutoGenerateWorkspace, DocumentationCreationOptions } from '@/components/product/AutoGenerateWorkspace';

import type { UIMessage } from "ai";
import { FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { AlignLeft, Check, Copy, FilePlus2, LoaderCircle, Mic, Paperclip, Pause, Pencil, Play, Plus, RefreshCw, Save, Send, Square, X } from "lucide-react";
import { useAudioTranscription } from "@/hooks/useAudioTranscription";
import { useProduct, type SavedNote } from "@/components/product/ProductProvider";
import { Button } from "@/components/ui/button";
import { StatusMessage } from "@/components/ui/status-message";
import { GenerationIndicator } from "@/components/product/GenerationIndicator";
import { WelcomeText } from '@/components/product/WelcomeText';
import { CUSTOM_TEMPLATE_ID, getTemplatesForMode } from "@/lib/product-data";
import { cn } from "@/lib/utils";

type Props = {
  messages: UIMessage[];
  status: "submitted" | "streaming" | "ready" | "error";
  error?: Error;
  onSend: (text: string, files?: FileList) => void;
  onClose?: () => void;
  onNewConversation?: () => void;
  floating: boolean;
  workspace?: boolean;
  onSendToEhr?: (text: string, noteId?:string) => void;
};

const MAX_RECORDING_SECONDS = 150;
type RecordingPhase = "idle" | "recording" | "paused" | "transcribing";

export function messageText(message?: UIMessage) {
  if (!message) return "";
  return message.parts
    .filter((part): part is Extract<(typeof message.parts)[number], { type: "text" }> => part.type === "text")
    .map((part) => part.text)
    .join("");
}

export function ChatInterface({ messages, status, error, onSend, onClose, onNewConversation, floating, workspace = false, onSendToEhr }: Props) {
  const product = useProduct();
  const [input, setInput] = useState("");
  const [actionSuccess, setActionSuccess] = useState<string | null>(null);
  const [recordingSeconds, setRecordingSeconds] = useState(0);
  const [recordingPhase, setRecordingPhase] = useState<RecordingPhase>("idle");
  const [templateDialogOpen, setTemplateDialogOpen] = useState(false);
  const [attachments, setAttachments] = useState<File[]>([]);
  const [templatePickerOpen, setTemplatePickerOpen] = useState(false);
  const [isPreviewPlaying, setIsPreviewPlaying] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const speechBaseRef = useRef("");
  const recordingOriginRef = useRef("");
  const recordingOffsetRef = useRef(0);
  const fileInputRef = useRef<HTMLInputElement>(null);
  const previewAudioRef = useRef<HTMLAudioElement>(null);
  const savedResponsesRef = useRef(new Set<string>());
  const savingResponse=useRef(false);
  const [actionError,setActionError]=useState('');
  const [previousContext, setPreviousContext] = useState<{ messageId: string; modeId: string; templateId: string } | null>(null);
  const latestAssistant = [...messages].reverse().find((message) => message.role === "assistant");
  const latestText = messageText(latestAssistant);
  const contextChanged = previousContext?.messageId === latestAssistant?.id && !!previousContext && (previousContext.modeId !== product.mode.id || previousContext.templateId !== product.template.id);
  const isGenerating = status === "submitted" || status === "streaming";
  const hasValidInput = input.trim().length > 0 || attachments.length > 0;
  const canSend = !isGenerating && hasValidInput;

  const handleTranscript = useCallback((text: string) => {
    setInput([speechBaseRef.current, text].filter(Boolean).join(" "));
  }, []);
  const handleSpeechEnd = useCallback((text: string) => {
    if (text) {
      setInput([speechBaseRef.current, text].filter(Boolean).join(" "));
    }
    setRecordingPhase("idle");
  }, []);
  const speech = useAudioTranscription({ onTranscript: handleTranscript, onEnd: handleSpeechEnd });
  const stopSpeechListening = speech.stopListening;

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: scrollRef.current.scrollHeight, behavior: "smooth" });
  }, [messages, status]);

  useEffect(() => {
    if (!input) return;
    console.info("Input state updated:", { characters: input.length });
  }, [input]);

  useEffect(() => {
    if (!canSend) return;
    console.info("Send button enabled:", true);
  }, [canSend]);

  useEffect(() => {
    if (recordingPhase !== "recording") return;
    const startedAt = Date.now();
    const baseSeconds = recordingOffsetRef.current;
    const timer = window.setInterval(() => {
      const next = baseSeconds + Math.floor((Date.now() - startedAt) / 1000);
      setRecordingSeconds(Math.min(next, MAX_RECORDING_SECONDS));
      if (next >= MAX_RECORDING_SECONDS) {
        window.clearInterval(timer);
        void stopSpeechListening("maximum-duration", false).then(() => setRecordingPhase("paused"));
      }
    }, 250);
    return () => window.clearInterval(timer);
  }, [recordingPhase, stopSpeechListening]);

  function showSuccess(action: string) {
    setActionSuccess(action);
    window.setTimeout(() => setActionSuccess((current) => current === action ? null : current), 2000);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    const value = input.trim();
    if (!canSend) return;
    product.welcomeAnimation?.complete();
    const transfer = new DataTransfer();
    attachments.forEach((file) => transfer.items.add(file));
    onSend(value, transfer.files.length ? transfer.files : undefined);
    console.info("Message successfully sent:", { characters: value.length, attachments: attachments.length });
    setInput("");
    setAttachments([]);
    setRecordingPhase("idle");
    setRecordingSeconds(0);
    recordingOffsetRef.current = 0;
  }

  function makeNote(): SavedNote {
    return {
      id: crypto.randomUUID(),
      title: product.template.name,
      favoriteName: product.template.name,
      preview: latestText,
      modeId: product.mode.id,
      templateId: product.template.id,
      createdAt: new Date().toISOString(),
      lastUpdated: new Date().toISOString(),
    };
  }

  async function copyNote() {
    await navigator.clipboard.writeText(latestText);
    showSuccess("copy");
  }

  async function saveNote() {
    if(savingResponse.current)return;
    const alreadySaved = savedResponsesRef.current.has(latestText) || product.history.some((note) =>
      note.preview === latestText && note.modeId === product.mode.id && note.templateId === product.template.id
    );
    if (alreadySaved) {
      showSuccess("already-saved");
      return;
    }
    savingResponse.current=true;setActionError('');
    try{
      if(product.saveCurrentDocumentation)await product.saveCurrentDocumentation(latestText);
      else await product.saveToHistory(makeNote());
      savedResponsesRef.current.add(latestText);showSuccess("save");
    }catch(error){setActionError(error instanceof Error?error.message:'Unable to save documentation.');}
    finally{savingResponse.current=false;}
  }

  async function startRecording() {
    product.welcomeAnimation?.complete();
    recordingOriginRef.current = input.trim();
    speechBaseRef.current = input.trim();
    setRecordingSeconds(0);
    recordingOffsetRef.current = 0;
    setRecordingPhase(await speech.startListening(false) ? "recording" : "idle");
  }

  async function stopRecording() {
    await speech.stopListening("user-stop", false);
    setRecordingPhase("paused");
  }

  async function submitRecordingForTranscription() {
    previewAudioRef.current?.pause();
    setIsPreviewPlaying(false);
    setRecordingPhase("transcribing");
    try {
      const transcript = await speech.transcribeRecording();
      if (transcript) {
        const transfer = new DataTransfer();
        attachments.forEach((file) => transfer.items.add(file));
        onSend(transcript, transfer.files.length ? transfer.files : undefined);
        console.info("Voice message successfully sent:", { characters: transcript.length });
        setAttachments([]);
        setInput("");
        setRecordingSeconds(0);
        recordingOffsetRef.current = 0;
      }
    } finally {
      setRecordingPhase("idle");
    }
  }

  async function toggleRecordingPreview() {
    const audio = previewAudioRef.current;
    if (!audio) return;
    if (audio.paused) {
      await audio.play();
      setIsPreviewPlaying(true);
    } else {
      audio.pause();
      setIsPreviewPlaying(false);
    }
  }

  async function continueRecording() {
    recordingOffsetRef.current = recordingSeconds;
    setRecordingPhase(await speech.startListening(true) ? "recording" : "paused");
  }

  function cancelRecording() {
    previewAudioRef.current?.pause();
    setIsPreviewPlaying(false);
    setRecordingPhase("idle");
    setRecordingSeconds(0);
    recordingOffsetRef.current = 0;
    speech.cancel();
    setInput(recordingOriginRef.current);
  }

  function selectTemplate(templateId: string) {
    product.setTemplate(templateId);
    setTemplatePickerOpen(false);
  }

  if(product.autoWorkflow?.visible&&product.autoWorkflow.draft)return <AutoGenerateWorkspace onSendToEhr={onSendToEhr} />;
  return (
    <section
      aria-label="ShiftNote AI Clinical Copilot"
      className={floating
        ? "relative flex h-full min-h-0 flex-col overflow-hidden bg-[var(--background)] text-[var(--foreground)]"
        : "relative flex h-[min(700px,calc(100vh-100px))] w-[min(410px,calc(100vw-24px))] flex-col overflow-hidden rounded-[26px] border border-[var(--border)] bg-[var(--background)] text-[var(--foreground)] shadow-[0_28px_80px_rgba(0,0,0,0.22)]"}
    >
      <header className="shrink-0 border-b border-[var(--border)] bg-[var(--card)] px-3.5 py-2.5 sm:px-4">
        <div className="flex items-center gap-2.5">
          <div className="relative grid size-9 shrink-0 place-items-center rounded-lg bg-[var(--primary)] text-sm font-semibold text-white">
            S<span className="absolute -bottom-0.5 -right-0.5 size-2.5 rounded-full border-2 border-[var(--card)] bg-[var(--primary)]" />
          </div>
          <div className="min-w-0 flex-1">
            <h2 className="truncate text-sm font-semibold">ShiftNote AI Clinical Copilot</h2>
            <p className="text-[10px] text-[var(--muted-foreground)]">{product.mode.name} Mode</p>
          </div>
          {onNewConversation && <Button className="h-8 shrink-0 px-2.5 text-[11px]" onClick={onNewConversation} size="sm" variant="outline"><Plus className="size-3.5" /><span className="hidden sm:inline">New Conversation</span></Button>}
          {onClose && <button aria-label="Close assistant" className="grid size-8 shrink-0 place-items-center rounded-full hover:bg-[var(--muted)]" onClick={onClose}><X className="size-4" /></button>}
        </div>
        <div className="mt-2 flex items-center gap-2 rounded-lg bg-[var(--muted)] px-2.5 py-1.5 text-[10px]">
          <span className="shrink-0 text-[var(--muted-foreground)]">Current Template:</span>
          <span className="truncate font-semibold">{product.template.name}</span>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 py-5" ref={scrollRef}>
          <div className="space-y-4">
            {product.welcomeMessage&&<div className="flex justify-start" data-conversation-welcome><div className="max-w-[94%] whitespace-pre-wrap rounded-2xl rounded-bl-md border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-sm leading-6">{product.welcomeAnimation?<WelcomeText animation={product.welcomeAnimation}/>:product.welcomeMessage}</div></div>}
            {messages.map((message) => {
              const text = messageText(message);
              if (!text) return null;
              return (
                <div className={`flex ${message.role === "user" ? "justify-end" : "justify-start"}`} key={message.id}>
                  <div className={message.role === "user"
                    ? "max-w-[87%] rounded-2xl rounded-br-md bg-[var(--primary)] px-4 py-3 text-sm leading-6 text-white"
                    : "max-w-[94%] whitespace-pre-wrap rounded-2xl rounded-bl-md border border-[var(--border)] bg-[var(--card)] px-4 py-3 text-sm leading-6"}>
                    {text}
                  </div>
                </div>
              );
            })}
            {(status === "submitted" || (status === "streaming" && !messageText(messages.at(-1)))) && (
              <GenerationIndicator />
            )}
            {latestText && status === "ready" && (
              <div className="rounded-xl border border-[var(--border)] bg-[var(--card)] p-2">
                <p className="px-2 py-1 text-[10px] font-semibold uppercase tracking-[0.14em] text-[var(--muted-foreground)]">Documentation actions</p>
                {contextChanged && <p className="px-2 py-1 text-xs text-[var(--muted-foreground)]">This documentation retains its original mode. <button type="button" className="underline" onClick={() => { if (previousContext) { product.setMode(previousContext.modeId); product.setTemplate(previousContext.templateId); } }}>Return to its mode and template</button> to continue editing it, or send new clinical facts for the selected mode.</p>}
                <div className="flex flex-wrap gap-1">
                  <ActionButton active={actionSuccess === "copy"} icon={Copy} label="Copy" successLabel="Copied" onClick={copyNote} />
                  <fieldset disabled={contextChanged} className="contents disabled:opacity-60">
                  {!onSendToEhr&&<ActionButton active={actionSuccess === "save" || actionSuccess === "already-saved"} icon={Save} label="Save" successLabel={actionSuccess === "already-saved" ? "Already saved" : "Saved"} onClick={saveNote} />}
                  <ActionButton active={actionSuccess === "template"} icon={FilePlus2} label="Add to Template" successLabel="Saved as Template" onClick={() => { setTemplateDialogOpen(true); }} />
                  <ActionButton active={actionSuccess === "edit"} icon={Pencil} label="Edit" successLabel="Changes Saved" onClick={() => { setInput(`Revise this ${product.template.name}: `); showSuccess("edit"); }} />
                  <ActionButton active={actionSuccess === "regenerate"} icon={RefreshCw} label="Regenerate" successLabel="Regenerating" onClick={() => { product.regenerate(); showSuccess("regenerate"); }} />
                  <ActionButton active={actionSuccess === "summarize"} icon={AlignLeft} label="Summarize" successLabel="Summarizing" onClick={() => { onSend("Rewrite the generated documentation as one concise continuous professional note with no paragraph breaks or unnecessary repetition. Preserve all important clinical information, chronology, professional terminology, and medical accuracy."); showSuccess("summarize"); }} />
                  {onSendToEhr && <EhrSendButton id={product.documentationId} text={latestText} disabled={isGenerating} onClick={() => onSendToEhr(latestText,product.documentationId)} />}
                  </fieldset>
                </div>
              </div>
            )}
          </div>
      </div>

      {actionError&&<StatusMessage variant="error">{actionError}</StatusMessage>}
      <div data-enterprise-composer={onSendToEhr?'':undefined} className={cn("shrink-0 border-t border-[var(--border)] bg-[var(--card)] p-4", workspace && "p-3 lg:pb-12")}>
        {(speech.error || error) && <StatusMessage className="mb-2" title="Unable to use voice input" variant="error">{speech.error ?? error?.message}</StatusMessage>}
        {!speech.isSupported && !speech.error && <StatusMessage className="mb-2" title="Voice input unavailable" variant="warning">{speech.supportMessage}</StatusMessage>}
        {speech.isSupported && speech.inputDevices.length > 0 && recordingPhase === "idle" && (
          <label className="mb-2 hidden items-center gap-2 text-[10px] text-[var(--muted-foreground)] sm:flex">
            <span className="shrink-0">Microphone</span>
            <select aria-label="Recording microphone" className={cn("min-w-0 flex-1 rounded-lg border border-[var(--border)] bg-[var(--background)] px-2.5 py-2 text-xs text-[var(--foreground)] outline-none focus:border-[var(--primary)]", workspace && "py-1.5")} onChange={(event) => speech.setSelectedDeviceId(event.target.value)} value={speech.selectedDeviceId}>
              <option value="">Windows default microphone</option>
              {speech.inputDevices.filter((device) => device.deviceId && device.deviceId !== "default").map((device, index) => <option key={device.deviceId} value={device.deviceId}>{device.label || `Microphone ${index + 1}`}</option>)}
            </select>
          </label>
        )}
        {recordingPhase === "paused" && speech.diagnostics && speech.diagnostics.peakLevel < 0.008 && (
          <StatusMessage className="mb-2" title="No microphone signal detected" variant="warning">The recording file is valid, but the selected microphone produced silence. Choose a different microphone above, then record again.</StatusMessage>
        )}
        {speech.debugRecordingUrl && <audio onEnded={() => setIsPreviewPlaying(false)} ref={previewAudioRef} src={speech.debugRecordingUrl} />}
        {recordingPhase !== "idle" && (
          <div className="mb-2 flex flex-wrap items-center gap-3 rounded-xl border border-[var(--primary)]/40 bg-[color-mix(in_srgb,var(--primary)_12%,var(--card))] px-3.5 py-3 text-xs text-[var(--foreground)] shadow-sm">
            <span className={cn("size-2.5 rounded-full bg-[var(--primary)] ring-4 ring-[var(--primary)]/15", recordingPhase === "recording" && "animate-pulse")} />
            <div className="min-w-0">
              <p className="font-semibold">{recordingPhase === "recording" ? "Recording…" : recordingPhase === "transcribing" ? "Transcribing audio…" : "Recording stopped"}</p>
              <p className="mt-0.5 text-[10px] text-[var(--muted-foreground)]">{recordingPhase === "recording" ? "Audio is recorded locally until you stop" : recordingPhase === "transcribing" ? "Uploading securely to OpenAI" : "Edit the transcript or send when ready"}</p>
            </div>
            <span className="rounded-lg border border-[var(--primary)]/25 bg-[var(--card)] px-2.5 py-1.5 font-mono text-sm font-semibold tabular-nums text-[var(--primary)]">{Math.floor(recordingSeconds / 60).toString().padStart(2, "0")}:{(recordingSeconds % 60).toString().padStart(2, "0")}</span>
            <span className="flex-1" />
            {recordingPhase === "recording" && <>
              <button className="rounded-lg border border-[var(--primary)]/30 bg-[var(--card)] px-3 py-2 font-semibold text-[var(--primary)] hover:bg-[var(--primary-soft)]" onClick={cancelRecording} type="button">Cancel</button>
              <button className="inline-flex items-center gap-1.5 rounded-lg bg-[var(--primary)] px-3 py-2 font-semibold text-white shadow-sm hover:brightness-95" onClick={stopRecording} type="button"><Square className="size-3 fill-current" /> Stop</button>
            </>}
            {recordingPhase === "paused" && <>
              <button className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--primary)]/30 bg-[var(--card)] px-3 py-2 font-semibold text-[var(--primary)] hover:bg-[var(--primary-soft)]" onClick={() => void toggleRecordingPreview()} type="button">{isPreviewPlaying ? <Pause className="size-3 fill-current" /> : <Play className="size-3 fill-current" />}{isPreviewPlaying ? "Pause" : "Preview"}</button>
              {recordingSeconds < MAX_RECORDING_SECONDS && <button className="rounded-lg bg-[var(--primary)] px-3 py-2 font-semibold text-white shadow-sm hover:brightness-95" onClick={continueRecording} type="button">Continue</button>}
              <button aria-label="Send voice recording" className="grid size-10 place-items-center rounded-full bg-[var(--primary)] text-white shadow-sm hover:brightness-95 disabled:opacity-60" disabled={isGenerating} onClick={() => void submitRecordingForTranscription()} type="button"><Send className="size-4" /></button>
              <button className="rounded-lg border border-[var(--primary)]/30 bg-[var(--card)] px-3 py-2 font-semibold text-[var(--primary)] hover:bg-[var(--primary-soft)]" onClick={cancelRecording} type="button">Cancel</button>
            </>}
            {recordingPhase === "transcribing" && <><LoaderCircle className="size-4 animate-spin text-[var(--primary)]" /><button className="rounded-lg border border-[var(--primary)]/30 bg-[var(--card)] px-3 py-2 font-semibold text-[var(--primary)] hover:bg-[var(--primary-soft)]" onClick={cancelRecording} type="button">Cancel</button></>}
          </div>
        )}
        {attachments.length > 0 && <div className="mb-2 flex flex-wrap gap-1.5">{attachments.map((file, index) => <span className="inline-flex max-w-full items-center gap-1.5 rounded-lg bg-[var(--primary-soft)] px-2.5 py-1.5 text-[10px] text-[var(--primary)]" key={`${file.name}-${index}`}><span className="truncate">{file.name}</span><button aria-label={`Remove ${file.name}`} onClick={() => setAttachments((files) => files.filter((_, itemIndex) => itemIndex !== index))} type="button"><X className="size-3" /></button></span>)}</div>}
        <form className={cn("relative flex flex-wrap items-end gap-1 rounded-2xl border border-[var(--border)] bg-[var(--background)] p-2 focus-within:border-[var(--primary)]", workspace && "rounded-xl p-1.5")} onSubmit={submit}>
          <input accept=".pdf,.doc,.docx,.txt,image/*" className="hidden" multiple onChange={(event) => { const next = Array.from(event.target.files ?? []); setAttachments((current) => [...current, ...next]); event.target.value = ""; }} ref={fileInputRef} type="file" />
          {!onSendToEhr && <button aria-label="Attach files" className="grid size-10 shrink-0 place-items-center rounded-xl text-[var(--muted-foreground)] hover:bg-[var(--muted)] disabled:opacity-[0.6]" disabled={recordingPhase === "recording"} onClick={() => fileInputRef.current?.click()} type="button"><Paperclip className="size-[18px]" /></button>}
          <button aria-label="Select template" className="grid size-10 shrink-0 place-items-center rounded-xl text-[var(--muted-foreground)] hover:bg-[var(--primary-soft)] hover:text-[var(--primary)] disabled:opacity-[0.6]" disabled={recordingPhase === "recording"} onClick={() => setTemplatePickerOpen(true)} type="button"><Plus className="size-[18px]" /></button>
          <ModeSwitcher modeId={product.mode.id} disabled={isGenerating || recordingPhase !== 'idle'} onSelect={id => { if (latestAssistant && previousContext?.messageId !== latestAssistant.id) setPreviousContext({ messageId: latestAssistant.id, modeId: product.mode.id, templateId: product.template.id }); product.setMode(id); product.setTemplate(CUSTOM_TEMPLATE_ID); }} />
          <textarea aria-label="Message ShiftNote" autoComplete="off" className={cn("order-first max-h-32 min-h-10 w-full min-w-0 flex-none basis-full resize-none overflow-y-auto bg-transparent px-2 py-2.5 text-sm leading-5 outline-none placeholder:text-[var(--muted-foreground)]", workspace && "max-h-24 min-h-8 py-1.5")} onChange={(event) => { setInput(event.target.value); product.welcomeAnimation?.complete(); event.currentTarget.style.height = "0px"; event.currentTarget.style.height = `${Math.min(event.currentTarget.scrollHeight, workspace ? 96 : 128)}px`; }} onKeyDown={(event) => { if (event.key === "Enter" && !event.shiftKey && !event.nativeEvent.isComposing) { event.preventDefault(); event.currentTarget.form?.requestSubmit(); } }} placeholder={recordingPhase === "recording" ? "Recording…" : recordingPhase === "transcribing" ? "Transcribing…" : "Describe the clinical facts…"} rows={1} value={input} />
          {recordingPhase === "idle" && (speech.isSupported ? <button aria-label="Start voice input" className="grid size-10 shrink-0 place-items-center rounded-xl text-[var(--muted-foreground)] transition hover:bg-[var(--muted)]" onClick={startRecording} type="button"><Mic className="size-[18px]" /></button> : <span className="grid size-10 place-items-center text-[var(--muted-foreground)]" title="Voice input is not supported in this browser"><Mic className="size-[18px] opacity-60" /></span>)}
          <button aria-label="Send message" className="ml-auto grid size-10 shrink-0 place-items-center rounded-xl bg-[var(--primary)] text-white disabled:opacity-[0.65]" disabled={!canSend} type="submit"><Send className="size-4" /></button>
        </form>
        <p className={cn("mt-2 text-center text-[10px] text-[var(--muted-foreground)]", workspace && "mt-1.5")}>Review and attest all AI-generated documentation before clinical use.</p>
      </div>
      {product.autoWorkflow?.selection&&<DocumentationCreationOptions />}
      {templateDialogOpen&&<GenericTemplateReview onClose={()=>setTemplateDialogOpen(false)} onSaved={()=>showSuccess("template")} />}
      {templatePickerOpen && (
        <div className="absolute inset-0 z-50 grid place-items-center bg-black/35 p-4 backdrop-blur-sm">
          <div className="max-h-[80%] w-full max-w-sm overflow-y-auto rounded-2xl border border-[var(--border)] bg-[var(--card)] p-4 shadow-2xl">
            <div className="flex items-center justify-between">
              <div><p className="text-[10px] text-[var(--muted-foreground)]">Current Mode</p><h3 className="text-sm font-semibold">{product.mode.name}</h3></div>
              <button aria-label="Close template picker" onClick={() => setTemplatePickerOpen(false)} type="button"><X className="size-4" /></button>
            </div>
            <div className="mt-4 space-y-1.5">
              <button className={`flex w-full items-center justify-between rounded-xl border border-dashed p-3 text-left text-xs ${product.template.id === CUSTOM_TEMPLATE_ID ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]" : "border-[var(--border)] hover:bg-[var(--muted)]"}`} onClick={() => selectTemplate(CUSTOM_TEMPLATE_ID)} type="button">
                <span className="font-medium">★ Custom Template <span className="font-normal text-[var(--muted-foreground)]">(Recommended)</span></span><Plus className="size-4" />
              </button>
              {[...getTemplatesForMode(product.mode.id),...product.customTemplates.filter(template=>template.modeId===product.mode.id)].map((template) => (
                <button className={`flex w-full items-center justify-between rounded-xl border p-3 text-left text-xs ${product.template.id === template.id ? "border-[var(--primary)] bg-[var(--primary-soft)] text-[var(--primary)]" : "border-[var(--border)] hover:bg-[var(--muted)]"}`} key={template.id} onClick={() => selectTemplate(template.id)} type="button">
                  <span className="font-medium">{template.name}</span>
                  {product.template.id === template.id && <Check className="size-4" />}
                </button>
              ))}
            </div>
          </div>
        </div>
      )}
    </section>
  );
}

function ActionButton({ active, icon: Icon, label, successLabel, onClick }: { active: boolean; icon: typeof Copy; label: string; successLabel: string; onClick: () => void | Promise<void> }) {
  return <Button className={active ? "text-[var(--primary)]" : ""} onClick={onClick} size="sm" variant="ghost">{active ? <Check className="size-3.5" /> : <Icon className="size-3.5" />}{active ? successLabel : label}</Button>;
}
