// Isolated browser regression. Pass --production to verify the public synthetic demo only.
import assert from 'node:assert/strict';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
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
if(!production)await new Promise(resolve=>server.listen(0,'localhost',resolve));
const origin=production?'https://www.shiftnote.care':'http://localhost:'+server.address().port;
let browser;
try {
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
  const context=await browser.newContext({viewport:{width:420,height:800},permissions:['microphone','clipboard-read','clipboard-write']});
  const requests=[],errors=[];
  await context.route('**/*',route=>{const url=new URL(route.request().url());if(url.origin!==origin){requests.push('external');return route.abort();}if(url.pathname.startsWith('/api/')){requests.push(url.pathname);return route.abort();}return route.continue();});
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));
  await page.goto(origin+'/enterprise');
  await page.getByRole('link',{name:'View Clinician Workspace Demo',exact:true}).click();
  await expect(page.getByRole('heading',{name:'ShiftNote Clinician Workspace',exact:true})).toBeVisible();
  const started=Date.now();
  await expect(page.getByText('Opening your workspace…',{exact:true})).toBeVisible();
  await expect(page.getByRole('textbox',{name:'Message ShiftNote'})).toBeVisible();
  assert.ok(Date.now()-started>=850,'Transition must remain visible for about one second');
  await expect(page.getByLabel('Attach files')).toHaveCount(0);
  await page.getByLabel('Open navigation').click();
  const nav=page.locator('nav');assert.deepEqual(await nav.getByRole('button').allTextContents(),['AI Copilot','Modes','Templates','History']);
  await page.getByRole('button',{name:'Dark mode',exact:true}).click();
  await expect(page.locator('[data-clinician-mode]')).toHaveAttribute('data-theme','dark');
  await page.getByRole('button',{name:'Light mode',exact:true}).click();
  await expect(page.locator('[data-clinician-mode]')).toHaveAttribute('data-theme','light');
  await nav.getByRole('button',{name:'Modes',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Choose Mode'})).toBeVisible();
  await page.getByRole('button',{name:'Nurse',exact:true}).click();
  await page.getByLabel('Open navigation').click();await page.getByRole('button',{name:'Templates',exact:true}).click();
  await page.getByRole('button',{name:'Pain Assessment',exact:true}).click();
  await expect(page.getByRole('heading',{name:'Start your Pain Assessment'})).toBeVisible();
  await page.getByRole('textbox',{name:'Message ShiftNote'}).fill('Synthetic documentation for a fictional patient.');
  await page.getByLabel('Send message',{exact:true}).click();
  await expect(page.getByRole('button',{name:'Send to EHR',exact:true})).toBeVisible();
  const actions=page.getByText('Documentation actions',{exact:true}).locator('..');
  assert.deepEqual(await actions.getByRole('button').allTextContents(),['Copy','Save','Template','Edit','Regenerate','Summarize','Send to EHR']);
  await actions.getByRole('button',{name:'Save',exact:true}).click();await expect(actions.getByRole('button',{name:'Already saved',exact:true})).toBeVisible();
  await actions.getByRole('button',{name:'Send to EHR',exact:true}).click();await expect(page.getByText('EHR connection required to send documentation.',{exact:true})).toBeVisible();await page.getByLabel('Dismiss EHR message').click();
  await actions.getByRole('button',{name:'Summarize',exact:true}).click();await expect(actions.getByRole('button',{name:'Send to EHR',exact:true})).toBeVisible();
  await page.getByLabel('Open navigation').click();await page.getByRole('button',{name:'History',exact:true}).click();
  await page.getByRole('button',{name:'Open / Edit',exact:true}).first().click();
  const historyActions=page.getByRole('button',{name:'Delete',exact:true}).locator('..');
  assert.deepEqual(await historyActions.getByRole('button').allTextContents(),['Copy','Save','Summarize','Duplicate','Delete','Send to EHR']);
  await expect(page.getByText('Attach',{exact:true})).toHaveCount(0);
  await historyActions.getByRole('button',{name:'Summarize',exact:true}).click();
  await expect(page.locator('textarea').first()).toHaveValue(/Demonstration only/);
  await historyActions.getByRole('button',{name:'Duplicate',exact:true}).click();
  await historyActions.getByRole('button',{name:'Delete',exact:true}).click();await expect(page.getByRole('heading',{name:'History',exact:true})).toBeVisible();
  await page.getByLabel('Open navigation').click();await page.getByRole('button',{name:'AI Copilot',exact:true}).click();
  for(const [width,height] of [[375,667],[420,800],[1280,900]]){
    await page.setViewportSize({width,height});await expect(page.getByLabel('Send message',{exact:true})).toBeInViewport();
    const dimensions=await page.evaluate(()=>({height:innerHeight,scroll:document.documentElement.scrollHeight,width:innerWidth,scrollWidth:document.documentElement.scrollWidth}));
    assert.ok(dimensions.scroll<=dimensions.height+1);assert.ok(dimensions.scrollWidth<=dimensions.width+1);
  }
  await page.getByLabel('Start voice input').click();await expect(page.getByRole('button',{name:'Stop',exact:true})).toBeVisible();
  await expect(page.getByText('00:01',{exact:true})).toBeVisible({timeout:5000});
  await page.getByRole('button',{name:'Stop',exact:true}).click();await page.getByRole('button',{name:'Preview',exact:true}).click();
  await page.getByRole('button',{name:'Continue',exact:true}).click();await page.getByRole('button',{name:'Stop',exact:true}).click();
  await page.getByLabel('Send voice recording').click();await expect(page.getByText('Demo dictation: the fictional patient is alert and comfortable at rest.',{exact:true})).toBeVisible();
  assert.deepEqual(requests,[],'Demo must not contact AI, Supabase, advertising, or EHR endpoints');
  assert.deepEqual(errors,[]);
  console.log('PASS: transition, demo CTA, sidebar, themes, templates, actions, history, duplicate/delete, compact layouts, and shared voice record/preview/continue/send. No external or API requests.');
} finally {await browser?.close();if(server.listening)await new Promise(resolve=>server.close(resolve));}
