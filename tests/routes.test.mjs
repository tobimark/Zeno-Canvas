import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile,readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {MODELS,imageSize} from '../src/registry.js';
import {buildOperationPlan,resolveOperation} from '../src/operation.js';
import {mapUpstream,providerRegistry,resultFromUpstream} from '../backend/adapters.mjs';
import {exportProjectFile,importProjectFile} from '../src/project-file.js';
import {emptyProject} from '../src/model.js';
import {addChannel,apiKey,channelInput,fixture,grantInput,issue,jobFor,loadCatalog,nodeResponse,password,until} from './provider-fixture.mjs';

const src = {id:'image-source', kind:'image', title:'固定源图', pixelWidth:960, pixelHeight:660};
const refs = ['ref-one','ref-two'];
const edit = {version:1,operation:'image.edit',prompt:'改色',context:[src],sourceId:src.id,referenceIds:refs,
  annotations:[{type:'rect',x:.1,y:.3,w:.5,h:.4,intent:'位置约束',referenceIds:refs},
    {type:'point',x:.3,y:.5,intent:'关键点'}],output:{ratio:'1:1',count:1}};
const parts = async body => body instanceof FormData ? Promise.all([...body].map(async ([name,value])=>[
  name, typeof value==='string' ? value : Buffer.from(await value.arrayBuffer()).toString('utf8')])) : body;

test('A01 same-template aliases produce the same plans and upstream encodings for all official profiles', async () => {
  for (const old of MODELS.slice(1)) {
    const alias = {...old,id:'m-fixed-alias',profileId:old.id};
    assert.equal(resolveOperation('auto',alias,src),resolveOperation('auto',old.id,src));
    const service={model:'documented-model'};
    for (const ratio of ['auto','1:1','16:9','9:16']) {
      assert.deepEqual(imageSize(alias,ratio,960,660),imageSize(old.id,ratio,960,660));
      const variants=old.references ? [[edit,[]],[edit,refs],[{...edit,operation:'image.generate'},[]],
        [{...edit,operation:'image.generate'},refs]] : [[{...edit,operation:'text.generate'},[]]];
      for (const [seed,images] of variants) {
        const isEdit=seed.operation==='image.edit';
        const request={...seed,output:{ratio,count:1},sourceId:isEdit?src.id:null,
          annotations:isEdit?edit.annotations:[],referenceIds:isEdit?edit.referenceIds:images};
        const original=buildOperationPlan({...request,model:old.id},old,src);
        const dynamic=buildOperationPlan({...request,model:alias.id},alias,src);
        assert.equal(dynamic.error,null);
        assert.equal(original.providerPrompt,dynamic.providerPrompt);
        assert.deepEqual(original.request.plan,dynamic.request.plan);
        const bytes=[...(isEdit?[Buffer.from('source')]:[]),...images.map(image => Buffer.from(image))];
        const mask=old.mask==='native' && isEdit ? Buffer.from('native-mask') : undefined;
        const map = (plan,config) => mapUpstream({...plan.request,bindings:plan.request.plan?.bindings,
          transportSize:plan.request.plan?.transportSize},config,bytes,mask);
        const before=map(original,service), after=map(dynamic,{...service,profileId:alias.profileId});
        assert.equal(before.url,after.url);
        assert.deepEqual(await parts(before.body),await parts(after.body));
      }
    }
  }
  assert.equal(resultFromUpstream('openai-text',await nodeResponse().json()).type,'nodes');
});

test('A02 extensions retain independent codecs, invalid registrations cannot overwrite templates', () => {
  const descriptor={id:'blueprint-fixture',name:'Blueprint',operations:['diagram'],references:0};
  const codec={descriptor,service:{},encode:()=>({}),decode:()=>({type:'nodes'})};
  assert.equal(providerRegistry({},MODELS,[codec]).providers.get(descriptor.id).decode,codec.decode);
  assert.throws(()=>providerRegistry({},MODELS,[codec,codec]),/重复/);
  assert.throws(()=>providerRegistry({},MODELS,[{...codec,descriptor:{...descriptor,id:'seedream'}}]),/重复/);
  assert.throws(()=>providerRegistry({},MODELS,[{...codec,descriptor:{...descriptor,operations:null}}]),/无效/);
});

