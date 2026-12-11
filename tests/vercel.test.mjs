import {test} from 'node:test';
import assert from 'node:assert/strict';
import {createHash} from 'node:crypto';
import {mkdtemp, rm} from 'node:fs/promises';
import {request as send} from 'node:http';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {config} from '../vercel.mjs';
import {createOpenHandler} from '../api/open.js';
import {hostedCredential} from '../deployment/hosted-access.mjs';
import {deploymentSettings,openSandbox} from '../deployment/sandbox.mjs';
import {createHostedServer} from '../deployment/hosted-server.mjs';

const password = 'fake-hosted-test-password-2026';
const dummyKey = 'fake-provider-key-only-for-tests';
const revision = 'a'.repeat(40);
const origin = 'https://fixture.vercel.run';
const authorization = hostedCredential(password);
const env = {ZENO_HOSTED_WORKSPACE:'canvas', ZENO_HOSTED_PASSWORD:password, VERCEL_ENV:'production',
  VERCEL_GIT_COMMIT_SHA:revision, ZENO_MAX_PAID_CALLS:'1', ARK_API_KEY:dummyKey, VERCEL_OIDC_TOKEN:'unrelated-test-token'};

test('only an authorized request starts a private workspace and launch cannot leak provider credentials', async () => {
  let opened = 0;
  const handler = createOpenHandler({env,open:async ()=>{opened++;return origin;}});
  const request = headers => new Request('https://zeno-fixture.vercel.app/api/open',{headers});
  assert.equal((await handler(request({}))).status,401);
  assert.equal((await handler(request({authorization,'sec-fetch-site':'cross-site'}))).status,403);
  assert.equal(opened,0);
  const result = await handler(request({authorization}));
  assert.equal(opened,1);
  assert.equal(result.status,302);
  assert.equal(result.headers.get('location'),origin+'/');
  assert.equal(result.headers.get('cache-control'),'private, no-store');
  assert.equal((await createOpenHandler({env:{},open:()=>assert.fail()})(request({authorization}))).status,503);
  const failed = await createOpenHandler({env,open:async()=>{throw Error(dummyKey);}})(request({authorization}));
  assert.equal(failed.status,503);
  assert.doesNotMatch(await failed.text(),new RegExp(dummyKey));
  assert.deepEqual(config.redirects,[{source:'/',destination:'/api/open',permanent:false}]);
  assert.doesNotMatch(JSON.stringify(config),new RegExp(dummyKey));
});

test('Sandbox receives only whitelisted application files and the scoped runtime settings through stdin', async () => {
  const settings = deploymentSettings(env);
  const preview = deploymentSettings({...env,VERCEL_ENV:'preview',VERCEL_GIT_COMMIT_REF:'codex/vercel'});
  assert.notEqual(settings.name,preview.name);
  assert.deepEqual(preview.providerEnv,{ZENO_MAX_PAID_CALLS:'0'});
  assert.deepEqual(settings.providerEnv,{ZENO_MAX_PAID_CALLS:'1',ARK_API_KEY:dummyKey});
  let started = false;
  let stdin;
  const session = {
    domain:port=>{assert.equal(port,4173);return origin;},
    async writeFiles(files) {
      assert.ok(files.some(file=>file.path.endsWith('/backend/gateway.mjs')));
      assert.ok(files.some(file=>file.path.endsWith('/src/app.js')));
      for (const file of files) {
        assert.doesNotMatch(file.path,/\.env|\.sqlite|\.git|test-results/);
        assert.ok(!file.content.includes(Buffer.from(dummyKey)));
      }
    },
    async runCommand(options) {
      if (options.cmd==='test') return {exitCode:1};
      if (options.cmd==='mv' || options.cmd==='rm') return {exitCode:0};
      assert.equal(options.cmd,'node');
      assert.equal(options.stdin,true);
      assert.ok(!JSON.stringify(options).includes(dummyKey));
      assert.ok(!JSON.stringify(options).includes(password));
      return {async writeStdin(value){stdin=JSON.parse(value);},async closeStdin(){started=true;}};
    },
  };
  const sdk = {
    async getOrCreate(options){assert.equal(options.persistent,true);assert.equal(options.resume,false);},
    async get(options){assert.equal(options.resume,true);return {currentSession:()=>session};},
  };
  const request = async (_url,options)=>{
    assert.equal(options.headers.authorization,authorization);
    if (!started) return new Response(null,{status:503});
    return new Response(revision);
  };
  assert.equal(await openSandbox(settings,{sdk,request}),origin);
  assert.deepEqual(stdin,{origin,password,revision,providerEnv:settings.providerEnv});
  assert.equal(await openSandbox(settings,{sdk,request}),origin);
});

