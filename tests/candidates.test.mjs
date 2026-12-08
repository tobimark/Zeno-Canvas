import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchCandidates,costSummary} from '../src/candidates.js';
import {setTimeout as wait} from 'node:timers/promises';

test('candidate lanes respect per-channel order, cancellation and two workers',async()=>{
  const controller=new AbortController();
  const entries=['a','a','b','c'].map(channelId=>({model:{channelId}}));
  const active=new Set(),started=[];
  await dispatchCandidates(entries,controller.signal,async({model})=>{
    assert.ok(!active.has(model.channelId));
    active.add(model.channelId);started.push(model.channelId);
    assert.ok(active.size<=2);
    await wait(5);
    controller.abort();active.delete(model.channelId);
  });
  assert.deepEqual(started,['a','b']);
});
test('candidate costs preserve currencies and exact micro-units',()=>{
  const items=[['CNY',.1],['USD',.000001],['CNY',.2]].map(([currency,reserve])=>({model:{currency,reserve}}));
  assert.equal(costSummary(items),'CNY 0.3 + USD 0.000001');
  assert.throws(()=>costSummary([{model:{reserve:null}}]));
});
