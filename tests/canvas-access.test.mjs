import test from 'node:test';
import assert from 'node:assert/strict';
import {addChannel,channelInput,client,fixture,grantInput,issue,jobFor,loadCatalog,password,session,until} from './provider-fixture.mjs';

test('manual canvas access is explicit, isolated per binding, and cleared by rotation or budgeted creation', async t => {
  const {send:initial,capture,create,gateway}=await fixture(t);
  let send = initial;
  const {channel,models:[model]}=await addChannel(send,channelInput());
  const {models:[other]}=await addChannel(send,channelInput(['openai-text'],'another-fixture-key','另一个渠道'));
  const access = async (target,enabled) => send('PUT','/api/admin/canvas-access',
    {bindingId:target.id,routeRevision:target.routeRevision,enabled},(await loadCatalog(send)).revision);
  const current = async () => (await loadCatalog(send)).models.find(item=>item.id===model.id);
  const submit = (route,canvasAccess) => send('POST','/api/jobs',jobFor(route,undefined,{canvasAccess}));
  assert.equal((await submit(model)).status,403);
  assert.equal((await submit(model,'forged')).status,403);
  assert.equal(capture.length,0);
  assert.equal((await access(model,true)).status,200);
  const enabled = await current();
  assert.equal(enabled.ready,true);
  assert.ok(enabled.canvasAccess);
  assert.equal(enabled.grantId,undefined);
  assert.equal((await submit(other,enabled.canvasAccess)).status,403);
  const result = await submit(enabled,enabled.canvasAccess);
  assert.equal(result.status,202);
  const job = await until(()=>send('GET','/api/jobs/'+result.body.id),response=>response.body.status==='success');
  assert.equal(job.body.purpose,'create');
  assert.deepEqual(job.body.billing,{estimated:null,actual:null,currency:'USD',source:'provider-billing'});
  assert.equal(job.body.canvasAccess,undefined);
  assert.equal(capture.length,1);

  await gateway.close();
  const reopened = client(create());
  const unlocked = await reopened('POST','/api/admin/unlock',{password});
  assert.equal(unlocked.status,200);
  send = session(reopened,unlocked.body.token);
  assert.equal((await current()).canvasAccess,enabled.canvasAccess);
  assert.equal((await send('GET','/api/jobs/'+result.body.id)).body.billing.actual,null);

  assert.equal((await access(enabled,false)).status,200);
  assert.equal((await submit(enabled,enabled.canvasAccess)).status,403);
  assert.equal((await access(enabled,true)).status,200);
  const reenabled = await current();
  assert.notEqual(reenabled.canvasAccess,enabled.canvasAccess);
  assert.equal((await submit(reenabled,enabled.canvasAccess)).status,403);
  const saved = await send('PATCH','/api/admin/channels/'+channel.id,{
    ...channelInput(['openai-text'],'replacement-fixture-key'),bindings:channel.bindings
  },(await loadCatalog(send)).revision);
  assert.equal(saved.status,200);
  const rotated = await current();
  assert.equal(rotated.canvasAccess,undefined);
  assert.equal((await submit(rotated,reenabled.canvasAccess)).status,403);
  assert.equal((await access(rotated,true)).status,200);
  const allowed = await current();
  assert.equal((await issue(send,grantInput([allowed],{purpose:'test'}))).status,200);
  assert.equal((await current()).canvasAccess,allowed.canvasAccess);
  const budgeted = await issue(send,grantInput([allowed]));
  assert.equal(budgeted.status,200);
  assert.equal((await current()).canvasAccess,undefined);
  assert.equal((await submit(allowed,allowed.canvasAccess)).status,403);
  assert.equal((await access(allowed,true)).status,409);
  assert.equal(capture.length,1);
});