test('hosted gateway rejects anonymous or foreign reads and writes, keeps data across restarts and redacts provider errors', async t => {
  const directory = await mkdtemp(join(tmpdir(),'zeno-hosted-'));
  const servers = [];
  t.after(async()=>{
    for (const server of servers) {
      await new Promise(resolve=>server.close(resolve));
      await server.closeGateway();
    }
    await rm(directory,{recursive:true,force:true});
  });
  let providerCalls = 0;
  async function start() {
    const server = createHostedServer({origin,password,revision,directory,
      env:deploymentSettings(env).providerEnv,upstream:async (_url,options)=>{
        providerCalls++;
        assert.equal(options.headers.authorization,'Bearer '+dummyKey);
        return new Response(JSON.stringify({error:dummyKey}),{status:429,
          headers:{'content-type':'application/json','x-request-id':dummyKey}});
      }});
    servers.push(server);
    await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
    return (path,{method='GET',auth=true,from,body,type='application/json'}={})=>new Promise((resolve,reject)=>{
      const request=send({hostname:'127.0.0.1',port:server.address().port,path,method,
        headers:{host:new URL(origin).host,...(auth&&{authorization}),...(from&&{origin:from}),...(body&&{'content-type':type})}},
      async response=>{
        const chunks=[];
        for await(const chunk of response) chunks.push(chunk);
        resolve(new Response(Buffer.concat(chunks),{status:response.statusCode,headers:response.headers}));
      });
      request.on('error',reject);
      request.end(body);
    });
  }
  const request = await start();
  assert.equal((await request('/api/workspace/projects',{auth:false})).status,401);
  assert.equal((await request('/api/models',{from:'https://unrelated.invalid'})).status,403);
  assert.equal((await request('/api/workspace/configure',{method:'POST',from:origin,body:'{}'})).status,404);
  const models = await (await request('/api/models')).text();
  assert.doesNotMatch(models,new RegExp(dummyKey));
  assert.ok(JSON.parse(models).find(model=>model.id==='seedream-4').ready);
  const blob = Buffer.from('test workspace asset');
  const hash = createHash('sha256').update(blob).digest('hex');
  const path = '/api/workspace/asset/'+hash;
  assert.equal((await request(path,{method:'PUT',body:blob,type:'application/octet-stream'})).status,403);
  assert.equal((await request(path,{method:'PUT',from:origin,body:blob,type:'application/octet-stream'})).status,200);
  const id = 'req_hosted-test-001';
  const job = {version:1,id,operation:'image.generate',model:'seedream-4',prompt:'fixture',approved:true,
    context:[],imageAssets:[],output:{count:1,ratio:'auto'}};
  const accepted = await request('/api/jobs',{method:'POST',from:origin,body:JSON.stringify(job)});
  assert.equal(accepted.status,202,await accepted.text());
  let result;
  for(let i=0;i<8;i++) {
    result=await (await request('/api/jobs/'+id)).text();
    if(JSON.parse(result).status==='error')break;
  }
  assert.equal(JSON.parse(result).status,'error');
  assert.equal(providerCalls,1);
  assert.doesNotMatch(result,new RegExp(dummyKey));
  const previous = servers.pop();
  await new Promise(resolve=>previous.close(resolve));
  await previous.closeGateway();
  const reopened = await start();
  assert.deepEqual(Buffer.from(await (await reopened(path)).arrayBuffer()),blob);
  assert.equal(JSON.parse(await (await reopened('/api/jobs/'+id)).text()).status,'error');
  assert.equal(providerCalls,1);
});
