import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {addChannel,channelInput,client,fixture,grantInput,issue,loadCatalog,nodeResponse,password,session,until} from './provider-fixture.mjs';

const png = await readFile(new URL('../assets/provider-samples/source-2048.png', import.meta.url));
const sampleResponse = () => Response.json({data:[{b64_json:png.toString('base64')}]});
const delay = 140;

test('A13 A15 a fixed two-sample run is serial, idempotent and only spends its own authorization', async t => {
  let total=0, inflight=0, peak=0;
  const {send} = await fixture(t,{upstream:async (_url,{body,signal})=>{
    total++;
    peak=Math.max(peak,++inflight);
    const input=JSON.parse(body);
    if (total===1) {
      assert.equal(input.prompt,'生成一盏暖光台灯，浅色背景');
      assert.equal(input.image,undefined);
    } else {
      assert.match(input.prompt,/图1<bbox>/);
      assert.match(input.image,/^data:image\/png;base64,/);
    }
    await wait(delay,undefined,{signal});
    inflight--;
    return sampleResponse();
  }});
  const {models:[route]}=await addChannel(send,channelInput(['seedream']));
  const grant=(await issue(send,grantInput([route],{purpose:'test',calls:2,total:'0.4'}))).body;
  const steps=['gen-v1','edit-v1'].map(caseId=>({bindingId:route.id,caseId}));
  const runId=randomUUID();
  const input={runId,grantId:grant.id,steps};
  const missing=await send('GET','/api/admin/runs/'+runId);
  assert.equal(missing.status,404);
  assert.equal(missing.body.code,'run_not_found');
  assert.equal((await send('POST','/api/admin/runs',{...input,prompt:'forged'})).status,400);
  assert.equal((await send('POST','/api/admin/runs',{...input,steps:[{...steps[0],assets:[]}]})).status,400);
  assert.equal(total,0);
  const started=await Promise.all([send('POST','/api/admin/runs',input),send('POST','/api/admin/runs',input)]);
  assert.deepEqual(started.map(item=>item.status),[200,200]);
  const catalog=await loadCatalog(send);
  assert.equal(started[0].body.channelId,route.channelId);
  assert.equal(started[0].body.channelLabel,route.channelLabel);
  assert.deepEqual(catalog.activeRuns.map(run=>run.id),[runId]);
  assert.equal((await send('POST','/api/admin/runs',{...input,steps:[steps[0]]})).status,409);
  const final=(await until(()=>send('GET','/api/admin/runs/'+runId),item=>item.body.status==='complete')).body;
  assert.equal(peak,1);
  assert.equal(total,2);
  assert.equal(final.evidence,'fixture');
  assert.deepEqual(final.steps.map(step=>step.status),['success','success']);
  assert.ok(final.steps.every(step=>step.result.metrics.width===2048 && /^[a-f0-9]{64}$/.test(step.result.metrics.sha256)));
  assert.equal((await send('POST','/api/admin/runs',{...input,runId:randomUUID(),steps:[steps[0]]})).status,429);
  assert.equal(total,2);
  const {grants:[balance],activeRuns}=await loadCatalog(send);
  assert.deepEqual(activeRuns,[]);
  assert.equal(balance.usedCalls,2);
  assert.equal(balance.usedMicros,400000);
  assert.equal(balance.routes[0].remaining,0);
  const {models:[checked]}=await loadCatalog(send);
  assert.deepEqual(checked.recentChecks.map(check=>check.operation),['image.edit','image.generate']);
});

