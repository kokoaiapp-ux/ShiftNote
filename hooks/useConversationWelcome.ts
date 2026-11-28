"use client";
import { useCallback, useEffect, useMemo, useState } from 'react';
import { conversationStarter, FIRST_CONVERSATION_WELCOME } from '@/lib/conversation-welcome';
import { createWelcomeAnimation } from '@/lib/welcome-animation';
// Presentation state only: never add this to useChat messages or persistence payloads.
export function useConversationWelcome(modeId:string,templateId:string,hasMessages:boolean,existing=false) {
  const [state,setState]=useState<'first'|'context'|{text:string}|null>(()=>existing?null:'first');
  const [generation,setGeneration]=useState(0);
  const text=state===null?undefined:state==='first'?FIRST_CONVERSATION_WELCOME:state==='context'?conversationStarter(modeId,templateId):state.text;
  const animation=useMemo(()=>text?createWelcomeAnimation(text,generation):undefined,[text,generation]);
  useEffect(()=>()=>animation?.dispose(),[animation]);
  const selectionChanged=useCallback(()=>{if(!hasMessages)setState('context');},[hasMessages]);
  const start=useCallback(()=>{animation?.complete();if(!hasMessages&&text)setState({text});},[animation,hasMessages,text]);
  const reset=useCallback(()=>{setState('context');setGeneration(value=>value+1);},[]);
  return {text,animation,selectionChanged,start,reset};
}
