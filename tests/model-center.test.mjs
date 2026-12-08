import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {endpointBase, publicIPv4} from '../backend/public-https.mjs';
import {mapUpstream, resultFromUpstream} from '../backend/adapters.mjs';
import {MODELS, buildRequest} from '../src/providers.js';
import {buildOperationPlan} from '../src/operation.js';
import {fixture,apiKey,addChannel,channelInput,loadCatalog,issue,grantInput,jobFor,until} from './provider-fixture.mjs';

const endpoint='https://gateway.example.com/api/v1';
const custom = () => ({...channelInput(),providerId:'compatible',endpoint,concurrency:1,
  bindings:[{profileId:'compatible-chat',upstreamModel:'lab/conversation-1',enabled:true,label:'问答',maxTokens:512},
    {profileId:'compatible-image',upstreamModel:'image-1',enabled:true,label:'文生图',defaultRatio:'9:16'}]});

test('public endpoints reject literals, credentials, private IPv4, reserved networks and URL tricks',()=>{
  assert.equal(endpointBase(endpoint+'/'),endpoint);
  for(const url of ['http://example.org','https://user:pass@example.org','https://example.org?x=y',
    'https://127.1','https://localhost','https://[::1]','https://169.254.169.254/latest','https://a.local',
    'https://example.org:8080','https://example.org/path/../v1','https://example.org/%2f','https://0x7f000001'])
    assert.throws(()=>endpointBase(url),err=>err.status===400);
  for (const address of ['127.1.1.1','10.1.1.1','0.0.0.0','192.0.2.3','169.254.169.254','100.64.1.1',
    '172.16.0.1','192.168.3.8','198.18.0.1','239.255.255.255','255.255.255.255','::1','::ffff:8.8.8.8'])
    assert.equal(publicIPv4(address),false,address);
  assert.equal(publicIPv4('8.8.8.8'),true);
});

test('compatible channel binds endpoint, capabilities and concurrency to server-side approvals',async t=>{
  const calls=[];
  let release;
  const gate = new Promise(resolve=>{release=resolve;});
  const {send} = await fixture(t,{upstream:async(url,options)=>{
    calls.push({url,options});
    if (options.method==='GET') return Response.json({data:[{id:'lab/conversation-1'},{id:apiKey}]});
    await gate;
    return Response.json({choices:[{message:{content:'完毕'}}]});
  }});
  const edited=custom();
  for (const bad of [{endpoint:'https://127.0.0.1'}, {concurrency:9},{endpoint:endpoint+'/'+apiKey},
    {bindings:[{...edited.bindings[0],maxTokens:10000}]},{bindings:[{...edited.bindings[1],defaultRatio:'12:3'}]}])
    assert.equal((await send('POST','/api/admin/channels',{...edited,...bad},0)).status,400);
  const {channel,models:[model,image],catalog}=await addChannel(send,edited);
  assert.equal(image.defaultRatio,'9:16');
  assert.equal(model.verification,'unknown');
  assert.equal(model.host,'gateway.example.com');
  assert.equal(JSON.stringify(catalog).includes(apiKey),false);
  const path='/api/admin/channels/'+channel.id;
  const probe=await send('POST',path+'/models',{channelRevision:1},catalog.revision);
  assert.deepEqual(probe.body.ids,['lab/conversation-1']);
  assert.equal(calls[0].url,endpoint+'/models');
  const grant=(await issue(send,grantInput([model],{calls:2}))).body;
  const make=()=>jobFor(model,grant,{operation:'text.generate'});
  const request=make();
  try{
    assert.equal((await send('POST','/api/jobs',{...request,endpoint:'https://evil.example.com'})).status,400);
    assert.equal((await send('POST','/api/jobs',request)).status,202);
    assert.equal((await send('POST','/api/jobs',request)).status,202);
    assert.equal((await send('POST','/api/jobs',make())).status,429);
    assert.equal(calls.length,2);
    assert.equal(calls[1].url,endpoint+'/chat/completions');
    assert.equal(JSON.parse(calls[1].options.body).max_tokens,512);
    assert.equal(calls[1].options.redirect,'error');
  }finally{release();}
  const final=await until(()=>send('GET','/api/jobs/'+request.id),r=>r.body.status==='success');
  assert.equal(final.body.result.nodes[0].text,'完毕');
  const current=await loadCatalog(send);
  assert.equal(current.grants[0].usedCalls,1);
  const change={...edited,bindings:channel.bindings,endpoint:'https://other.example.com/v1'};
  assert.equal((await send('PATCH',path,{...change,credentialAction:'keep',writeOnlyKey:undefined},current.revision)).status,400);
  assert.equal((await send('PATCH',path,change,current.revision)).status,200);
  assert.equal((await loadCatalog(send)).grants[0].active,false);
  assert.equal((await send('POST','/api/jobs',make())).status,409);
});