test('MH-QA-03 history retains the latest batch and stable same-millisecond pages on disk', async t => {
  let slow=false, calls=0;
  const now=Date.now();
  const {send,gateway,create}=await fixture(t,{now:()=>now, upstream:async (_url,{signal})=>{
    calls++;
    if (slow) await wait(30000,undefined,{signal});
    return nodeResponse();
  }});
  const {models:[route]}=await addChannel(send,channelInput());
  const grant=(await issue(send,grantInput([route],{purpose:'test',calls:32,total:'6.40'}))).body;
  const ids=Array.from({length:32},(_,index)=>'timeline-'+String(32-index).padStart(3,'0'));
  const jobIds=[];
  for (const [index,runId] of ids.entries()) {
    slow=index===ids.length-1;
    const started=await send('POST','/api/admin/runs',{runId,grantId:grant.id,steps:[{bindingId:route.id,caseId:'nodes-v1'}]});
    assert.equal(started.status,200);
    jobIds.push(started.body.steps[0].jobId);
    if (slow) {
      await until(()=>calls,value=>value===ids.length);
      assert.equal((await send('POST','/api/admin/runs/'+runId+'/stop',{})).status,200);
    }
    await until(()=>send('GET','/api/admin/runs/'+runId),result=>result.body.status===(slow?'stopped':'complete'));
  }
  async function check(access) {
    const catalog=await loadCatalog(access);
    assert.equal(catalog.runTotal,32);
    assert.equal(catalog.runs[0].status,'stopped');
    assert.deepEqual(catalog.runs.map(run=>run.id),[...ids].reverse().slice(0,30));
    const second=(await access('GET','/api/admin/runs?offset=30')).body;
    assert.equal(second.total,32);
    assert.deepEqual(second.runs.map(run=>run.id),[...ids].reverse().slice(30));
    const [page1,page2]=await Promise.all([access('GET','/api/admin/usage'),access('GET','/api/admin/usage?offset=30')]);
    assert.equal(page1.body.total,32);
    assert.deepEqual([...page1.body.jobs,...page2.body.jobs].map(job=>job.id),[...jobIds].reverse());
    assert.equal(catalog.grants[0].usedCalls,32);
    assert.equal(catalog.grants[0].usedMicros,6400000);
    assert.equal((await access('GET','/api/admin/runs/'+ids.at(-1))).body.steps[0].jobId,jobIds.at(-1));
  }
  await check(send);
  await gateway.close();
  const reopened=client(create());
  const auth=await reopened('POST','/api/admin/unlock',{password});
  assert.equal(auth.status,200);
  await check(session(reopened,auth.body.token));
  assert.equal(calls,32);
});

for (const mode of ['stop','lock','revoke','expire','restart','upstream','upstream-loss']) {
  test('A14 interrupts the second step after '+mode+' and restores the original run ID', async t => {
    let calls=0, clock=Date.now();
    const {send,call,directory,gateway,create}=await fixture(t,{now:()=>clock,upstream:async (_url,{signal})=>{
      calls++;
      await wait(300,undefined,{signal});
      if (mode==='upstream-loss') throw Error('Fixture connection lost');
      return mode==='upstream' ? new Response(null,{status:429}) : nodeResponse();
    }});
    const {models:[route]}=await addChannel(send,channelInput());
    const grant=(await issue(send,grantInput([route],{purpose:'test',calls:2,total:'0.4',expiry:clock+60000}))).body;
    const runId=randomUUID(), path='/api/admin/runs/'+runId;
    const step={bindingId:route.id,caseId:'nodes-v1'};
    const input={runId,grantId:grant.id,steps:[step,step]};
    const started=await send('POST','/api/admin/runs',input);
    assert.equal(started.status,200);
    await until(()=>calls,Boolean);
    const id=started.body.steps[0].jobId;
    let access=send;
    if (mode==='stop') assert.equal((await send('POST',path+'/stop',{})).status,200);
    if (mode==='revoke') assert.equal((await send('POST','/api/admin/grants/'+grant.id+'/revoke',{},(await loadCatalog(send)).revision)).status,200);
    if (mode==='lock') {
      assert.equal((await send('POST','/api/admin/lock',{})).status,200);
      assert.equal((await send('GET',path)).status,423);
      access=session(call,(await call('POST','/api/admin/unlock',{password})).body.token);
    }
    if (mode==='expire') clock += 60001;
    if (mode==='restart') {
      await gateway.close();
      // Reconstruct the durable files left before a process could publish either terminal state.
      for (const [file,status] of [[join(directory,'run_'+runId+'.json'),'running'],[join(directory,id+'.json'),'running']]) {
        const previous=JSON.parse(await readFile(file,'utf8'));
        await writeFile(file,JSON.stringify({...previous,status}));
      }
      const newClient=client(create());
      access=session(newClient,(await newClient('POST','/api/admin/unlock',{password})).body.token);
    }
    const final=await until(()=>access('GET',path),item=>item.body.status==='stopped');
    assert.equal(final.body.steps[1].status,'skipped');
    assert.equal(final.body.steps[0].jobId,id);
    if (mode === 'upstream-loss') assert.equal(final.body.steps[0].status,'error');
    assert.equal((await access('POST','/api/admin/runs',input)).body.status,'stopped');
    assert.equal(calls,1);
    const [balance] = (await loadCatalog(access)).grants;
    assert.equal(balance.usedCalls,1);
    assert.equal(balance.usedMicros,200000);
  });
}
