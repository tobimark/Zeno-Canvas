// Execute from the root of the isolated build. No external transport.
import assert from 'node:assert/strict';
import {writeFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {pathToFileURL} from 'node:url';
const {fixture,addChannel,channelInput,issue,grantInput,jobFor,loadCatalog,until,client,session,password} =
  await import(pathToFileURL(resolve('tests/provider-fixture.mjs')));
const cleanup=[], t={after:fn=>cleanup.unshift(fn)};
const evidence={mode:'injected fixture',externalCalls:0};
try {
  let clock=Date.now();
  const {send,capture,gateway,create}=await fixture(t,{now:()=>clock});
  const {models:[route]}=await addChannel(send,channelInput());
  const grant=(await issue(send,grantInput([route],{calls:1,total:'0.20',expiry:clock+3600000}))).body;
  const stats=async access=>(await loadCatalog(access)).grants.map(g=>({purpose:g.purpose,calls:g.usedCalls,micros:g.usedMicros,remaining:g.routes[0].remaining}));
  const post=body=>send('POST','/api/jobs',body);
  const jobs=Array.from({length:10},()=>jobFor(route,grant));
  const before=await stats(send);
  const replies=await Promise.all(jobs.map(post));
  const statuses=replies.map(r=>r.status);
  const accepted=jobs[statuses.indexOf(202)];
  assert.equal(statuses.filter(s=>s===429).length,9);
  await until(()=>send('GET','/api/jobs/'+accepted.id),r=>r.body.status==='success');
  const replay=(await post(accepted)).status;
  const changed=(await post({...accepted,prompt:'换一张新卡'})).status;
  evidence.lastCall={before,statuses,replay,changed,mockCalls:capture.length,after:await stats(send)};
  assert.deepEqual([replay,changed,capture.length],[202,409,1]);
  const test=(await issue(send,grantInput([route],{purpose:'test',calls:32,total:'6.40',expiry:clock+3600000}))).body;
  const runIds=Array.from({length:31},(_,i)=>'qa-batch-'+String(31-i).padStart(3,'0'));
  for(const runId of runIds){
    clock+=1000;
    const run=await send('POST','/api/admin/runs',{runId,grantId:test.id,steps:[{bindingId:route.id,caseId:'nodes-v1'}]});
    assert.equal(run.status,200);
    await until(()=>send('GET','/api/admin/runs/'+runId),r=>r.body.status==='complete');
  }
  async function snapshot(access){
    const c=await loadCatalog(access);
    const usage=(await access('GET','/api/admin/usage')).body;
    const recent=runIds.at(-1);
    return {runsListed:c.runs.length,firstListed:c.runs[0].id,latestExpected:recent,
      latestListed:c.runs.some(r=>r.id===recent),latestById:(await access('GET','/api/admin/runs/'+recent)).body.status,
      usageTotal:usage.total,usageNewestFirst:usage.jobs.every((j,i,arr)=>!i||j.createdAt<=arr[i-1].createdAt),
      stats:await stats(access),mockCalls:capture.length};
  }
  evidence.beforeRestart=await snapshot(send);
  await gateway.close();
  async function reopen(config){
    const gw=create(config);
    const call=client(gw);
    const auth=await call('POST','/api/admin/unlock',{password});
    assert.equal(auth.status,200);
    return {gw,access:session(call,auth.body.token)};
  }
  const {gw,access}=await reopen({});
  evidence.afterRestart=await snapshot(access);
  assert.deepEqual(evidence.beforeRestart.stats,evidence.afterRestart.stats);
  await gw.close();
  evidence.envLimits=[];
  for(const limit of ['0','invalid']){
    const {gw,access}=await reopen({env:{ZENO_MAX_PAID_CALLS:limit}});
    const size=capture.length;
    const res=await access('POST','/api/admin/runs',{runId:'qa-limit-'+limit,grantId:test.id,steps:[{bindingId:route.id,caseId:'nodes-v1'}]});
    const after=await stats(access);
    evidence.envLimits.push({limit,status:res.status,newMockCalls:capture.length-size,after});
    assert.equal(res.status,429);
    assert.deepEqual(after,evidence.beforeRestart.stats.map(row=>({...row,remaining:0})));
    assert.equal(capture.length,size);
    await gw.close();
  }
  await writeFile(new URL('evidence/ledger.json',import.meta.url),JSON.stringify(evidence,null,2)+'\n');
  console.log('Ledger observations recorded.');
} finally {for(const fn of cleanup)await fn();}
