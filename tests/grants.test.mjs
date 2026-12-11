import test from 'node:test';
import assert from 'node:assert/strict';
import {readdir} from 'node:fs/promises';
import {balance, micros, usageFor} from '../backend/grants.mjs';
import {atomicPrivate} from '../backend/provider-store.mjs';
import {addChannel,channelInput,client,fixture,grantInput,issue,jobFor,loadCatalog,nodeResponse,password,session,until} from './provider-fixture.mjs';

test('A08 calculates mixed-route budget with integer microunits and rejects malformed money', () => {
  for (const invalid of ['0','0.0000001','1e2','-1','1.0000000','1000000000','Infinity',0.2,NaN]) {
    assert.throws(() => micros(invalid),error=>error.status===400);
  }
  assert.equal(micros('0.200000'),200000);
  const grant = {id:'g-example',maxCalls:3,maxMicros:micros('0.5')};
  const a = {bindingId:'a',reserveMicros:micros('0.2')};
  const b = {bindingId:'b',reserveMicros:micros('0.15')};
  for (const [sequence,unspent] of [[[a,a],100000],[[a,b,b],0]]) {
    const jobs=[];
    for (const rule of sequence) {
      assert.ok(balance(grant,rule,usageFor(grant,jobs)) > 0);
      jobs.push({grantId:grant.id,model:rule.bindingId,reserveMicros:rule.reserveMicros});
    }
    const used = usageFor(grant,jobs);
    assert.equal(grant.maxMicros-used.amount,unspent);
    assert.equal(balance(grant,a,used),0);
    assert.equal(balance(grant,b,used),0);
  }
  assert.equal(balance(grant,{...a,maxCalls:1},usageFor(grant,[{grantId:grant.id,model:'a',reserveMicros:100000}])),0);
});

test('A06 A07 A08 test authority is isolated, overlap is atomic and only one of ten spends the last available call', async t => {
  const {send,capture,gateway,create,call} = await fixture(t);
  const {models:[route],channel} = await addChannel(send,channelInput());
  const {models:[other]} = await addChannel(send,channelInput(undefined,'api-other-fixture-secret','另一渠道'));
  const testGrant = (await issue(send,grantInput([route],{purpose:'test'}))).body;
  const proposal = grantInput([route]);
  const revision = (await loadCatalog(send)).revision;
  assert.equal((await issue(send,{...proposal,currency:'CNY'})).status,400);
  assert.equal((await issue(send,{...proposal,routes:[{...proposal.routes[0],maxCalls:2}]})).status,400);
  const approvals = await Promise.all([send('POST','/api/admin/grants',proposal,revision),send('POST','/api/admin/grants',proposal,revision)]);
  assert.deepEqual(approvals.map(item=>item.status).sort(),[200,409]);
  const grant = approvals.find(item=>item.status===200).body;
  assert.equal((await issue(send,proposal)).status,409);
  for (const [body,status] of [[jobFor(route),403],[jobFor(route,testGrant),403],[jobFor(other,grant),403],
    [jobFor(route,grant,{operation:'image.generate'}),403],[jobFor(route,grant,{approved:true}),400],
    [jobFor(route,grant,{reserveMicros:1}),400],[jobFor(route,grant,{routeRevision:'99.99.99'}),409]]) {
    assert.equal((await send('POST','/api/jobs',body)).status,status);
  }
  assert.equal(capture.length,0);
  assert.equal((await loadCatalog(send)).grants.reduce((sum,item)=>sum+item.usedCalls,0),0);
  assert.equal((await call('POST','/api/jobs',jobFor(route,grant))).status,401);
  assert.equal((await send('POST','/api/jobs',jobFor(route,grant),undefined,{origin:undefined})).status,403);
  const inputs = Array.from({length:10},()=>jobFor(route,grant));
  const results = await Promise.all(inputs.map(body=>send('POST','/api/jobs',body)));
  assert.equal(results.filter(result=>result.status===202).length,1);
  assert.equal(results.filter(result=>result.status===429).length,9);
  const winner = inputs[results.findIndex(result=>result.status===202)];
  assert.equal((await send('POST','/api/jobs',winner)).status,202);
  assert.equal((await send('POST','/api/jobs',{...winner,prompt:'不同内容'})).status,409);
  await until(()=>send('GET','/api/jobs/'+winner.id),result=>result.body.status==='success');
  assert.equal(capture.length,1);
  assert.deepEqual((await loadCatalog(send)).grants.map(item=>item.usedCalls),[0,1]);
  const secondWriter=client(create());
  assert.equal((await secondWriter('POST','/api/admin/unlock',{password})).body.code,'gateway_busy');
  assert.equal(capture.length,1);
  await gateway.close();
  const reopened=client(create());
  const access=session(reopened,(await reopened('POST','/api/admin/unlock',{password})).body.token);
  assert.equal((await access('POST','/api/jobs',jobFor(route,grant))).status,429);
  assert.equal((await access('GET','/api/jobs/'+winner.id)).body.status,'success');
  const current=(await loadCatalog(access)).revision;
  const rotated=await access('PATCH','/api/admin/channels/'+channel.id,{...channelInput(undefined,'api-replacement-fixture-secret'),
    bindings:channel.bindings},current);
  assert.equal(rotated.status,200);
  assert.ok((await loadCatalog(access)).grants.every(record=>record.revokedAt));
  assert.equal((await access('POST','/api/jobs',jobFor(route,grant))).status,409);
  assert.equal(capture.length,1);
});

