"use client";
import { useCallback, useState } from 'react';
import { conversationStarter, FIRST_CONVERSATION_WELCOME } from '@/lib/conversation-welcome';
// Presentation state only: never add this to useChat messages or persistence payloads.
export function useConversationWelcome(modeId:string,templateId:string,hasMessages:boolean,existing=false) {
  const [state,setState]=useState<'first'|'context'|{text:string}|null>(()=>existing?null:'first');
  const text=state===null?undefined:state==='first'?FIRST_CONVERSATION_WELCOME:state==='context'?conversationStarter(modeId,templateId):state.text;
  const selectionChanged=useCallback(()=>{if(!hasMessages)setState('context');},[hasMessages]);
  const start=useCallback(()=>{if(!hasMessages&&text)setState({text});},[hasMessages,text]);
  const reset=useCallback(()=>setState('context'),[]);
  return {text,selectionChanged,start,reset};
}
