import test from 'node:test';
import assert from 'node:assert/strict';
import {dispatchCandidates,costSummary,candidateBudgetError} from '../src/candidates.js';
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

test('candidate preflight counts shared grants, model profiles and gateway limits before dispatch',()=>{
  const entry=(id,grantId,profileId,reserve,candidateLimits)=>({model:{id,grantId,profileId,reserve,candidateLimits}});
  const limits={grantMicros:200001,grantCalls:2};
  const a=entry('a','g','image',.2,limits);
  const b=entry('b','g','image',.000001,limits);
  assert.equal(candidateBudgetError([a,b]),'');
  assert.match(candidateBudgetError([a,a]),/共享授权/);
  assert.match(candidateBudgetError([b,b,b]),/共享授权/);
  const c=entry('c','other','image',.2,{...limits,profileCalls:1});
  assert.match(candidateBudgetError([a,c]),/模型类型/);
  const d=entry('d','another','video',.2,{...limits,gatewayCalls:1});
  assert.match(candidateBudgetError([a,d]),/网关/);
  assert.equal(candidateBudgetError([a,entry('old','other','other',.2)]),'');
});
