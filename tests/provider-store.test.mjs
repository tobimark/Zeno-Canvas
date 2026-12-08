import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile, readdir, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {atomicPrivate} from '../backend/provider-store.mjs';
import {addChannel, apiKey, channelInput, client, fixture, loadCatalog, password, session} from './provider-fixture.mjs';

test('A03 encrypts and authenticates the vault, retains the old revision on disk failure, clears credentials and survives restart', async t => {
  let fail = false;
  let clock = Date.now();
  const writes=[];
  const replacement='replacement-fixture-secret';
  const saved = await fixture(t,{now:()=>clock,writeVault:(path,value,protectWindows) => {
    writes.push(value);
    if (fail) throw Object.assign(Error('disk write failed'),{code:'ENOSPC'});
    return atomicPrivate(path,value,protectWindows);
  }});
  const {send,directory,gateway,create} = saved;
  const input = channelInput();
  const {channel,catalog} = await addChannel(send,input);
  const path = join(directory,'providers.enc');
  const old = await readFile(path,'utf8');
  assert.ok(!old.includes(apiKey) && !old.includes(password));
  assert.deepEqual(Object.keys(JSON.parse(old)),['version','salt','nonce','tag','ciphertext']);
  fail = true;
  const changed = {...input,writeOnlyKey:replacement,bindings:channel.bindings};
  assert.equal((await send('PATCH','/api/admin/channels/'+channel.id,changed,catalog.revision)).status,500);
  assert.equal(await readFile(path,'utf8'),old);
  assert.equal((await loadCatalog(send)).revision,catalog.revision);
  fail = false;
  assert.equal((await send('PATCH','/api/admin/channels/'+channel.id,
    {...changed,credentialAction:'keep',writeOnlyKey:''},catalog.revision)).body.configured,true);
  const rotated=await send('PATCH','/api/admin/channels/'+channel.id,changed,(await loadCatalog(send)).revision);
  assert.equal(rotated.status,200);
  assert.ok(writes.length>=5);
  for (const payload of writes) {
    for (const sentinel of [password,apiKey,replacement]) assert.ok(!payload.includes(sentinel));
    assert.ok(JSON.parse(payload).ciphertext);
  }
  const locked = await send('POST','/api/admin/lock',{});
  assert.equal(locked.status,200);
  assert.equal((await send('GET','/api/admin/catalog')).status,423);
  await gateway.close();
  const reopened = create();
  const next = client(reopened);
  assert.equal((await next('POST','/api/admin/unlock',{password:'deliberately-wrong-password'})).status,401);
  assert.equal((await next('POST','/api/admin/unlock',{password})).status,429);
  clock += 1000;
  const recovered = await next('POST','/api/admin/unlock',{password});
  const again = session(next,recovered.body.token);
  assert.equal((await loadCatalog(again)).channels[0].configured,true);
  const cleared = await again('PATCH','/api/admin/channels/'+channel.id,
    {...changed,credentialAction:'clear',writeOnlyKey:undefined},(await loadCatalog(again)).revision);
  assert.equal(cleared.status,200);
  assert.equal(cleared.body.configured,false);
  await again('POST','/api/admin/lock',{});
  const corrupt = JSON.parse(await readFile(path,'utf8'));
  corrupt.tag = '0'.repeat(32);
  await writeFile(path, JSON.stringify(corrupt));
  assert.equal((await next('POST','/api/admin/unlock',{password})).status,401);
  assert.equal((await next('GET','/api/models')).body.find(model=>model.id==='mock').ready,true);
  assert.equal((await readdir(directory)).filter(name=>name.endsWith('.tmp')).length,0);
});

test('A05 denies hostile origins and Host, handles stale edits and expires each in-memory session', async t => {
  let clock=Date.now();
  const {call,send} = await fixture(t,{now:()=>clock});
  const input = channelInput();
  for (const headers of [{origin:undefined},{origin:'null'},{origin:'http://outside.invalid'},
    {origin:'http://127.0.0.1:4174'},{host:'localhost:4174'},{host:'outside.invalid:4173'},{'sec-fetch-site':'cross-site'}]) {
    assert.equal((await send('POST','/api/admin/channels',input,0,headers)).status,403);
  }
  const other = await call('POST','/api/admin/unlock',{password});
  assert.equal(other.status,200);
  const another = session(call,other.body.token);
  const conflict = await Promise.all([send('POST','/api/admin/channels',input,0),
    another('POST','/api/admin/channels',{...input,label:'第二标签'},0)]);
  assert.deepEqual(conflict.map(result=>result.status).sort(),[200,409]);
  assert.equal((await loadCatalog(another)).channels.length,1);
  assert.equal((await call('GET','/api/admin/catalog')).status,401);
  clock += 30*60_000 + 1;
  assert.equal((await send('GET','/api/admin/catalog')).status,423);
  assert.equal((await another('GET','/api/admin/catalog')).status,423);
});
