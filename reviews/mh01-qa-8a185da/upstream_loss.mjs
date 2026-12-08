// Distinguish an injected provider connection failure from loss of the local POST reply.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
import {setTimeout as wait} from 'node:timers/promises';
const {fixture,addChannel,channelInput,issue,grantInput,loadCatalog,until} =
  await import(pathToFileURL(resolve('tests/provider-fixture.mjs')));
const cleanup=[], t={after:fn=>cleanup.unshift(fn)};
let calls=0;
try {
  const {send}=await fixture(t,{upstream:async()=>{
    calls++;
    await wait(100);
    throw new Error('injected fixture connection failure');
  }});
  const {models:[route]}=await addChannel(send,channelInput());
  const grant=(await issue(send,grantInput([route],{purpose:'test',calls:2,total:'0.40'}))).body;
  const step={bindingId:route.id,caseId:'nodes-v1'};
  const plan={runId:'qa-upstream-loss',grantId:grant.id,steps:[step,step]};
  const start=await send('POST','/api/admin/runs',plan);
  const end=await until(()=>send('GET','/api/admin/runs/'+plan.runId),r=>r.body.status==='stopped');
  const again=await send('POST','/api/admin/runs',plan);
  const balance=(await loadCatalog(send)).grants[0];
  const evidence={mockExecutions:calls,startStatus:start.status,finalStatus:end.body.status,
    steps:end.body.steps.map(s=>s.status),reason:end.body.reason,usedCalls:balance.usedCalls,
    usedMicros:balance.usedMicros,replayStatus:again.body.status,
    sameFirstJob:again.body.steps[0].jobId===start.body.steps[0].jobId};
  assert.deepEqual(evidence.steps,['error','skipped']);
  assert.deepEqual([calls,balance.usedCalls,balance.usedMicros,evidence.sameFirstJob],[1,1,200000,true]);
  await writeFile(new URL('evidence/upstream-loss.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');
} finally {for(const fn of cleanup)await fn();}
