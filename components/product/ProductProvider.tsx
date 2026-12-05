"use client";

import { DefaultChatTransport, type UIMessage } from "ai";
import { useChat } from "@ai-sdk/react";
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from "react";
import { CUSTOM_TEMPLATE_ID, getMode, getTemplate, type ClinicalTemplate, type CustomTemplate, type Mode } from "@/lib/product-data";
import { useAuth } from "@/components/auth/AuthProvider";
import { requireSupabase } from "@/lib/supabase";
import { createConversation, createMessage, deleteConversation, loadCustomTemplates, loadWorkspace, persistNote, savePreferences, updateStoredNote } from "@/lib/supabase-data";
import { notifyDashboardMetricsChanged } from "@/lib/dashboard-metrics";
import { trackEvent } from "@/lib/analytics";
import { useSubscriptionAccess } from "@/components/subscription/SubscriptionAccessProvider";
import { useConversationWelcome } from '@/hooks/useConversationWelcome';
import type { WelcomeAnimation } from '@/lib/welcome-animation';
import type { EnterpriseDocumentMetadata } from '@/lib/enterprise/documentation';
import { useAutoWorkflow } from '@/hooks/useAutoWorkflow';

export type SavedNote = { id: string; conversationId?: string; messageId?: string; title: string; favoriteName: string; preview: string; modeId: string; templateId: string; createdAt: string; lastUpdated: string; attachments?: StoredAttachment[]; versions?: NoteVersion[]; pendingInformation?: string } & EnterpriseDocumentMetadata;
export type StoredAttachment = { id: string; name: string; type: string; size: number; dataUrl: string };
export type NoteVersion = { id: string; preview: string; savedAt: string; source: "auto-save" | "manual" | "ai" | "restore" };
type Theme = "light" | "dark" | "system";
type ProductContextValue = { mode: Mode; template: ClinicalTemplate; setMode: (id: string) => void; setTemplate: (id: string, starter?: string) => void; theme: Theme; setTheme: (theme: Theme) => void; compact: boolean; setCompact: (compact: boolean) => void; primaryColor: string; setPrimaryColor: (color: string) => void; recentTemplates: ClinicalTemplate[]; history: SavedNote[]; historyReadOnly: boolean; customTemplates: CustomTemplate[]; saveToHistory: (note: SavedNote) => void; updateHistoryNote: (id: string, changes: Partial<Pick<SavedNote, "title" | "preview" | "attachments" | "pendingInformation">>, source?: NoteVersion["source"]) => void; updateHistoryWithAI: (id: string, newInformation: string, existingNote?: string) => Promise<string>; summarizeHistory: (id: string, existingNote?: string) => Promise<string>; deleteHistory: (id: string) => void; messages: UIMessage[]; status: "submitted" | "streaming" | "ready" | "error"; error?: Error; sendMessage: (text: string, files?: FileList) => void; regenerate: () => void; clearChat: (resetTemplate?: boolean) => void };
type ProductExtensions={welcomeMessage?:string;welcomeAnimation?:WelcomeAnimation;documentationId?:string;saveCurrentDocumentation?:(text:string)=>void|Promise<void>;saveReviewedDocumentation?:(id:string|undefined,text:string)=>Promise<void>;duplicateHistory?:(id:string,text?:string)=>void;
  autoWorkflow?:ReturnType<typeof useAutoWorkflow>;requiredClinicalFields?:string[];
  editDocumentation?:(text:string,instructions:string,operation:'update'|'summarize',modeId:string,templateId:string)=>Promise<string>;
  createGenericTemplate?:(purposeId:string,existingId?:string)=>Promise<void>;
  workspaceContentEpoch?:number;
};
export const ProductContext = createContext<(ProductContextValue & ProductExtensions) | null>(null);

function uiMessageText(message?: UIMessage) { return message?.parts.filter((part): part is Extract<(typeof message.parts)[number], { type: "text" }> => part.type === "text").map((part) => part.text).join("") || ""; }
function reportPersistenceError() { console.error("Supabase persistence failed."); }

