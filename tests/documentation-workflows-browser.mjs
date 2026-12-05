// Fictional, isolated UI fixtures. No Supabase, AI vendor, EHR or advertising traffic.
import assert from 'node:assert/strict';
import {createServer} from 'node:http';
import {readFile,mkdir} from 'node:fs/promises';
import {resolve,extname,sep} from 'node:path';
import {chromium,expect} from '@playwright/test';
import {autoTemplate,autoTemplates} from '../lib/auto-generate/catalog.ts';
import {modes} from '../lib/product-data.ts';
import worker from '../dist/server/index.js';
const root=resolve('dist/client'),types={'.js':'text/javascript','.css':'text/css','.svg':'image/svg+xml','.woff2':'font/woff2','.png':'image/png'};
async function asset(url){const file=resolve(root,'.'+decodeURIComponent(new URL(url).pathname));if(!file.startsWith(root+sep))return new Response('',{status:404});try{return new Response(await readFile(file),{headers:{'Content-Type':types[extname(file)]||'application/octet-stream'}});}catch{return new Response('',{status:404});}}
const server=createServer(async(req,res)=>{try{const url='http://localhost:'+server.address().port+req.url;let response=await asset(url);if(response.status===404){const chunks=[];for await(const chunk of req)chunks.push(chunk);response=await worker.fetch(new Request(url,{method:req.method,headers:req.headers,...(chunks.length?{body:Buffer.concat(chunks)}:{})}),{ASSETS:{fetch:r=>asset(r.url)}},{waitUntil(){},passThroughOnException(){}});}res.writeHead(response.status,Object.fromEntries(response.headers));res.end(Buffer.from(await response.arrayBuffer()));}catch{res.writeHead(500);res.end('Fixture server unavailable.');}});
await new Promise(resolve=>server.listen(0,'localhost',resolve));const origin='http://localhost:'+server.address().port;
let browser;
try{
  browser=await chromium.launch({channel:'msedge',headless:true,args:['--use-fake-ui-for-media-stream','--use-fake-device-for-media-stream']});
  const context=await browser.newContext({viewport:{width:1440,height:900},permissions:['microphone','clipboard-read','clipboard-write']});
  const calls=[],unexpected=[],errors=[],library=new Map();let sequence=0;
  const fixture='Fictional patient reports right knee pain rated 6/10 at 14:00. Repositioning provided. Pain decreased to 3/10 at 14:30.';
  await context.route('**/*',async route=>{
    const r=route.request(),url=new URL(r.url());if(url.origin!==origin){unexpected.push('external');return route.abort();}
    if(url.pathname.startsWith('/api/enterprise/clinician-demo/')){
      const operation=url.pathname.split('/').at(-1);calls.push(operation);
      if(operation==='session')return route.fulfill({json:{expiresAt:new Date(Date.now()+3600000).toISOString(),customTemplates:[...library.values()]}});
      if(operation==='transcribe')return route.fulfill({json:{text:'Fictional patient reports improved comfort.'}});
      const body=JSON.parse(r.postData()||'{}');
      if(operation==='templates'){
        assert.doesNotMatch(JSON.stringify(body),/Fictional patient|6\/10|14:00|right knee/,'Generic requests must not contain source notes');
        assert.notEqual(body.action,'initialize','Personal templates must never initialize variations');
        const purpose=autoTemplate(body.definition.purposeId);assert.equal(body.reviewed,true);
        const template={id:body.id,name:'Reusable '+purpose.name,description:'Generic reusable structure.',modeId:purpose.modeId,content:JSON.stringify(body.definition),createdAt:new Date().toISOString()};library.set(template.id,template);return route.fulfill({json:template});
      }
      if(operation==='update')return route.fulfill({body:(body.existingNote+(body.operation==='update'?' '+body.newInformation:'')).replace(/\s+/g,' '),contentType:'text/plain'});
      if(operation==='chat')return route.fulfill({contentType:'text/event-stream',headers:{'x-vercel-ai-ui-message-stream':'v1'},body:[{type:'start',messageId:'fictional-'+(++sequence)},{type:'start-step'},{type:'text-start',id:'text'},{type:'text-delta',id:'text',delta:fixture},{type:'text-end',id:'text'},{type:'finish-step'},{type:'finish'}].map(v=>'data: '+JSON.stringify(v)+'\n\n').join('')+'data: [DONE]\n\n'});
    }
    if(url.pathname.startsWith('/api/')){unexpected.push(url.pathname);return route.abort();}return route.continue();
  });
  const page=await context.newPage();page.on('pageerror',error=>errors.push(error.message));page.on('dialog',dialog=>dialog.type()==='beforeunload'?dialog.accept():dialog.dismiss());
  const navigate=async label=>{const opener=page.getByLabel('Open navigation');if(await opener.isVisible())await opener.click();await page.getByRole('button',{name:label,exact:true}).click();};
  const began=Date.now();await page.goto(origin+'/enterprise/clinician/demo');await expect(page.getByRole('textbox',{name:'Message ShiftNote'})).toBeVisible({timeout:20000});assert.ok(Date.now()-began>=2800);
  const switchCalls=calls.length;
  await page.getByRole('textbox',{name:'Message ShiftNote'}).fill('Fictional unsent facts');
  await page.getByRole('button',{name:'Switch Mode',exact:true}).click();
  await expect(page.getByRole('menuitemradio')).toHaveCount(12);
  await expect(page.getByRole('menuitemradio',{name:'Nurse',exact:true})).toHaveAttribute('aria-checked','true');
  await page.getByRole('menuitemradio',{name:'Physician',exact:true}).click();
  await expect(page.getByRole('menu',{name:'Clinical modes'})).toHaveCount(0);
  await expect(page.getByRole('textbox',{name:'Message ShiftNote'})).toHaveValue('Fictional unsent facts');
  await page.getByRole('button',{name:'Switch Mode',exact:true}).click();
  await expect(page.getByRole('menuitemradio',{name:'Physician',exact:true})).toHaveAttribute('aria-checked','true');
  await page.keyboard.press('Home');await page.keyboard.press('Enter');
  await page.getByRole('button',{name:'Switch Mode',exact:true}).click();await page.keyboard.press('Escape');
  await expect(page.getByRole('button',{name:'Switch Mode',exact:true})).toBeFocused();
  await page.getByRole('button',{name:'Switch Mode',exact:true}).click();await page.getByRole('textbox',{name:'Message ShiftNote'}).click();
  await expect(page.getByRole('menu',{name:'Clinical modes'})).toHaveCount(0);
  assert.equal(calls.length,switchCalls,'Mode switching must not call AI or other APIs');
  for (const width of [360, 480, 768]) {
    await page.setViewportSize({width,height:800});
    await page.getByRole('button',{name:'Switch Mode',exact:true}).click();
    const menuBox=await page.getByRole('menu',{name:'Clinical modes'}).boundingBox();
    assert.ok(menuBox&&menuBox.x>=0&&menuBox.x+menuBox.width<=width,'Mode menu must fit compact viewports');
    await page.keyboard.press('Escape');
    await expect(page.getByRole('button',{name:'Send message',exact:true})).toBeVisible();
  }
  await page.setViewportSize({width:1440,height:900});
  await page.getByRole('textbox',{name:'Message ShiftNote'}).fill('');
  await navigate('Templates');await page.getByRole('button',{name:'Pain Assessment',exact:true}).click();
  await expect(page.getByRole('button',{name:/^Auto Generate/})).toBeVisible();await expect(page.getByRole('button',{name:/^Use Template/})).toBeVisible();
  const options=page.getByRole('dialog',{name:'Documentation options',exact:true});
  await expect(options).toBeVisible();await expect(options.getByText('Current Mode',{exact:true})).toBeVisible();
  await expect(options.locator('svg.lucide-sparkles')).toHaveCount(1);
  await expect(options.locator('svg.lucide-file-pen-line')).toHaveCount(1);
  await mkdir('outputs',{recursive:true});await page.screenshot({path:'outputs/documentation-options-popup.png'});
  await options.getByRole('button',{name:'Close documentation options'}).click();await expect(options).toHaveCount(0);
  await navigate('Templates');await page.getByRole('button',{name:'Pain Assessment',exact:true}).click();await expect(options).toBeVisible();
  const beforeAuto=calls.length;await page.getByRole('button',{name:/^Auto Generate/}).click();
  const auto=page.getByRole('region',{name:'Auto Generate documentation'});await expect(auto).toBeVisible();await expect(auto.getByText('Nurse · 1 of 20',{exact:true})).toBeVisible();
  assert.equal(calls.length,beforeAuto,'Opening predefined Auto Generate makes no API call');
  for(const absent of ['Save','Favorite','Add to Template','Delete'])await expect(auto.getByRole('button',{name:absent,exact:true})).toHaveCount(0);
  await auto.getByRole('button',{name:'Copy',exact:true}).click();await expect(auto.getByText(/Review and confirm the current documentation/)).toBeVisible();
  await auto.getByRole('checkbox').check();
  await expect(auto.getByText(/Unverified draft\. Review/)).toBeHidden();
  await expect(auto.getByRole('textbox',{name:'Edit with AI instructions'})).toBeVisible();
  await auto.getByRole('checkbox').uncheck();
  await expect(auto.getByText(/Unverified draft\. Review/)).toBeVisible();
  for(const [label,value]of [['Pain Assessment','Fictional patient reports pain 6/10 at 14:00. Repositioning at 14:10. Pain 3/10 at 14:30.']]){
    const field=auto.getByRole('group',{name:label,exact:true});await field.getByLabel('Include in documentation').check();await field.getByRole('textbox').fill(value);
  }
  for(let i=0;i<20;i++){await expect(auto.getByText(`Nurse · ${i+1} of 20`,{exact:true})).toBeVisible();await auto.getByRole('button',{name:'Regenerate',exact:true}).click();}
  await expect(auto.getByText('Nurse · 1 of 20',{exact:true})).toBeVisible();assert.equal(calls.length,beforeAuto,'Fields and complete regeneration cycle have no API requests');
  await auto.getByRole('checkbox').check();
  await expect(auto.getByRole('group',{name:'Pain Assessment',exact:true})).toBeHidden();
  await expect(auto.getByText(/Unverified draft\. Review/)).toBeHidden();
  await expect(auto.getByRole('textbox',{name:'Edit with AI instructions'})).toBeVisible();
  await auto.getByRole('checkbox').uncheck();
  await expect(auto.getByRole('textbox',{name:'Pain Assessment',exact:true})).toHaveValue('Fictional patient reports pain 6/10 at 14:00. Repositioning at 14:10. Pain 3/10 at 14:30.');
  await expect(auto.getByRole('textbox',{name:'Edit with AI instructions'})).toBeVisible();
  await auto.getByRole('checkbox').check();await auto.getByRole('button',{name:'Copy',exact:true}).click();await expect(auto.getByRole('button',{name:'Copied',exact:true})).toBeVisible();
  const copied=await page.evaluate(()=>navigator.clipboard.readText());assert.match(copied,/6\/10.*14:00/s);assert.match(copied,/3\/10.*14:30/s);assert.doesNotMatch(copied,/\[[^\]]+\]/);
  await auto.getByRole('button',{name:'Edit',exact:true}).click();const editor=auto.getByRole('textbox',{name:'Edit documentation'});await editor.fill(copied+' Fictional manual clarification.');await expect(auto.getByRole('checkbox')).not.toBeChecked();
  await auto.getByRole('button',{name:'Regenerate',exact:true}).click();await expect(page.getByRole('dialog',{name:'Replace edited wording?'})).toBeVisible();await page.getByRole('button',{name:'Keep edits',exact:true}).click();await expect(editor).toContainText('Fictional manual clarification.');
  await auto.getByRole('button',{name:'Regenerate',exact:true}).click();await page.getByRole('button',{name:'Replace wording',exact:true}).click();await expect(editor).not.toContainText('Fictional manual clarification.');
  await auto.getByRole('button',{name:'Edit',exact:true}).click();await auto.getByRole('button',{name:'Summarize',exact:true}).click();await expect(auto.getByRole('button',{name:'Summarize',exact:true})).toBeEnabled();assert.equal(calls.filter(c=>c==='update').length,1);
  await auto.getByRole('textbox',{name:'Edit with AI instructions'}).fill('Fictional comfort reassessed at 14:45.');await auto.getByRole('button',{name:'Edit with AI',exact:true}).click();await expect(auto.getByRole('button',{name:'Summarize',exact:true})).toBeEnabled();
  await auto.getByRole('button',{name:'Voice',exact:true}).click();await expect(auto.getByRole('button',{name:'Stop',exact:true})).toBeVisible();await page.waitForTimeout(1200);await auto.getByRole('button',{name:'Stop',exact:true}).click();await auto.getByRole('button',{name:'Preview',exact:true}).click();await auto.getByRole('button',{name:'Continue',exact:true}).click();await auto.getByRole('button',{name:'Stop',exact:true}).click();await auto.getByLabel('Send voice recording').click();await expect(auto.getByRole('button',{name:'Voice',exact:true})).toBeVisible();assert.ok(calls.includes('transcribe'));
  for(const width of [1920,1440,1024,768,600,400,320]){
    await page.setViewportSize({width,height:900});await expect(auto.getByRole('button',{name:'Send to EHR',exact:true})).toBeVisible();
    await auto.getByRole('checkbox').check();
    await expect(auto.getByRole('group',{name:'Pain Assessment',exact:true})).toBeHidden();
    await expect(auto.getByText(/Unverified draft\. Review/)).toBeHidden();
    await expect(auto.getByRole('textbox',{name:'Edit with AI instructions'})).toBeVisible();
    await auto.getByRole('checkbox').uncheck();
    await expect(auto.getByRole('textbox',{name:'Pain Assessment',exact:true})).toHaveValue('Fictional patient reports pain 6/10 at 14:00. Repositioning at 14:10. Pain 3/10 at 14:30.');
    const dimensions=await page.evaluate(()=>({w:innerWidth,h:innerHeight,sw:document.documentElement.scrollWidth,sh:document.documentElement.scrollHeight}));assert.ok(dimensions.sw<=dimensions.w+1);assert.ok(dimensions.sh<=dimensions.h+1);
  }
  await auto.getByRole('checkbox').check();await auto.getByRole('button',{name:'Send to EHR',exact:true}).click();const confirmation=page.getByRole('dialog',{name:'Send to EHR',exact:true});await expect(confirmation).toContainText('Fictional patient');await confirmation.getByRole('button',{name:'Confirm & Send',exact:true}).click();await expect(page.getByText('Demo: Documentation submission simulated successfully. Nothing was sent to an EHR.',{exact:true})).toBeVisible();await expect(auto).toHaveCount(0);
  await page.setViewportSize({width:1440,height:900});await expect(page.getByRole('button',{name:'History',exact:true})).toHaveCount(0);await expect(page.getByRole('button',{name:'Favorites',exact:true})).toHaveCount(0);
  const composer=page.getByRole('textbox',{name:'Message ShiftNote'});await composer.fill('Fictional knee pain.');await composer.press('Enter');await expect(page.getByRole('button',{name:'Add to Template',exact:true})).toBeVisible();await expect(page.getByRole('button',{name:'Save',exact:true})).toHaveCount(0);
  await page.getByRole('button',{name:'Add to Template',exact:true}).click();const review=page.getByRole('dialog',{name:'Add to Template',exact:true});await review.getByRole('checkbox').check();await review.getByRole('button',{name:'Save generic template',exact:true}).click();await expect(review).toHaveCount(0);
  await navigate('Templates');await page.getByRole('button',{name:'Reusable Pain Assessment',exact:true}).click();await expect(composer).toBeVisible();await expect(page.getByRole('button',{name:/^Auto Generate/})).toHaveCount(0);assert.equal(calls.filter(c=>c==='templates').length,1);
  await page.reload();await expect(composer).toBeVisible();await expect(page.getByText(fixture,{exact:true})).toHaveCount(0);await navigate('Templates');await expect(page.getByRole('button',{name:'Reusable Pain Assessment',exact:true})).toBeVisible();
  await page.getByRole('button',{name:'Reusable Pain Assessment',exact:true}).click();await expect(composer).toBeVisible();await expect(page.getByRole('button',{name:/^Auto Generate/})).toHaveCount(0);
  const chatsBeforeRetry=calls.filter(c=>c==='chat').length;
  await composer.fill('Fictional patient reports knee pain improved after repositioning.');await composer.press('Enter');
  await expect(page.getByRole('button',{name:'Add to Template',exact:true}).first()).toBeVisible();
  assert.equal(calls.filter(c=>c==='chat').length,chatsBeforeRetry+1,'Personal template generation uses normal AI Copilot');
  await navigate('Templates');await expect(page.getByRole('button',{name:'Reusable Pain Assessment',exact:true})).toBeVisible();
  await page.getByRole('button',{name:/Custom Template \(Recommended\)/}).click();await expect(composer).toBeVisible();await expect(page.getByRole('button',{name:/^Auto Generate/})).toHaveCount(0);
  await navigate('Templates');await page.getByRole('button',{name:'Admission Report',exact:true}).click();await page.getByRole('button',{name:/^Use Template/}).click();await expect(composer).toBeVisible();
  await composer.fill('Fictional input remains through resizing.');const original=await composer.elementHandle();
  for(const width of [320,600,1024,1440]){await page.setViewportSize({width,height:800});await expect(composer).toHaveValue('Fictional input remains through resizing.');assert.equal(await original.evaluate(node=>node===document.querySelector('textarea[aria-label="Message ShiftNote"]')),true);}
  await page.setViewportSize({width:1440,height:900});await page.getByRole('button',{name:'Dark mode',exact:true}).click();await expect(page.locator('[data-clinician-mode]')).toHaveAttribute('data-theme','dark');await page.getByRole('button',{name:'Light mode',exact:true}).click();await expect(page.locator('[data-clinician-mode]')).toHaveAttribute('data-theme','light');
  await mkdir('outputs',{recursive:true});await page.screenshot({path:'outputs/documentation-workflows.png'});
  for(const mode of modes){
    await navigate('Modes');await page.getByRole('button',{name:mode.name,exact:true}).click();
    await navigate('Templates');const template=autoTemplates.find(t=>t.modeId===mode.id);
    await page.getByRole('button',{name:template.name,exact:true}).click();
    const before=calls.length;await page.getByRole('button',{name:/^Auto Generate/}).click();
    await expect(auto).toBeVisible();
    await expect(auto.getByText(template.narrative[0],{exact:false})).toBeVisible();
    assert.equal(calls.length,before,'Narrative opening requires no API request');
    await page.screenshot({path:`outputs/auto-narrative-${mode.id}.png`});
  }
  await navigate('Modes');await page.getByRole('button',{name:'Nurse',exact:true}).click();
  await navigate('Templates');await page.getByRole('button',{name:'Discharge Report',exact:true}).click();
  const beforeWritingReview=calls.length;await page.getByRole('button',{name:/^Auto Generate/}).click();
  await expect(auto.getByText(/The patient was prepared for discharge/)).toBeVisible();
  await page.screenshot({path:'outputs/auto-narrative-discharge-report.png'});
  for(let i=0;i<19;i++)await auto.getByRole('button',{name:'Regenerate',exact:true}).click();
  await expect(auto.getByText('Nurse · 20 of 20',{exact:true})).toBeVisible();
  assert.equal(calls.length,beforeWritingReview,'Writing variations remain zero-call');
  await page.screenshot({path:'outputs/auto-narrative-discharge-report-20.png'});
  assert.deepEqual(unexpected,[]);assert.deepEqual(errors,[]);
  console.log('PASS isolated browser: entry, creation choices, zero-call predefined drafts/cycle/fields/copy, clinical review, overwrite protection, AI/voice, simulated EHR clearing, no History/Save/Favorites, generic templates, reload without clinical restoration, seven widths, stable composer, and themes.');
}finally{await browser?.close();await new Promise(resolve=>server.close(resolve));}
