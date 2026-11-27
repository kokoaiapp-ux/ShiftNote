import type { UIMessage } from 'ai';
import type { SavedNote, NoteVersion } from '@/components/product/ProductProvider';
import { CUSTOM_TEMPLATE_ID, modes, type CustomTemplate } from '@/lib/product-data';

export type ClinicianWorkspaceData = { modeId: string; templateId: string; messages: UIMessage[]; history: SavedNote[]; customTemplates: CustomTemplate[] };
export const emptyClinicianWorkspace = (): ClinicianWorkspaceData => ({modeId:'nurse',templateId:CUSTOM_TEMPLATE_ID,messages:[],history:[],customTemplates:[]});
export const demoNote = 'Demonstration only. The fictional patient is alert and comfortable at rest. Safety measures are in place. Continue documenting only observed findings and interventions.';
export const demoTranscript = 'Demo dictation: the fictional patient is alert and comfortable at rest.';
export type EhrSendResult = { sent: false; message: string };
// No vendor transport exists in this milestone. Never claim that a note was sent.
export function unavailableEhrSend(demo: boolean): EhrSendResult {
  return {sent:false,message:demo?'EHR connection required to send documentation.':'Sending documentation to the EHR is not enabled yet.'};
}
function record(value:unknown):Record<string,unknown> { if(!value||typeof value!=='object'||Array.isArray(value))throw new Error('Invalid workspace data.');return value as Record<string,unknown>; }
function text(value:unknown,max=24000):string { if(typeof value!=='string'||value.length>max)throw new Error('Invalid workspace data.');return value; }
function list(value:unknown,max:number):unknown[] { if(!Array.isArray(value)||value.length>max)throw new Error('Workspace capacity exceeded.');return value; }
export function parseClinicianWorkspace(value:unknown):ClinicianWorkspaceData {
  const data=record(value),modeId=text(data.modeId,80);
  if(!modes.some(mode=>mode.id===modeId))throw new Error('Invalid mode.');
  const messages=list(data.messages,100).map(value=>{
    const m=record(value);if(m.role!=='user'&&m.role!=='assistant')throw new Error('Invalid message role.');
    return {id:text(m.id,100),role:m.role,parts:list(m.parts,10).map(value=>{const part=record(value);if(part.type!=='text')throw new Error('Text messages required.');return {type:'text' as const,text:text(part.text)};})} satisfies UIMessage;
  });
  const history=list(data.history,100).map(value=>{
    const n=record(value);
    const versions=n.versions===undefined?[]:list(n.versions,30).map(value=>{const v=record(value);if(!['auto-save','manual','ai','restore'].includes(String(v.source)))throw new Error('Invalid version.');return {id:text(v.id,100),preview:text(v.preview),savedAt:text(v.savedAt,80),source:v.source as NoteVersion['source']};});
    return {id:text(n.id,100),title:text(n.title,200),favoriteName:text(n.favoriteName,200),preview:text(n.preview),modeId:text(n.modeId,80),templateId:text(n.templateId,100),createdAt:text(n.createdAt,80),lastUpdated:text(n.lastUpdated,80),pendingInformation:n.pendingInformation===undefined?'':text(n.pendingInformation),versions} satisfies SavedNote;
  });
  const customTemplates=list(data.customTemplates,50).map(value=>{const t=record(value);return {id:text(t.id,100),name:text(t.name,200),description:text(t.description,1000),content:text(t.content),modeId:text(t.modeId,80),createdAt:text(t.createdAt,80)};});
  return {modeId,templateId:text(data.templateId,100),messages,history,customTemplates};
}