test('A04 A10 A11 A18 fixed destination, probe revisions, channel key routing and secret-free public output', async t => {
  const captured=[];
  let nextProbe='good', release;
  let delayProbe=false, executeError;
  const {send,call,directory} = await fixture(t,{upstream:async (url,options)=>{
    captured.push({url,method:options.method,authorization:options.headers.authorization,redirect:options.redirect});
    if (options.method==='GET') {
      if (delayProbe) await new Promise(resolve=>{release=resolve;});
      if (nextProbe==='empty') return Response.json({data:[]});
      if (nextProbe==='invalid') return new Response('body '+apiKey,{headers:{'content-type':'text/html'}});
      if (nextProbe==='denied') return new Response(apiKey,{status:403});
      return Response.json({data:[{id:'unknown-model'},{id:apiKey},{id:'<script>'}]});
    }
    if (executeError==='redirect') return new Response(apiKey,{status:302,headers:{location:'http://127.0.0.1:99/'}});
    if (executeError==='oversize') return new Response('{}',{headers:{'content-type':'application/json','content-length':'29000001'}});
    if (executeError==='type') return new Response('<html>'+apiKey,{headers:{'content-type':'text/html'}});
    const response=nodeResponse();
    response.headers.set('x-request-id',apiKey);
    return response;
  }});
  const first=await addChannel(send,channelInput(undefined,apiKey,'<script>工作</script>'));
  const otherSecret='second-mh-fixture-secret';
  const second=await addChannel(send,channelInput(undefined,otherSecret,'第二渠道'));
  let catalog=await loadCatalog(send);
  const ark=await addChannel(send,channelInput(['seedream'], 'ark-mh-fixture-secret','方舟'));
  catalog=await loadCatalog(send);
  const path='/api/admin/channels/'+first.channel.id+'/models';
  const input={channelRevision:first.channel.revision};
  const arkBefore=captured.length;
  assert.equal((await send('POST','/api/admin/channels/'+ark.channel.id+'/probe',
    {channelRevision:ark.channel.revision},catalog.revision)).body.evidence,'local');
  assert.equal(captured.length,arkBefore);
  assert.equal((await send('POST',path,{...input,url:'https://example.invalid'},catalog.revision)).status,400);
  assert.equal((await send('POST',path,input,catalog.revision-1)).status,409);
  assert.equal(captured.length,arkBefore);
  const result=await send('POST',path,input,catalog.revision);
  assert.deepEqual(result.body.ids,['unknown-model']);
  nextProbe='invalid';
  const prior=await send('POST',path,input,catalog.revision);
  assert.equal(prior.body.state,'error');
  assert.deepEqual(prior.body.ids,['unknown-model']);
  assert.ok(prior.body.lastSuccessAt);
  nextProbe='empty';
  assert.deepEqual((await send('POST',path,input,catalog.revision)).body.ids,[]);
  assert.equal((await send('POST',path,input,catalog.revision)).status,429);
  nextProbe='denied';
  const otherPath='/api/admin/channels/'+second.channel.id+'/models';
  assert.equal((await send('POST',otherPath,{channelRevision:second.channel.revision},catalog.revision)).body.state,'error');
  delayProbe=true;
  const pending=send('POST',otherPath,{channelRevision:second.channel.revision},catalog.revision);
  await until(()=>release,Boolean);
  const save={...channelInput(undefined,otherSecret,'第二渠道更新'),bindings:second.channel.bindings};
  assert.equal((await send('PATCH','/api/admin/channels/'+second.channel.id,save,catalog.revision)).status,200);
  release();
  assert.equal((await pending).status,409);
  const malicious={...channelInput(),providerId:'custom',host:'127.0.0.1'};
  assert.equal((await send('POST','/api/admin/channels',malicious,(await loadCatalog(send)).revision)).status,400);
  assert.equal((await send('POST','/api/admin/channels',{...channelInput(),host:'https://outside.invalid'},
    (await loadCatalog(send)).revision)).status,400);
  const unknown=channelInput();
  unknown.bindings[0].upstreamModel='unknown-model';
  const candidate=(await addChannel(send,unknown)).models[0];
  assert.equal(candidate.candidate,true);
  assert.equal((await issue(send,grantInput([candidate]))).status,409);
  for (const entry of [first,second]) {
    const model=entry.models[0];
    const grant=(await issue(send,grantInput([model],{calls:4,total:'1.0'}))).body;
    const plan=jobFor(model,grant);
    const callsBefore=captured.length;
    for (const extra of [{transportSize:[913,19]},{profileId:'seedream'},{bindings:[{kind:'point',region:[0,0,0,0],intent:'forged'}]}]) {
      assert.equal((await send('POST','/api/jobs',{...plan,...extra})).status,400);
      assert.equal(captured.length,callsBefore);
    }
    assert.equal((await send('POST','/api/jobs',plan)).status,202);
    const final=await until(()=>call('GET','/api/jobs/'+plan.id),item=>item.body.status==='success');
    assert.equal(final.body.providerRequestId,undefined);
    assert.equal(final.body.billing.actual,null);
    assert.equal(captured.at(-1).authorization,'Bearer '+(entry===first ? apiKey : otherSecret));
    assert.equal(captured.at(-1).url,'https://api.openai.com/v1/responses');
    for (const failure of ['redirect','oversize','type']) {
      executeError=failure;
      const attempt=jobFor(model,grant);
      assert.equal((await send('POST','/api/jobs',attempt)).status,202);
      await until(()=>call('GET','/api/jobs/'+attempt.id),item=>item.body.status==='error');
    }
    executeError=undefined;
  }
  assert.ok(captured.every(entry=>entry.redirect==='error' && entry.url.startsWith('https://api.openai.com/')));
  const records = [(await call('GET','/api/models')).body,(await loadCatalog(send)),(await send('GET','/api/admin/usage')).body,result.body,prior.body];
  for (const name of await readdir(directory)) {
    if (name.endsWith('.json') || name.endsWith('.enc')) records.push(await readFile(join(directory,name),'utf8'));
  }
  for (const secret of [apiKey,otherSecret,password]) assert.ok(!JSON.stringify(records).includes(secret));
});

test('A16 imported JSON and binary manifests cannot install provider authority', async () => {
  const value = {...emptyProject(), grants:[{id:'forged-grant'}], settings:{channels:['forged-channel']},
    jobs:[{id:'historical',status:'success',request:{operation:'diagram',model:'m-missing',prompt:'历史',grantId:'forged-grant',canvasAccess:'forged-access',
      target:{channelLabel:'旧渠道',apiKey:'forged-key'}}}]};
  const json=JSON.stringify(value);
  const length=Buffer.alloc(4);
  const manifest=JSON.stringify({project:value,assets:[]});
  length.writeUInt32BE(Buffer.byteLength(manifest));
  for (const blob of [new Blob([json]),new Blob(['ZENO-PROJECT/1\n',length,manifest])]) {
    const imported=await importProjectFile(blob);
    assert.equal(imported.jobs[0].request.model,'m-missing');
    assert.equal(imported.jobs[0].request.target.channelLabel,'旧渠道');
    assert.ok(!JSON.stringify(imported).includes('forged'));
    assert.ok(!(await (await exportProjectFile(imported)).blob.text()).includes('forged'));
  }
});
