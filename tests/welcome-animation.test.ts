import assert from 'node:assert/strict';
import test from 'node:test';
import { createWelcomeAnimation } from '../lib/welcome-animation';

test('reveals whole words every 50 ms, preserving exact content and preventing overlapping timers',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const animation=createWelcomeAnimation('Hello!  Describe your facts.',0);
  let renders=0;animation.subscribe(()=>renders++);
  assert.equal(animation.getSnapshot(),'Hello!  ');
  animation.start();animation.start();t.mock.timers.tick(49);assert.equal(renders,0);
  t.mock.timers.tick(1);assert.equal(animation.getSnapshot(),'Hello!  Describe ');assert.equal(renders,1);
  t.mock.timers.tick(50);t.mock.timers.tick(50);assert.equal(animation.getSnapshot(),'Hello!  Describe your facts.');assert.equal(renders,3);
  animation.start();t.mock.timers.tick(1000);assert.equal(renders,3);
});
test('interaction/reduced-motion completion cancels pending ticks and never replays',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const animation=createWelcomeAnimation('One two three four',0);let renders=0;
  animation.subscribe(()=>renders++);animation.start();animation.complete();
  assert.equal(animation.getSnapshot(),'One two three four');assert.equal(renders,1);
  animation.complete();animation.start();t.mock.timers.tick(500);assert.equal(renders,1);
});
test('view unmounts do not restart progress; new conversations have independent animation state',t=>{
  t.mock.timers.enable({apis:['setTimeout']});
  const animation=createWelcomeAnimation('One two three',0);let renders=0;
  const unsubscribe=animation.subscribe(()=>renders++);animation.start();t.mock.timers.tick(50);unsubscribe();
  t.mock.timers.tick(50);assert.equal(renders,1);assert.equal(animation.getSnapshot(),'One two three');
  animation.start();assert.equal(animation.getSnapshot(),'One two three');
  const next=createWelcomeAnimation('One two three',1);assert.equal(next.getSnapshot(),'One ');
  next.start();next.dispose();t.mock.timers.tick(1000);assert.equal(next.getSnapshot(),'One ');
});
