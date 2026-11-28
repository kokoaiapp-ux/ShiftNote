import React, { type ContextType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import assert from 'node:assert/strict';
import { ChatInterface } from '../components/floating-assistant/ChatInterface';
import { ProductContext } from '../components/product/ProductProvider';
import { getMode, getTemplate, CUSTOM_TEMPLATE_ID } from '../lib/product-data';
import { VoiceRequestContext } from '../components/product/VoiceRequestProvider';
import { FIRST_CONVERSATION_WELCOME } from '../lib/conversation-welcome';
import { PipShell } from '../components/floating-assistant/PipShell';

test('shared Copilot retains Professional Favorite/attachment defaults; only explicit Enterprise option changes actions',()=>{
  const noop=()=>{},unused=async()=>'';
  const value:NonNullable<ContextType<typeof ProductContext>>={
    mode:getMode('nurse'),template:getTemplate(CUSTOM_TEMPLATE_ID),history:[],favorites:[],customTemplates:[],recentTemplates:[],
    theme:'light',setTheme:noop,setMode:noop,setTemplate:noop,compact:false,setCompact:noop,primaryColor:'#176b4c',setPrimaryColor:noop,historyReadOnly:false,
    addFavorite:noop,deleteFavorite:noop,duplicateFavorite:noop,updateFavorite:noop,updateFavoriteWithAI:unused,
    saveToHistory:noop,updateHistoryNote:noop,updateHistoryWithAI:unused,summarizeHistory:unused,saveCustomTemplate:noop,deleteHistory:noop,
    messages:[],status:'ready',sendMessage:noop,regenerate:noop,clearChat:noop,
  };
  const render=(enterprise:boolean)=>renderToStaticMarkup(<ProductContext.Provider value={value}><VoiceRequestContext.Provider value={async()=>Response.json({text:'synthetic'})}><ChatInterface floating messages={[{id:'synthetic',role:'assistant',parts:[{type:'text',text:'Synthetic documentation.'}]}]} status="ready" onSend={()=>{}} {...(enterprise?{onSendToEhr:()=>{}}:{})} /></VoiceRequestContext.Provider></ProductContext.Provider>);
  const professional=render(false),enterprise=render(true);
  assert.match(professional,/>Favorite</);assert.match(professional,/aria-label="Attach files"/);assert.doesNotMatch(professional,/>Send to EHR</);
  assert.doesNotMatch(enterprise,/>Favorite</);assert.doesNotMatch(enterprise,/aria-label="Attach files"/);assert.match(enterprise,/>Send to EHR</);
  for(const label of ['Copy','Save','Template','Edit','Regenerate','Summarize']){assert.ok(professional.includes('>'+label+'<'));assert.ok(enterprise.includes('>'+label+'<'));}
  assert.equal(professional.match(/<header[^>]*>/)?.[0],enterprise.match(/<header[^>]*>/)?.[0]);
  assert.equal(professional.match(/<form[^>]*>/)?.[0],enterprise.match(/<form[^>]*>/)?.[0]);
  assert.equal(professional.match(/<textarea[^>]*>/)?.[0],enterprise.match(/<textarea[^>]*>/)?.[0]);
  const renderShell=(enterprise:boolean)=>renderToStaticMarkup(<ProductContext.Provider value={value}><PipShell {...(enterprise?{enterprise:{themeSwitch:<button>Dark mode</button>,sendToEhr:()=>{}}}:{})}><p>Shared chat</p></PipShell></ProductContext.Provider>);
  const professionalShell=renderShell(false),enterpriseShell=renderShell(true);
  assert.doesNotMatch(professionalShell,/data-enterprise-|<aside/);
  assert.match(professionalShell,/truncate font-medium text-xs/);assert.match(professionalShell,/text-\[10px\]/);
  assert.match(enterpriseShell,/data-enterprise-shell/);assert.match(enterpriseShell,/data-enterprise-sidebar/);
  assert.match(enterpriseShell,/truncate font-medium text-sm/);
  assert.doesNotMatch(enterpriseShell,/>Dashboard<|>Favorites<|>Settings<|Open ShiftNote assistant/);
  for(const enterprise of [false,true])for(const floating of [false,true]){
    const greeting=renderToStaticMarkup(<ProductContext.Provider value={{...value,welcomeMessage:FIRST_CONVERSATION_WELCOME}}><VoiceRequestContext.Provider value={async()=>Response.json({})}><ChatInterface floating={floating} messages={[]} status="ready" onSend={()=>{}} {...(enterprise?{onSendToEhr:()=>{}}:{})}/></VoiceRequestContext.Provider></ProductContext.Provider>);
    assert.equal((greeting.match(/data-conversation-welcome/g)||[]).length,1);
    assert.match(greeting,/your AI Clinical Documentation Copilot/);
    assert.doesNotMatch(greeting,/Start your Custom Documentation|Documentation actions|>Send to EHR</);
  }
});