test('compatible profiles send only explicit vision input or edit mask and never follow result URLs',()=>{
  const request={prompt:'测试',context:[],output:{ratio:'1:1'}};
  const image=Buffer.from('source'),mask=Buffer.from('mask');
  const map=(profileId,images=[])=>mapUpstream(request,{profileId,endpoint,model:'fixture'},images,mask);
  assert.equal(map('compatible-image').body.response_format,'b64_json');
  const edit=map('compatible-edit',[image]);
  assert.equal(edit.url,endpoint+'/images/edits');
  assert.equal(edit.body.get('mask').size,mask.length);
  assert.equal(edit.body.get('image[]').size,image.length);
  assert.equal(map('compatible-vision',[image]).body.messages[0].content[1].image_url.url,
    'data:image/png;base64,'+image.toString('base64'));
  assert.throws(()=>resultFromUpstream('compatible-image',{data:[{url:'https://example.org/image'}]}));
});

test('Seedance single frame uses managed allowance, returns MP4 and keeps signed URLs private',async t=>{
  const mp4=Buffer.from('0000ftypisom0000');
  const urls=[];
  const {send}=await fixture(t,{upstream:async(url,{method,headers,body})=>{
    urls.push(url);
    if(method==='POST'){
      const input=JSON.parse(body);
      assert.equal(input.generate_audio,false);
      assert.equal(input.content[1].role,'first_frame');
      return Response.json({id:'task-fixture'});
    }
    if(url.endsWith('/task-fixture'))return Response.json({status:'succeeded',content:{
      video_url:'https://demo.tos-cn-beijing.volces.com/test.mp4?signature=fixture-only'}});
    assert.equal(headers.authorization,undefined);
    return new Response(mp4);
  }});
  const {models:[model]}=await addChannel(send,channelInput(['seedance']));
  const grant=(await issue(send,grantInput([model]))).body;
  const object={id:'source',kind:'image',title:'首帧',pixelWidth:960,pixelHeight:660};
  MODELS.push(model);
  let request;
  try {request=buildRequest({mode:'auto',model:model.id,prompt:'轻微移动',sourceId:object.id,objects:[object]});}
  finally {MODELS.pop();}
  assert.equal(request.operation,'video.generate');
  assert.equal(request.sourceId,null);
  assert.deepEqual(request.referenceIds,[object.id]);
  assert.equal(buildOperationPlan(request,model).error,null);
  assert.ok(buildOperationPlan({...request,referenceIds:[]},model).error);
  const bytes=await readFile(new URL('../assets/provider-samples/source.png',import.meta.url));
  const image=(await send('POST','/api/assets',bytes)).body;
  const body={...request,planVersion:1,imageAssets:[image.id],grantId:grant.id,routeRevision:model.routeRevision};
  assert.equal((await send('POST','/api/jobs',body)).status,202);
  const path='/api/jobs/'+request.id;
  const done=await until(()=>send('GET',path),r=>r.body.status!=='running');
  assert.equal(done.body.status,'success');
  assert.equal(done.body.result.type,'video');
  assert.equal(JSON.stringify(done.body).includes('signature=fixture-only'),false);
  const result=await send('GET',path+'/result');
  assert.equal(result.headers['content-type'],'video/mp4');
  assert.deepEqual(result.body,mp4);
  assert.equal(urls.length,3);
  assert.equal((await loadCatalog(send)).grants[0].usedCalls,1);
});
