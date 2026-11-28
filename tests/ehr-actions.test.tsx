import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import test from 'node:test';
import assert from 'node:assert/strict';
import { EhrSendButton, EhrSubmissionProvider } from '../components/enterprise/clinician/EhrSubmission';
import { receiptMessage, ehrMessages, type EhrReceipt } from '../lib/enterprise/ehr-submission';

test('Enterprise buttons distinguish simulated, verified, failed, uncertain and edited delivery without changing styling',()=>{
  const render=(state:EhrReceipt['state'],edited=false)=>renderToStaticMarkup(<EhrSubmissionProvider
    notes={[{id:'doc',title:'Fictional',favoriteName:'Fictional',preview:'synthetic',modeId:'nurse',templateId:'custom',createdAt:'now',lastUpdated:'now',contentRevision:edited?2:1,ehrReceipt:{submissionId:'submission',state,revision:1,at:'now'}}]}
    prepare={async()=>{throw new Error('No request in static test');}} submit={async()=>{throw new Error('No request in static test');}}>
      <EhrSendButton id="doc" text={edited?'edited':'synthetic'} onClick={()=>{}} />
    </EhrSubmissionProvider>);
  const sent=render('sent');assert.match(sent,/Sent to EHR/);assert.match(sent,/disabled=""/);assert.match(sent,/bg-\[var\(--primary\)\] text-white/);
  assert.match(render('simulated'),/Demo: Sent/);assert.match(render('simulated'),/disabled=""/);
  assert.match(render('failed'),/>Retry</);assert.doesNotMatch(render('failed'),/disabled=""/);
  for(const state of ['sending','uncertain'] as const){assert.match(render(state),/Verify in EHR/);assert.match(render(state),/disabled=""/);}
  assert.match(render('sent',true),/Edited locally since submission; EHR version unchanged/);
});
test('user-facing delivery results never conflate simulated or preliminary notes with finalized notes',()=>{
  const receipt:EhrReceipt={submissionId:'test',state:'simulated',revision:1,at:'now'};
  assert.equal(receiptMessage(receipt),ehrMessages.demo);
  assert.equal(receiptMessage({...receipt,state:'failed'}),ehrMessages.failed);
  assert.equal(receiptMessage({...receipt,state:'uncertain'}),ehrMessages.uncertain);
  assert.match(receiptMessage({...receipt,state:'sent',noteStatus:'unsigned'}),/unsigned note/);
  assert.match(receiptMessage({...receipt,state:'sent',noteStatus:'preliminary'}),/preliminary note/);
  assert.match(receiptMessage({...receipt,state:'sent'}),/not been confirmed/);
});
