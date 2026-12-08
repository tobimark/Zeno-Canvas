import test from 'node:test';
import assert from 'node:assert/strict';
import {generateVideo} from '../backend/video.mjs';

const opts={request:{operation:'video.generate',prompt:'pan',creativeContext:'blue'},
  provider:{key:'test-only-key',model:'fixture'},images:[Buffer.from('png')],pollMs:1};
const controller=new AbortController();
const video_url='https://demo.tos-cn-beijing.volces.com/v.mp4?signature=private';
function run(responses,signal=controller.signal){
  const calls=[];
  const result=generateVideo({...opts,signal,upstream:async(url,init)=>{
    calls.push({url,...init});
    const response=responses.shift();
    return response instanceof Response?response:Response.json(response);
  }});
  return {calls,result};
}
test('Seedance posts a silent first frame once, polls, downloads without credentials',async()=>{
  const {calls,result}=run([{id:'task-abc'},{status:'queued'},{status:'running'},
    {status:'succeeded',content:{video_url}},new Response(Buffer.from('0000ftypisom1234'))]);
  const video=await result;
  assert.equal(video.providerRequestId,'task-abc');
  assert.equal(video.contentType,'video/mp4');
  assert.deepEqual(calls.map(c=>c.method),['POST','GET','GET','GET','GET']);
  const body=JSON.parse(calls[0].body);
  assert.equal(body.generate_audio,false);
  assert.equal(body.content[1].role,'first_frame');
  assert.equal(body.content[0].text,'pan\nblue');
  assert.deepEqual(calls.at(-1).headers,{});
  assert.ok(calls.every(c=>c.redirect==='error'));
  assert.ok(!JSON.stringify(video).includes('signature'));
});
test('Seedance rejects unsafe task IDs, foreign hosts, oversized or non-MP4 downloads and failures',async()=>{
  for(const item of [{id:'../secret'},{id:'test-only-key'}])await assert.rejects(run([item]).result);
  for(const url of ['http://demo.volces.com','https://127.0.0.1','https://demo.volces.com.evil.com']){
    const {calls,result}=run([{id:'t'},{status:'succeeded',content:{video_url:url}}]);
    await assert.rejects(result);assert.equal(calls.length,2);
  }
  for(const response of [new Response('html'),new Response('0',{headers:{'content-length':1e9}})])
    await assert.rejects(run([{id:'t'},{status:'succeeded',content:{video_url}},response]).result);
  await assert.rejects(run([{id:'t'},{status:'failed'}]).result);
});
test('Seedance abort stops polling without a second submission',async()=>{
  const abort=new AbortController();
  const {calls,result}=run([{id:'task-abc'}],abort.signal);abort.abort();
  await assert.rejects(result,{name:'AbortError'});assert.equal(calls.length,1);
});