test('A06 A09 failed disk write preserves balance, while upstream failure, timeout and cancellation retain reservations', async t => {
  let failing=true, calls=0;
  let clock=Date.now();
  const {send,directory} = await fixture(t,{now:()=>clock, timeoutMs:80,writeJob:(path,bytes)=>{
    if (failing) throw Error('disk');
    return atomicPrivate(path,bytes);
  }, upstream:async (_url,{signal})=>{
    calls++;
    if (calls===1 || calls===2) return new Response('fixture body intentionally discarded',{status:calls===1 ? 401 : 429});
    return new Promise((resolve,reject)=>signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
  }});
  const {models} = await addChannel(send,channelInput());
  const grant = (await issue(send,grantInput(models,{calls:5,total:'1.0',expiry:clock+60000}))).body;
  const input = jobFor(models[0],grant);
  assert.equal((await send('POST','/api/jobs',input)).status,500);
  assert.equal(calls,0);
  assert.equal((await readdir(directory)).filter(name=>name.startsWith('req_')).length,0);
  failing=false;
  for (const message of [/凭据无效/,/限流/,/超时/]) {
    const attempt=jobFor(models[0],grant);
    assert.equal((await send('POST','/api/jobs',attempt)).status,202);
    const failed=await until(()=>send('GET','/api/jobs/'+attempt.id),result=>result.body.status==='error');
    assert.match(failed.body.error,message);
    assert.equal(failed.body.billing.actual,null);
  }
  const cancellable=jobFor(models[0],grant);
  assert.equal((await send('POST','/api/jobs',cancellable)).status,202);
  assert.equal((await send('POST','/api/jobs/'+cancellable.id+'/cancel',{})).status,202);
  await until(()=>send('GET','/api/jobs/'+cancellable.id),result=>result.body.status==='cancelled');
  clock += 60_001;
  assert.equal((await send('POST','/api/jobs',jobFor(models[0],grant))).status,403);
  const budget=(await loadCatalog(send)).grants[0];
  assert.equal(budget.usedCalls,4);
  assert.equal(budget.usedMicros,800000);
  assert.equal(calls,4);
});

test('A16 legacy ceilings apply cumulatively across aliases, with an explicit zero stopping all paid work', async t => {
  let count=0;
  const {send,call} = await fixture(t,{env:{OPENAI_API_KEY:'legacy-fixture-secret',ZENO_TEXT_RESERVE_USD:'.2',
    ZENO_MAX_PAID_CALLS:'3',ZENO_MODEL_CALL_LIMITS:'{"openai-text":1}'},upstream:async()=>{ count++;return nodeResponse(); }});
  const {models:[route]}=await addChannel(send,channelInput());
  const grant=(await issue(send,grantInput([route]))).body;
  const {routeRevision,grantId,...base}=jobFor(route,grant);
  const limits = async () => (await loadCatalog(send)).models.find(item=>item.id===route.id).candidateLimits;
  assert.deepEqual(await limits(),{grantCalls:1,grantMicros:500000,profileCalls:1,gatewayCalls:3});
  const legacy={...base,model:'openai-text',approved:true};
  assert.equal((await call('POST','/api/jobs',legacy)).status,202);
  assert.deepEqual(await limits(),{grantCalls:1,grantMicros:500000,profileCalls:0,gatewayCalls:2});
  assert.equal((await send('POST','/api/jobs',jobFor(route,grant))).status,429);
  assert.equal(count,1);
  assert.equal((await loadCatalog(send)).grants[0].usedCalls,0);
  await until(()=>call('GET','/api/jobs/'+legacy.id),result=>result.body.status==='success');
});
test('A09 encoding failure leaves the ledger empty and does not send anything upstream', async t => {
  let encoderReady=false;
  const extension={descriptor:{id:'qa-encoder',name:'QA encoder',operations:['diagram'],references:0},
    service:{key:'fixture-encoder-key',currency:'USD',reserve:0.20},
    encode:()=>{
      if (!encoderReady) throw Error('fixture encoder failure');
      return {url:'https://fixture-adapter.invalid/blueprint',body:{}};
    },decode:()=>({type:'nodes',title:'Fixture',nodes:[{kind:'rect',text:'入口'}]})};
  const {send,capture}=await fixture(t,{env:{ZENO_MAX_PAID_CALLS:'1'},adapters:[extension]});
  const input={...jobFor(extension.descriptor),approved:true};
  assert.equal((await send('POST','/api/jobs',input)).status,500);
  assert.equal(capture.length,0);
  assert.equal((await send('GET','/api/admin/usage')).body.total,0);
  encoderReady=true;
  assert.equal((await send('POST','/api/jobs',input)).status,202);
  await until(()=>send('GET','/api/jobs/'+input.id),item=>item.body.status==='success');
  assert.equal(capture.length,1);
});
