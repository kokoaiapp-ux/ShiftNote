// Explicit opt-in integration test; sends only the fictional scenarios below.
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { parseEnv } from 'node:util';
if(!process.argv.includes('--live'))throw new Error('Use --live to authorize provider requests with fictional data.');
const production=process.argv.includes('--production'),origin='https://www.shiftnote.care';
let worker,env;
if(!production){
  const local=parseEnv(await readFile('.env.local','utf8'));
  for(const name of ['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OPENAI_API_KEY','OPENAI_MODEL','OPENAI_TRANSCRIPTION_MODEL'])if(local[name])process.env[name]=local[name];
  process.env.VERCEL='0';
  env=Object.fromEntries(['NEXT_PUBLIC_SUPABASE_URL','SUPABASE_SERVICE_ROLE_KEY','OPENAI_API_KEY','OPENAI_MODEL','OPENAI_TRANSCRIPTION_MODEL','VERCEL'].map(k=>[k,process.env[k]]));
  worker=(await import('../dist/server/index.js')).default;
}
let cookie='';
async function send(operation,body) {
  const audio=body instanceof FormData;
  const request=new Request(origin+'/api/enterprise/clinician-demo/'+operation,{method:'POST',headers:{origin,cookie,...(!audio?{'Content-Type':'application/json'}:{})},body:audio?body:JSON.stringify(body),signal:AbortSignal.timeout(60000)});
  const response=production?await fetch(request):await worker.fetch(request,{...env,ASSETS:{fetch:async()=>new Response('',{status:404})}},{waitUntil(){},passThroughOnException(){}});
  assert.equal(response.status,200,operation+' must succeed (no provider response or credentials logged)');
  if(operation==='session'){cookie=response.headers.get('set-cookie')?.split(';')[0]||cookie;assert.ok(cookie);return;}
  if(operation==='transcribe')return (await response.json()).text;
  const raw=await response.text();
  if(operation==='update'){assert.ok(raw.trim());return raw;}
  let text='';for(const line of raw.split('\n')){if(!line.startsWith('data: ')||line==='data: [DONE]')continue;const event=JSON.parse(line.slice(6));assert.notEqual(event.type,'error','AI streaming failed');if(event.type==='text-delta')text+=event.delta;}
  assert.ok(text.trim(),'AI must produce documentation');return text;
}
const cases=[
  {name:'death at 5pm',modeId:'nurse',templateId:'custom-template',facts:'Fictional scenario only: pt died today at 5pm. Document only these facts; no assessment, notifications, or interventions were supplied.',includes:[/died|death|deceased/i,/5\s*(?:p\.?m\.?|:00)|17:?00/i],excludes:[/patient is alert|comfortable at rest/i]},
  {name:'pain reassessment',modeId:'nurse',templateId:'nurse-pain-assessment',facts:'Fictional patient reported right knee pain 6/10 at 14:00. Repositioning provided. At 14:30 pain was 3/10. No medication was given. Document only these facts.',includes:[/6\/10/,/3\/10/,/knee/i],excludes:[/acetaminophen administered|morphine administered/i]},
  {name:'gait training',modeId:'physical-therapist',templateId:'physical-therapist-gait-training',facts:'Fictional therapy session: walked 20 feet with rolling walker and contact guard assistance. Rested due to fatigue. Document these facts only.',includes:[/20\s*(feet|ft)/i,/contact guard/i,/fatigue/i],excludes:[/independently ambulated|vital signs stable/i]},
  {name:'medication refusal',modeId:'pharmacist',templateId:'pharmacist-medication-counseling',facts:'Fictional counseling: patient declined the scheduled tablet because of nausea. Pharmacist notified prescriber at 09:15. No medication name or dose was supplied. Document only these facts.',includes:[/nausea/i,/prescriber/i],excludes:[/metformin|lisinopril/i]},
];
await send('session',{});const started=Date.now();
const notes=[];
for(const scenario of cases){const result=await send('chat',{modeId:scenario.modeId,templateId:scenario.templateId,messages:[{id:crypto.randomUUID(),role:'user',parts:[{type:'text',text:scenario.facts}]}]});for(const regex of scenario.includes)assert.match(result,regex,scenario.name);for(const regex of scenario.excludes)assert.doesNotMatch(result,regex,scenario.name);notes.push(result);console.log(JSON.stringify({scenario:scenario.name,result}));}
const summary=await send('update',{operation:'summarize',modeId:'nurse',templateId:'nurse-pain-assessment',existingNote:notes[1],newInformation:''});assert.match(summary,/6\/10/);assert.match(summary,/3\/10/);assert.doesNotMatch(summary.trim(),/\n\s*\n/);console.log(JSON.stringify({scenario:'summarize',result:summary}));
const updated=await send('update',{operation:'update',modeId:'nurse',templateId:'nurse-pain-assessment',existingNote:summary,newInformation:'At 15:00 the fictional patient reported pain 2/10.'});assert.match(updated,/2\/10/);assert.match(updated,/15:?00|3:00\s*PM/i);console.log(JSON.stringify({scenario:'update',result:updated}));
// Respect the public burst limit rather than bypassing it for tests.
const delay=Math.max(0,61000-(Date.now()-started));if(delay)await new Promise(resolve=>setTimeout(resolve,delay));
const regenerated=await send('chat',{modeId:'nurse',templateId:'custom-template',messages:[{id:crypto.randomUUID(),role:'user',parts:[{type:'text',text:cases[0].facts}]}]});assert.match(regenerated,/died|death|deceased/i);assert.doesNotMatch(regenerated,/patient is alert|comfortable at rest/i);console.log('PASS: regeneration uses the submitted clinical facts.');
if(process.env.DEMO_TEST_AUDIO){const form=new FormData();form.append('audio',new File([await readFile(process.env.DEMO_TEST_AUDIO)],'fictional.wav',{type:'audio/wav'}));const result=await send('transcribe',form);assert.match(result,/knee|pain/i);console.log(JSON.stringify({scenario:'real voice transcription',result}));}else throw new Error('DEMO_TEST_AUDIO must point to fictional test speech.');
console.log('PASS: four fictional mode/template scenarios, summarize, update, regenerate, and real voice transcription.');