export function ProductProvider({ children }: { children: React.ReactNode }) {
  const auth = useAuth();
  const autoWorkflow=useAutoWorkflow();
  const subscription = useSubscriptionAccess();
  const [workspaceLoaded, setWorkspaceLoaded] = useState(false);
  const [historyReadOnly, setHistoryReadOnly] = useState(false);
  const [modeId, setModeId] = useState("nurse");
  const [templateId, setTemplateId] = useState(CUSTOM_TEMPLATE_ID);
  const [theme, setThemeState] = useState<Theme>("system");
  const [compact, setCompactState] = useState(false);
  const [primaryColor, setPrimaryColorState] = useState("#176b4c");
  const [history, setHistory] = useState<SavedNote[]>([]);
  const saveOperations=useRef(new Map<string,Promise<void>>());
  const savedMessageIds=useRef(new Map<string,string>());
  const workspaceUser=useRef<string|null>(null);
  const [customTemplates, setCustomTemplates] = useState<CustomTemplate[]>([]);
  const [recentTemplateIds, setRecentTemplateIds] = useState<Record<string, string[]>>({});
  const activeConversation = useRef<string | null>(null);
  const storedAssistantIds = useRef(new Set<string>());
  const chatTransport = useMemo(() => new DefaultChatTransport({ api: "/api/chat", headers: async (): Promise<Record<string, string>> => { const token = await auth.accessToken(); return token ? { Authorization: `Bearer ${token}` } : {}; } }), [auth]);
  const chat = useChat({ transport: chatTransport });
  const {text:welcomeMessage,animation:welcomeAnimation,selectionChanged:selectWelcome,start:freezeWelcome,reset:resetWelcome}=useConversationWelcome(modeId,templateId,chat.messages.length>0);
  useEffect(()=>{
    if(auth.loading)return;const id=auth.user?.id||null;if(workspaceUser.current===id)return;workspaceUser.current=id;
    queueMicrotask(()=>{void chat.stop();chat.setMessages([]);autoWorkflow.clear();activeConversation.current=null;savedMessageIds.current.clear();storedAssistantIds.current.clear();setHistory([]);setCustomTemplates([]);});
  },[auth.loading,auth.user?.id,chat,autoWorkflow]);

  useEffect(() => {
    if (auth.loading) return;
    let active = true;
    if (!auth.configured || !auth.user) {
      queueMicrotask(() => {
        setModeId(localStorage.getItem("shiftnote-mode") || "nurse"); setTemplateId(localStorage.getItem("shiftnote-template") || CUSTOM_TEMPLATE_ID); setThemeState((localStorage.getItem("shiftnote-theme") as Theme) || "system"); setCompactState(localStorage.getItem("shiftnote-compact") === "true"); setPrimaryColorState(localStorage.getItem("shiftnote-primary-color") || "#176b4c");
        // Keep legacy local data untouched, but never expose another account's clinical
        // records while logged out. Authenticated records load through user-scoped RLS.
        setHistory([]);setCustomTemplates([]);
        setWorkspaceLoaded(true);
      });
      return;
    }
    queueMicrotask(() => setWorkspaceLoaded(false));
    void loadWorkspace(requireSupabase(), auth.user.id).then((snapshot) => {
      if (!active) return;
      const preferences = snapshot.preferences;
      setModeId(preferences?.last_selected_mode || auth.profile?.default_mode || "nurse"); setTemplateId(preferences?.last_selected_template || CUSTOM_TEMPLATE_ID); setThemeState(preferences?.theme || "system"); setCompactState(preferences?.compact_mode || false); setPrimaryColorState(preferences?.primary_color || "#176b4c");  setHistory(snapshot.history); setWorkspaceLoaded(true);
    }).catch(() => { reportPersistenceError(); if (active) setWorkspaceLoaded(true); });
    void loadCustomTemplates(requireSupabase(), auth.user.id).then(templates => { if (active) setCustomTemplates(templates); }).catch(reportPersistenceError);
    return () => { active = false; };
  }, [auth.configured, auth.loading, auth.profile?.default_mode, auth.user]);

  useEffect(() => {
    if (!subscription.access) return;
    queueMicrotask(() => setHistoryReadOnly(subscription.access?.state !== "activeSubscription"));
  }, [subscription.access]);
  useEffect(() => {
    localStorage.setItem("shiftnote-mode", modeId); localStorage.setItem("shiftnote-template", templateId); localStorage.setItem("shiftnote-theme", theme); localStorage.setItem("shiftnote-compact", String(compact)); localStorage.setItem("shiftnote-primary-color", primaryColor);
    const root = document.documentElement; const isDark = theme === "dark" || (theme === "system" && window.matchMedia("(prefers-color-scheme: dark)").matches); root.classList.toggle("dark", isDark); root.dataset.compact = String(compact); root.style.setProperty("--primary", primaryColor);
    if (!workspaceLoaded || !auth.configured || !auth.user) return;
    const timeout = window.setTimeout(() => { void savePreferences(requireSupabase(), auth.user!.id, { last_selected_mode: modeId, last_selected_template: templateId, theme, compact_mode: compact, primary_color: primaryColor }).catch(reportPersistenceError); }, 350);
    return () => window.clearTimeout(timeout);
  }, [auth.configured, auth.user, compact, modeId, primaryColor, templateId, theme, workspaceLoaded]);

  const resolveTemplate=useCallback((id:string):ClinicalTemplate=>{const custom=customTemplates.find(item=>item.id===id);return custom?{id:custom.id,name:custom.name,modeIds:[custom.modeId],description:custom.description,icon:'FileText',examples:[]}:getTemplate(id);},[customTemplates]);
  const mode = getMode(modeId); const template = resolveTemplate(templateId);
  const setMode = useCallback((id: string) => { selectWelcome();setModeId(id); if (!resolveTemplate(templateId).modeIds.includes(id)) setTemplateId(CUSTOM_TEMPLATE_ID); }, [templateId,selectWelcome,resolveTemplate]);
  const setTemplate = useCallback((id: string) => { selectWelcome();setTemplateId(id); const selectedModeId = resolveTemplate(id).modeIds[0]; setRecentTemplateIds((current) => ({ ...current, [selectedModeId]: [id, ...(current[selectedModeId] || []).filter((item) => item !== id)].slice(0, 5) })); }, [selectWelcome,resolveTemplate]);
  const sendMessage = useCallback((text: string, files?: FileList) => {
    freezeWelcome();
    const selected = resolveTemplate(templateId); const selectedModeId = selected.modeIds[0]; setRecentTemplateIds((current) => ({ ...current, [selectedModeId]: [templateId, ...(current[selectedModeId] || []).filter((item) => item !== templateId)].slice(0, 5) }));
    if (auth.user) {
      const conversationId = activeConversation.current || crypto.randomUUID();
      const isNew = !activeConversation.current; activeConversation.current = conversationId;
      void (async () => {
        if (isNew) await createConversation(requireSupabase(), auth.user!.id, conversationId, selected.name, modeId, templateId);
        await createMessage(requireSupabase(), auth.user!.id, conversationId, "user", text || "Attachment submitted");
      })().catch(reportPersistenceError);
    }
    void chat.sendMessage({ text, files }, { body: { modeId, templateId } });
  }, [auth.user, chat, modeId, templateId,freezeWelcome,resolveTemplate]);
  const setTheme = useCallback((value: Theme) => setThemeState(value), []); const setCompact = useCallback((value: boolean) => setCompactState(value), []); const setPrimaryColor = useCallback((value: string) => setPrimaryColorState(value), []);

  const saveToHistory=useCallback((input:SavedNote)=>{
    if(historyReadOnly) return Promise.reject(new Error('History is read-only.'));
    const pending=saveOperations.current.get(input.id);if(pending)return pending;
    const note={...input,messageId:input.messageId||input.id,conversationId:input.conversationId||input.id};
    const task=(async()=>{
      try{
        if(!auth.user)throw new Error('Sign in to save documentation.');
        const ids=await persistNote(requireSupabase(),auth.user.id,note);
        if(workspaceUser.current!==auth.user.id)return;
        setHistory(items=>[{...note,...ids,id:ids.conversationId},...items.filter(item=>item.conversationId!==ids.conversationId)]);
        trackEvent('documentation_saved',{mode:note.modeId,template:note.templateId});notifyDashboardMetricsChanged();
      }catch{reportPersistenceError();throw new Error('Documentation was not saved. Please try again.');}
    })();
    saveOperations.current.set(input.id,task);
    void task.then(()=>saveOperations.current.delete(input.id),()=>saveOperations.current.delete(input.id));
    return task;
  },[auth.user,historyReadOnly]);
  useEffect(() => {
    if (chat.status !== "ready" || !auth.user || !activeConversation.current) return;
    const assistant = [...chat.messages].reverse().find(message => message.role === "assistant");
    const preview = uiMessageText(assistant);
    if (!assistant || !preview || storedAssistantIds.current.has(assistant.id)) return;
    const id = savedMessageIds.current.get(assistant.id) || crypto.randomUUID();
    savedMessageIds.current.set(assistant.id, id);
    storedAssistantIds.current.add(assistant.id);
    const now = new Date().toISOString();
    void saveToHistory({id, messageId:id, conversationId:activeConversation.current, title:template.name, favoriteName:template.name, preview, modeId, templateId, createdAt:now, lastUpdated:now})
      .then(() => trackEvent("ai_documentation_generated", {mode:modeId,template:templateId}))
      .catch(() => { storedAssistantIds.current.delete(assistant.id); });
  }, [auth.user, chat.status, chat.messages, modeId, templateId, template.name, saveToHistory]);

  const updateHistoryNote = useCallback((id: string, changes: Partial<Pick<SavedNote, "title" | "preview" | "attachments" | "pendingInformation">>, source: NoteVersion["source"] = "auto-save") => { if (historyReadOnly) return; setHistory((items) => items.map((item) => { if (item.id !== id) return item; const previewChanged = changes.preview !== undefined && changes.preview !== item.preview; const updated = { ...item, ...changes, versions: previewChanged ? [{ id: crypto.randomUUID(), preview: item.preview, savedAt: new Date().toISOString(), source }, ...(item.versions || [])].slice(0, 30) : item.versions, lastUpdated: new Date().toISOString() }; if (auth.user) void updateStoredNote(requireSupabase(), auth.user.id, updated).catch(reportPersistenceError); return updated; })); }, [auth.user, historyReadOnly]);
  const updateWithAI = useCallback(async (note: SavedNote, newInformation: string, operation: "update" | "summarize" = "update") => { const accessToken = await auth.accessToken(); const response = await fetch("/api/chat/update", { method: "POST", headers: { "Content-Type": "application/json", ...(accessToken ? { Authorization: `Bearer ${accessToken}` } : {}) }, body: JSON.stringify({ existingNote: note.preview, newInformation, modeId: note.modeId, templateId: note.templateId, operation }) }); if (!response.ok) { const payload = await response.json().catch(() => null) as { error?: string } | null; throw new Error(payload?.error || "Unable to update the documentation."); } return response.text(); }, [auth]);
  const updateHistoryWithAI = useCallback(async (id: string, newInformation: string, existingNote?: string) => { if (historyReadOnly) throw new Error("History is read-only because ShiftNote Pro access has expired."); const note = history.find((item) => item.id === id); if (!note) throw new Error("Saved documentation was not found."); const updated = await updateWithAI({ ...note, preview: existingNote || note.preview }, newInformation); updateHistoryNote(id, { preview: updated, pendingInformation: "" }, "ai"); return updated; }, [history, historyReadOnly, updateHistoryNote, updateWithAI]);
  const summarizeHistory = useCallback(async (id: string, existingNote?: string) => { if (historyReadOnly) throw new Error("History is read-only because ShiftNote Pro access has expired."); const note = history.find((item) => item.id === id); if (!note) throw new Error("Saved documentation was not found."); const updated = await updateWithAI({ ...note, preview: existingNote || note.preview }, "", "summarize"); updateHistoryNote(id, { preview: updated }, "ai"); return updated; }, [history, historyReadOnly, updateHistoryNote, updateWithAI]);
  const deleteHistory = useCallback((id: string) => { if (historyReadOnly) return; const note = history.find((item) => item.id === id); setHistory((items) => items.filter((item) => item.id !== id)); if (auth.user) void deleteConversation(requireSupabase(), auth.user.id, note?.conversationId || id).then(notifyDashboardMetricsChanged).catch(reportPersistenceError); }, [auth.user, history, historyReadOnly]);

  const value = useMemo<ProductContextValue & ProductExtensions>(() => ({ welcomeMessage:welcomeMessage,welcomeAnimation, mode, template, setMode, setTemplate, theme, setTheme, compact, setCompact, primaryColor, setPrimaryColor, recentTemplates: (recentTemplateIds[modeId] || []).map(resolveTemplate), history, historyReadOnly, customTemplates, saveToHistory, updateHistoryNote, updateHistoryWithAI, summarizeHistory, deleteHistory, messages: chat.messages, status: chat.status, error: chat.error, sendMessage, regenerate: () => void chat.regenerate({ body: { modeId, templateId } }), clearChat: (resetTemplate = true) => { resetWelcome(); chat.setMessages([]); activeConversation.current = null; storedAssistantIds.current.clear(); if (resetTemplate) setTemplateId(CUSTOM_TEMPLATE_ID); } }), [resolveTemplate,welcomeMessage,welcomeAnimation,resetWelcome,chat, compact, customTemplates, deleteHistory, history, historyReadOnly, mode, modeId, primaryColor, recentTemplateIds, saveToHistory, sendMessage, setCompact, setMode, setPrimaryColor, setTemplate, setTheme, summarizeHistory, template, templateId, theme, updateHistoryNote, updateHistoryWithAI]);
  const custom=customTemplates.find(item=>item.id===templateId);
  const selectedTemplate=custom?{id:custom.id,name:custom.name,modeIds:[custom.modeId],description:custom.description,icon:'FileText',examples:[]}:value.template;
  const templateRequest=async(body:unknown)=>{
    const token=await auth.accessToken();const response=await fetch('/api/documentation/templates',{method:'POST',headers:{'Content-Type':'application/json',...(token?{Authorization:`Bearer ${token}`}:{})},body:JSON.stringify(body)});
    const result=await response.json() as {error?:string};if(!response.ok)throw new Error(result.error||'Unable to prepare reusable template.');return result;
  };
  const extended:ProductContextValue & ProductExtensions={...value,template:selectedTemplate,autoWorkflow,
    setMode:(id)=>{value.setMode(id);autoWorkflow.useTemplate();},
    clearChat:(reset)=>{value.clearChat(reset);autoWorkflow.clear();},
    createGenericTemplate:async(purposeId,existingId)=>{const template=await templateRequest({id:existingId||crypto.randomUUID(),definition:{version:1,purposeId},reviewed:true}) as CustomTemplate;setCustomTemplates(items=>[template,...items.filter(item=>item.id!==template.id)]);},
    saveCurrentDocumentation:(preview)=>{const assistant=[...chat.messages].reverse().find(message=>message.role==='assistant');if(!assistant)throw new Error('No documentation to save.');const id=savedMessageIds.current.get(assistant.id)||crypto.randomUUID();savedMessageIds.current.set(assistant.id,id);const now=new Date().toISOString();return saveToHistory({id,messageId:id,conversationId:activeConversation.current||id,title:selectedTemplate.name,favoriteName:selectedTemplate.name,preview,modeId,templateId,createdAt:now,lastUpdated:now});},
    setTemplate:(id,starter)=>{value.setTemplate(id,starter);autoWorkflow.select(id);},
    editDocumentation:(text,instructions,operation,selectedMode,selectedTemplate)=>updateWithAI({id:'temporary',title:'Temporary documentation',favoriteName:'',preview:text,modeId:selectedMode,templateId:selectedTemplate,createdAt:'',lastUpdated:''},instructions,operation),
  };
  return <ProductContext.Provider value={extended}>{children}</ProductContext.Provider>;
}
export function useProduct() { const context = useContext(ProductContext); if (!context) throw new Error("useProduct must be used within ProductProvider"); return context; }
