import type { SupabaseClient } from "@supabase/supabase-js";
import type { CustomTemplate } from "@/lib/product-data";
import type { Database, Tables } from "@/types/database";
import type { SavedNote } from "@/components/product/ProductProvider";

type Client = SupabaseClient<Database>;
export type WorkspaceSnapshot = {
  preferences: Tables<"user_preferences"> | null;
  history: SavedNote[];
};

function content(message: Tables<"messages">) { return message.edited_message || message.message; }
function noteFrom(conversation: Tables<"conversations">, message: Tables<"messages">, id = conversation.id): SavedNote {
  return { id, conversationId: conversation.id, messageId: message.id, title: conversation.title, favoriteName: conversation.title, preview: content(message), modeId: conversation.selected_mode, templateId: conversation.selected_template, createdAt: conversation.created_at, lastUpdated: message.updated_at };
}
function assertNoError(error: { message: string } | null) { if (error) throw new Error(error.message); }

export async function loadWorkspace(client: Client, userId: string): Promise<WorkspaceSnapshot> {
  const [preferencesResult, conversationsResult, messagesResult] = await Promise.all([
    client.from("user_preferences").select("*").eq("user_id", userId).maybeSingle(),
    client.from("conversations").select("*").eq("user_id", userId).order("updated_at", { ascending: false }),
    client.from("messages").select("*").eq("user_id", userId).order("created_at", { ascending: true }),
  ]);
  for (const result of [preferencesResult, conversationsResult, messagesResult]) assertNoError(result.error);
  const history = (conversationsResult.data || []).flatMap(conversation => {
    const assistant = [...(messagesResult.data || [])].reverse().find(message => message.conversation_id === conversation.id && message.role === "assistant");
    return assistant ? [noteFrom(conversation, assistant)] : [];
  });
  return { preferences: preferencesResult.data, history };
}

/** Loaded independently: missing variation infrastructure must never hide History. */
export async function loadCustomTemplates(client: Client, userId: string): Promise<CustomTemplate[]> {
  const templates = await client.from("custom_templates").select("*").eq("user_id", userId).order("updated_at", { ascending: false });
  assertNoError(templates.error);
  return (templates.data || []).map(template => ({ id: template.id, modeId: template.mode, name: template.template_name, description: template.description || "Custom documentation template", content: template.template_content, createdAt: template.created_at }));
}

export async function savePreferences(client: Client, userId: string, values: Database["public"]["Tables"]["user_preferences"]["Update"]) {
  const { error } = await client.from("user_preferences").upsert({ user_id: userId, ...values }); assertNoError(error);
}

export async function persistNote(client: Client, userId: string, note: SavedNote) {
  const conversationId = note.conversationId || note.id;
  const messageId = note.messageId || note.id;
  const { error: conversationError } = await client.from("conversations").upsert({ id: conversationId, user_id: userId, title: note.title, selected_mode: note.modeId, selected_template: note.templateId });
  assertNoError(conversationError);
  const { error: messageError } = await client.from("messages").upsert({ id: messageId, conversation_id: conversationId, user_id: userId, role: "assistant", message: note.preview, edited_message: null });
  assertNoError(messageError);
  return { conversationId, messageId };
}

export async function updateStoredNote(client: Client, userId: string, note: SavedNote) {
  if (!note.messageId) return persistNote(client, userId, note);
  const [{ error: messageError }, { error: conversationError }] = await Promise.all([
    client.from("messages").update({ edited_message: note.preview }).eq("id", note.messageId).eq("user_id", userId),
    client.from("conversations").update({ title: note.title }).eq("id", note.conversationId || note.id).eq("user_id", userId),
  ]);
  assertNoError(messageError); assertNoError(conversationError);
  return { conversationId: note.conversationId || note.id, messageId: note.messageId };
}

export async function deleteConversation(client: Client, userId: string, conversationId: string) { const { error } = await client.from("conversations").delete().eq("id", conversationId).eq("user_id", userId); assertNoError(error); }
export async function deleteSavedMessage(client:Client,userId:string,messageId:string){const {error}=await client.from('messages').delete().eq('id',messageId).eq('user_id',userId);assertNoError(error);}
export async function saveTemplateRecord(client: Client, userId: string, template: CustomTemplate) { const { error } = await client.from("custom_templates").upsert({ id: template.id, user_id: userId, mode: template.modeId, template_name: template.name, template_content: template.content, description: template.description }); assertNoError(error); }
export async function createConversation(client: Client, userId: string, id: string, title: string, mode: string, template: string) { const { error } = await client.from("conversations").insert({ id, user_id: userId, title: title.slice(0, 240) || "Clinical documentation", selected_mode: mode, selected_template: template }); assertNoError(error); }
export async function createMessage(client: Client, userId: string, conversationId: string, role: "user" | "assistant", message: string) { const { data, error } = await client.from("messages").insert({ conversation_id: conversationId, user_id: userId, role, message }).select("id").single(); assertNoError(error); return data!.id; }
