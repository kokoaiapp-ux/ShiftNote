// Isolated UI regression with test-only API fixtures. --production exercises real demo AI with fictional input.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { mkdir, readFile } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { chromium, expect } from '@playwright/test';
import { default as worker } from '../dist/server/index.js';
const root=resolve('dist/client');
const types={'.js':'text/javascript','.css':'text/css','.woff2':'font/woff2','.svg':'image/svg+xml','.png':'image/png'};
async function asset(url){const file=resolve(root,'.'+decodeURIComponent(new URL(url).pathname));if(!file.startsWith(root+sep))return new Response('',{status:404});try{return new Response(await readFile(file),{headers:{'Content-Type':types[extname(file)]||'application/octet-stream'}});}catch{return new Response('',{status:404});}}
const server=createServer(async(req,res)=>{
  try {
    const url='http://localhost:'+server.address().port+req.url;
    let response=await asset(url);
    if(response.status===404){const chunks=[];for await(const chunk of req)chunks.push(chunk);response=await worker.fetch(new Request(url,{method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),{ASSETS:{fetch:request=>asset(request.url)}},{waitUntil(){},passThroughOnException(){}});}
    res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));
  }catch{res.writeHead(500);res.end('Test server error');}
});
const production=process.argv.includes('--production');
const liveAi=production&&!process.argv.includes('--fixtures');
if(!production)await new Promise(resolve=>server.listen(0,'localhost',resolve));
const origin=production?'https://www.shiftnote.care':'http://localhost:'+server.address().port;
let browser;
try {
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream',...(process.env.DEMO_TEST_AUDIO?['--use-file-for-fake-audio-capture='+process.env.DEMO_TEST_AUDIO]:[])]});
  const context=await browser.newContext({viewport:{width:420,height:800},permissions:['microphone','clipboard-read','clipboard-write']});
  const requests=[],errors=[],demoCalls=[];
  const fixture='Fictional patient reports right knee pain rated 6/10 at 14:00. Repositioning provided. Pain decreased to 3/10 at 14:30.';
  await context.route('**/*',async route=>{
    const url=new URL(route.request().url());if(url.origin!==origin){requests.push('external');return route.abort();}
    if(url.pathname.startsWith('/api/enterprise/clinician-demo/')){
      demoCalls.push(url.pathname);
      if(liveAi)return route.continue();
      if(url.pathname.endsWith('/chat'))assert.doesNotMatch(route.request().postData()||'',/Hello! I'm ShiftNote|Let's create your|Let's prepare your/,'Welcome must not be sent to AI');
      const operation=url.pathname.split('/').at(-1);
      if(operation==='session')return route.fulfill({json:{expiresAt:new Date(Date.now()+3600000).toISOString()}});
      if(operation==='transcribe')return route.fulfill({json:{text:'Fictional patient reports right knee pain.'}});
      if(operation==='update')return route.fulfill({body:fixture,contentType:'text/plain'});
      if(operation==='chat')return route.fulfill({contentType:'text/event-stream',headers:{'x-vercel-ai-ui-message-stream':'v1'},body:[{type:'start',messageId:crypto.randomUUID()},{type:'start-step'},{type:'text-start',id:'text'},{type:'text-delta',id:'text',delta:fixture},{type:'text-end',id:'text'},{type:'finish-step'},{type:'finish'}].map(v=>'data: '+JSON.stringify(v)+'\n\n').join('')+'data: [DONE]\n\n'});
    }
    if(url.pathname.startsWith('/api/')){requests.push(url.pathname);return route.abort();}return route.continue();
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  const openNavigation=async()=>{const button=page.getByLabel('Open navigation');if(await button.isVisible())await button.click();};
  await page.addInitScript(()=>{
    window.welcomeSamples=[];
    new MutationObserver(()=>{
      const text=document.querySelector('[data-conversation-welcome]')?.textContent;
      if(text&&window.welcomeSamples.at(-1)!==text)window.welcomeSamples.push(text);
    }).observe(document,{childList:true,subtree:true,characterData:true});
  });
  page.on('dialog',async dialog=>{await dialog.dismiss();throw new Error('Native confirmation dialogs must not be used.');});
  const demoSent='Demo: Documentation submission simulated successfully. Nothing was sent to an EHR.';
  const confirmSend=async()=>{
    const confirmation=page.getByRole('dialog',{name:'Send to EHR',exact:true});
    await expect(confirmation).toBeVisible();await expect(confirmation).toContainText('Fictional patient DEMO-001');
    await confirmation.getByRole('button',{name:'Confirm & Send',exact:true}).click();
    await expect(confirmation.getByRole('button',{name:'Sending to EHR…',exact:true})).toBeDisabled();
    await expect(page.getByText(demoSent,{exact:true})).toBeVisible();await expect(confirmation).toHaveCount(0);
    await expect(page.getByRole('button',{name:'Demo: Sent',exact:true})).toBeDisabled();
    await page.getByLabel('Dismiss EHR message').click();
  };
  page.on('response',response=>{if(response.url().includes('/api/enterprise/clinician-demo/'))console.log('Demo API:',new URL(response.url()).pathname.split('/').at(-1),response.status());});
  await page.goto(origin+'/enterprise');
  const started=Date.now();
  await page.getByRole('link',{name:'View Clinician Workspace Demo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'ShiftNote Clinician Workspace',exact:true})).toBeVisible();
  await expect(page.getByText('Opening your workspace…',{exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Message ShiftNote'})).toBeVisible();
  assert.ok(Date.now()-started>=3000,'Workspace must wait at least three seconds');
  const welcome=page.locator('[data-conversation-welcome]');
  await expect(welcome).toHaveCount(1);await expect(welcome).toContainText("Hello! I'm ShiftNote, your AI Clinical Documentation Copilot.");
  const firstGreeting="Hello! I'm ShiftNote, your AI Clinical Documentation Copilot. Describe your clinical facts by speaking or typing, and I'll help you create your documentation.";
  await expect(welcome).toHaveText(firstGreeting);
  const samples=await page.evaluate(()=>window.welcomeSamples);
  assert.ok(samples.some(value=>value.trim().split(/\s+/).length<10),'Initial greeting must visibly reveal words');
  for(const value of samples)assert.ok(firstGreeting.startsWith(value),'Animation must preserve exact message content');
  await expect(page.getByText('Documentation actions',{exact:true})).toHaveCount(0);
  await expect(page.getByLabel('Attach files')).toHaveCount(0);
  await openNavigation();
  const nav=page.locator('nav');assert.deepEqual(await nav.getByRole('button').allTextContents(),['AI Copilot','Modes','Templates','History']);
  await page.getByRole('button',{name:'Dark mode',exact:true}).click();
  await expect(page.locator('[data-clinician-mode]')).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'Light mode',exact:true}).click();
  await expect(page.locator('[data-clinician-mode]')).toHaveAttribute('data-theme','light');
  await expect(welcome).toHaveText(firstGreeting);
  await nav.getByRole('button',{name:'Modes',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Choose Mode'})).toBeVisible();
  await page.getByRole('button',{name:'Nurse',exact:true}).click();
  await openNavigation();await page.getByRole('button',{name:'Templates',exact:true}).click();
  await page.getByRole('button',{name:'Pain Assessment',exact:true}).click();
  await expect(welcome).toHaveCount(1);await expect(welcome).toContainText("Let's create your pain assessment.");
  await page.getByRole('textbox',{name:'Message ShiftNote'}).fill('Fictional patient: right knee pain 6/10 at 14:00. Repositioned. Pain 3/10 at 14:30. Document only these facts.');
  assert.equal(await welcome.textContent(),"Let's create your pain assessment. Describe the patient's condition and relevant clinical findings by speaking or typing.",'Typing immediately completes the welcome');
  await page.getByLabel('Send message',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Send to EHR',exact:true})).toBeVisible({timeout:60000});
  const actions=page.getByText('Documentation actions',{exact:true}).locator('..');
  assert.deepEqual(await actions.getByRole('button').allTextContents(),['Copy','Save','Template','Edit','Regenerate','Summarize','Send to EHR']);
  for(let i=0;i<3;i++)await actions.getByRole('button',{name:/^Save(d)?$/}).click();
  await expect(actions.getByRole('button',{name:'Saved',exact:true})).toBeVisible();
  await actions.getByRole('button',{name:'Send to EHR',exact:true}).click();
  for(const width of [320,600,1024,1440]){
    await page.setViewportSize({width,height:800});
    await expect(page.getByRole('dialog',{name:'Send to EHR'})).toBeInViewport();
    await expect(page.getByRole('dialog').getByRole('button',{name:'Confirm & Send',exact:true})).toBeInViewport();
  }
  await page.setViewportSize({width:420,height:800});
  await page.getByRole('dialog').getByRole('button',{name:'Cancel',exact:true}).click();
  await expect(page.getByText(demoSent,{exact:true})).toHaveCount(0);
  await expect(actions.getByRole('button',{name:'Send to EHR',exact:true})).toBeEnabled();
  await actions.getByRole('button',{name:'Send to EHR',exact:true}).click();await confirmSend();
  await actions.getByRole('button',{name:/^Save(d)?$/}).click();
  const regenerateResponse=page.waitForResponse(r=>r.url().endsWith('/clinician-demo/chat'),{timeout:60000});
  await actions.getByRole('button',{name:'Regenerate',exact:true}).click();await (await regenerateResponse).finished();
  await expect(actions.getByRole('button',{name:'Regenerate',exact:true})).toBeEnabled({timeout:60000});
  const summaryResponse=page.waitForResponse(r=>r.url().endsWith('/clinician-demo/chat'));
  await actions.getByRole('button',{name:'Summarize',exact:true}).click();const summary=await summaryResponse;assert.equal(summary.status(),200);await summary.finished();
  await expect(page.getByRole('button',{name:'Summarize',exact:true})).toBeEnabled({timeout:60000});
  const responseText=await page.locator('[data-conversation-welcome]').locator('..').textContent();
  await page.getByLabel('Open navigation').click();await page.getByRole('button',{name:'Templates',exact:true}).click();
  await page.getByRole('button',{name:'Admission Report',exact:true}).click();
  await expect(welcome).toContainText("Let's create your pain assessment.");
  assert.equal(await welcome.locator('..').textContent(),responseText,'Selecting another template must not reset an active conversation');
  await openNavigation();await page.getByRole('button',{name:'History',exact:true}).click();
  await expect(page.getByRole('button',{name:'Open / Edit',exact:true})).toHaveCount(1);
  await expect(page.locator('[data-conversation-welcome]')).toHaveCount(0);
  await page.getByRole('button',{name:'Open / Edit',exact:true}).first().click();
  const historyActions=page.getByRole('button',{name:'Delete',exact:true}).locator('..');
  assert.deepEqual(await historyActions.getByRole('button').allTextContents(),['Copy','Save','Summarize','Duplicate','Delete','Demo: Sent']);
  await expect(page.getByText('Attach',{exact:true})).toHaveCount(0);
  const historyResponse=page.waitForResponse(r=>r.url().endsWith('/clinician-demo/update'),{timeout:60000});
  await historyActions.getByRole('button',{name:'Summarize',exact:true}).click();
  const historySummary=await historyResponse;assert.equal(historySummary.status(),200);const summaryText=await historySummary.text();assert.match(summaryText,/knee/i);
  await expect(page.locator('textarea').first()).toHaveValue(summaryText,{timeout:60000});
  await page.locator('textarea').first().fill(summaryText+' Fictional reassessment completed.');
  await historyActions.getByRole('button',{name:'Save',exact:true}).click();
  await expect(historyActions.getByRole('button',{name:'Demo: Sent',exact:true})).toBeDisabled();
  await expect(page.getByText('Edited locally since submission; EHR version unchanged.',{exact:true})).toBeVisible();
  await historyActions.getByRole('button',{name:'Duplicate',exact:true}).click();
  await historyActions.getByRole('button',{name:'Delete',exact:true}).click();await expect(page.getByRole('heading',{name:'History',exact:true})).toBeVisible();
  await expect(page.getByRole('button',{name:'Open / Edit',exact:true})).toHaveCount(1);
  await page.getByRole('button',{name:'Open / Edit',exact:true}).click();
  await openNavigation();await page.getByRole('button',{name:'Dark mode',exact:true}).click();
  // Selecting History closes the compact drawer without changing the active note.
  await page.getByRole('navigation').getByRole('button',{name:'History',exact:true}).click();
  const latestEdit='Fictional patient died today at 17:00. Fictional clinician notified.';
  await page.locator('textarea').first().fill(latestEdit);
  await page.getByRole('button',{name:'Send to EHR',exact:true}).click();await confirmSend();
  await page.getByRole('button',{name:'Save',exact:true}).click();
  await expect(page.locator('textarea').first()).toHaveValue(latestEdit);
  await openNavigation();await page.getByRole('button',{name:'AI Copilot',exact:true}).click();
  const composer=page.getByRole('textbox',{name:'Message ShiftNote'});
  await composer.fill('Unsent fictional draft retained through resizing.');
  const originalComposer=await composer.elementHandle();
  const sessionCount=demoCalls.filter(path=>path.endsWith('/session')).length;
  for(const [width,height] of [[1920,1080],[1440,900],[1024,768],[768,800],[600,800],[400,800],[320,667]]){
    await page.setViewportSize({width,height});await expect(page.getByLabel('Send message',{exact:true})).toBeInViewport();
    await expect(composer).toHaveValue('Unsent fictional draft retained through resizing.');
    assert.equal(await originalComposer.evaluate(node=>node===document.querySelector('textarea[aria-label="Message ShiftNote"]')),true,'Resize must not remount composer');
    await expect(page.locator('[data-enterprise-sidebar]')).toBeVisible({visible:width>=1024});
    await expect(page.getByLabel('Open navigation')).toBeVisible({visible:width<1024});
    if(width>=1024){assert.equal(await page.locator('[data-enterprise-sidebar]').evaluate(node=>node.getBoundingClientRect().width),256);await expect(page.locator('[data-enterprise-brand]')).toBeVisible();}
    await expect(page.getByLabel('Open ShiftNote assistant')).toHaveCount(0);
    for(const label of ['Dashboard','Favorites','Settings'])await expect(nav.getByRole('button',{name:label,exact:true})).toHaveCount(0);
    await expect(page.getByText('Current Template:',{exact:true}).locator('..')).toContainText('Admission Report');
    await expect(page.getByRole('button',{name:'Send to EHR',exact:true})).toBeVisible();
    const dimensions=await page.evaluate(()=>({height:innerHeight,scroll:document.documentElement.scrollHeight,width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
    assert.ok(dimensions.scroll<=dimensions.height+1);assert.ok(dimensions.scrollWidth<=dimensions.width+1);
  }
  await expect(welcome).toHaveCount(1);await expect(welcome).toContainText("Let's create your pain assessment.");
  const labels=await page.getByText('AI Copilot',{exact:true}).evaluateAll(nodes=>nodes.filter(n=>n.getBoundingClientRect().width>0).map(n=>({size:getComputedStyle(n).fontSize,weight:getComputedStyle(n).fontWeight})));
  assert.ok(labels.some(s=>s.size==='14px'&&s.weight==='500'));
  const modeLabel=page.locator('span').filter({hasText:/^Nurse$/});
  assert.equal(await modeLabel.evaluate(node=>getComputedStyle(node).fontSize),'14px');
  assert.equal(demoCalls.filter(path=>path.endsWith('/session')).length,sessionCount,'Resize cannot replay entry or create a new session');
  await mkdir('outputs',{recursive:true});
  await page.screenshot({path:'outputs/enterprise-responsive-compact.png'});
  await composer.fill('');await page.setViewportSize({width:1280,height:900});
  await page.screenshot({path:'outputs/enterprise-responsive-desktop.png'});
  const beforeNew=demoCalls.length;
  await page.getByRole('button',{name:'New Conversation',exact:true}).click();
  await expect(welcome).toHaveCount(1);await expect(welcome).toContainText("Let's prepare your admission report.");
  await expect(page.getByText('Documentation actions',{exact:true})).toHaveCount(0);assert.equal(demoCalls.length,beforeNew);
  await page.getByLabel('Start voice input').click();await expect(page.getByRole('button',{name:'Stop',exact:true})).toBeVisible();
  assert.equal(await welcome.textContent(),"Let's prepare your admission report. Describe the patient's condition and relevant clinical findings by speaking or typing.",'Starting recording completes the starter');
  await expect(page.getByText(liveAi?'00:06':'00:01',{exact:true})).toBeVisible({timeout:10000});
  for(const width of [320,1440,600]){await page.setViewportSize({width,height:800});await expect(page.getByRole('button',{name:'Stop',exact:true})).toBeVisible();}
  await page.getByRole('button',{name:'Stop',exact:true}).click();await page.getByRole('button',{name:'Preview',exact:true}).click();
  await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Stop',exact:true}).click();
  const transcriptResponse=page.waitForResponse(r=>r.url().endsWith('/clinician-demo/transcribe'),{timeout:60000});
  await page.getByLabel('Send voice recording').click();const transcript=await transcriptResponse;assert.equal(transcript.status(),200);assert.match((await transcript.json()).text,/fictional|knee|pain/i);
  await expect(page.getByRole('button',{name:'Send to EHR',exact:true})).toBeVisible({timeout:60000});
  await page.getByLabel('Open navigation').click();await page.getByRole('button',{name:'History',exact:true}).click();
  await expect(page.getByRole('button',{name:'Open / Edit',exact:true})).toHaveCount(2,'A new conversation creates a new independent document');
  assert.deepEqual(requests,[],'Demo must only contact its isolated AI API, never SMART, other Enterprise APIs, advertising, or EHR endpoints');
  for(const operation of ['session','chat','update','transcribe'])assert.ok(demoCalls.some(p=>p.endsWith('/'+operation)));
  assert.deepEqual(errors,[]);
  if(!liveAi){
    await page.setViewportSize({width:1280,height:900});
    await page.route('**/api/enterprise/clinician-demo/session',route=>route.fulfill({status:503,json:{error:'Unavailable'}}));
    await page.reload();await expect(page.getByRole('button',{name:'Try again',exact:true})).toBeVisible();
    await page.route('**/api/enterprise/clinician-demo/session',async route=>{await new Promise(resolve=>setTimeout(resolve,3500));await route.fulfill({json:{expiresAt:new Date(Date.now()+3600000).toISOString()}});});
    const retryStarted=Date.now();await page.getByRole('button',{name:'Try again',exact:true}).click();
    await expect(page.getByRole('textbox',{name:'Message ShiftNote'})).toBeVisible();
    assert.ok(Date.now()-retryStarted>=3500,'Entry screen must wait for slow workspace context');
    await expect(page.locator('[data-conversation-welcome]')).toHaveCount(1);
    await page.emulateMedia({reducedMotion:'reduce'});
    await page.getByRole('button',{name:'New Conversation',exact:true}).click();
    const shortGreeting="Let's create your documentation. Describe the clinical facts by speaking or typing.";
    assert.equal(await welcome.textContent(),shortGreeting,'Reduced motion shows the full message immediately');
    await page.emulateMedia({reducedMotion:'no-preference'});
    assert.equal(await welcome.textContent(),shortGreeting,'Disabling reduced motion must not replay a completed greeting');
    await openNavigation();await page.getByRole('button',{name:'History',exact:true}).click();
    await openNavigation();await page.getByRole('button',{name:'AI Copilot',exact:true}).click();
    assert.equal(await welcome.textContent(),shortGreeting,'Returning from History must not replay a completed greeting');
    await page.getByRole('button',{name:'New Conversation',exact:true}).click();
    assert.notEqual(await welcome.textContent(),shortGreeting,'A new conversation animates even when the starter text is unchanged');
    await page.getByRole('textbox',{name:'Message ShiftNote'}).fill('Fictional facts');
    assert.equal(await welcome.textContent(),shortGreeting);
    const host=await context.newPage();host.on('pageerror',error=>errors.push(error.message));await host.setViewportSize({width:1920,height:1000});
    await host.route(origin+'/__responsive-test-host',route=>route.fulfill({contentType:'text/html',body:'<!doctype html><html><body style="margin:0"><iframe title="Embedded workspace" src="'+origin+'/enterprise/clinician/demo" style="width:600px;height:800px;border:0"></iframe></body></html>'}));
    await host.goto(origin+'/__responsive-test-host');
    const frame=host.frameLocator('iframe');
    const embeddedComposer=frame.getByRole('textbox',{name:'Message ShiftNote'});
    await expect(embeddedComposer).toBeVisible();await embeddedComposer.fill('Fictional iframe draft');
    const embeddedNode=await embeddedComposer.elementHandle();
    for(const width of [600,1024,400,1440,320,1920,768]){
      await host.locator('iframe').evaluate((node,width)=>{node.style.width=width+'px';},width);
      await expect(frame.getByLabel('Open navigation')).toBeVisible({visible:width<1024});
      await expect(frame.locator('[data-enterprise-sidebar]')).toBeVisible({visible:width>=1024});
      await expect(embeddedComposer).toHaveValue('Fictional iframe draft');
      assert.equal(await embeddedNode.evaluate(node=>node===document.querySelector('textarea[aria-label="Message ShiftNote"]')),true);
      const dimensions=await embeddedComposer.evaluate(()=>({width:innerWidth,scroll:document.documentElement.scrollWidth}));
      assert.ok(dimensions.scroll<=dimensions.width+1);
    }
    await host.locator('iframe').evaluate(node=>{node.style.width='1440px';});
    await frame.locator('[data-clinician-mode]').evaluate(node=>{node.style.width='600px';});
    await expect(frame.getByLabel('Open navigation')).toBeVisible();
    await frame.locator('[data-clinician-mode]').evaluate(node=>{node.style.removeProperty('width');});
    await expect(frame.getByLabel('Open navigation')).not.toBeVisible();
    await host.close();
  }
  assert.deepEqual(errors,[]);assert.deepEqual(requests,[]);
  console.log('PASS: transition, demo CTA, themes, actions, history, voice, all seven widths, persistent drafts/recording, and iframe/container resizing. Only isolated demo API requests.');
} finally {await browser?.close();if(server.listening)await new Promise(resolve=>server.close(resolve));}
