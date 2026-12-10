import test from 'node:test';
import assert from 'node:assert/strict';
import {cp, writeFile} from 'node:fs/promises';
import {setTimeout as delay} from 'node:timers/promises';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {temporary} from './provider-fixture.mjs';

function request(server, url, method='GET') {
  return new Promise(resolve => {
    let status, headers;
    server.emit('request',{url,method},{
      writeHead(code, responseHeaders) {status=code;headers=responseHeaders;},
      end(body) {resolve({status,headers,body:body?.toString()});}
    });
  });
}

test('a running gateway serves one HTML, script and asset snapshot until restart', async t => {
  const directory = await temporary(t,'zeno-snapshot');
  await Promise.all(['package.json','server.mjs','src','backend','assets'].map(name =>
    cp(new URL('../'+name,import.meta.url),join(directory,name),{recursive:true})));
  const {createZenoServer} = await import(pathToFileURL(join(directory,'server.mjs')).href);
  const entrypoints = ['/index.html','/src/app.js','/assets/snapshot-release.txt'];
  const publish = release => Promise.all(entrypoints.map(pathname => writeFile(
    join(directory,pathname.slice(1)),pathname+' '+release)));

  await publish('first');
  const old = createZenoServer({directory:join(directory,'gateway-v1'),env:{}});
  t.after(() => old.closeGateway());
  await publish('second');
  await writeFile(join(directory,'src','next-only.js'),'new entrypoint');

  assert.equal((await request(old,'/')).body,'/index.html first');
  assert.equal((await request(old,'/__zeno-dev/revision')).status,404);
  const docs = await request(old,'/docs/');
  assert.equal(docs.status,200);
  assert.match(docs.headers['Content-Type'],/^text\/html/);
  assert.equal((await request(old,'/docs')).body,docs.body);
  assert.equal((await request(old,'/docs/DEPLOYMENT.md')).status,404);
  for (const [,path] of docs.body.matchAll(/(?:src|href)="(\/[^"]*)"/g)) {
    assert.equal((await request(old,path)).status,200,path);
  }
  for (const pathname of entrypoints) {
    const reply = await request(old,pathname+'?reload=1');
    assert.equal(reply.status,200);
    assert.equal(reply.headers['Cache-Control'],'no-store');
    assert.equal(reply.body,pathname+' first');
  }
  assert.equal((await request(old,'/src/next-only.js')).status,404);
  const head = await request(old,'/src/app.js','HEAD');
  assert.equal(head.status,200);
  assert.equal(head.body,undefined);

  await old.closeGateway();
  const restarted = createZenoServer({directory:join(directory,'gateway-v2'),env:{}});
  t.after(() => restarted.closeGateway());
  for (const pathname of entrypoints) assert.equal((await request(restarted,pathname)).body,pathname+' second');
  assert.equal((await request(restarted,'/src/next-only.js')).body,'new entrypoint');
  assert.equal((await request(restarted,'/backend/gateway.mjs')).status,404);
});

test('development publishes frontend changes within the running server', async t => {
  const directory = await temporary(t,'zeno-dev');
  await Promise.all(['package.json','server.mjs','src','backend','assets','index.html'].map(name =>
    cp(new URL('../'+name,import.meta.url),join(directory,name),{recursive:true})));
  const {createZenoServer} = await import(pathToFileURL(join(directory,'server.mjs')).href);
  const workspace = join(directory,'workspace');
  const server = createZenoServer({development:true,directory:workspace,env:{}});
  t.after(async()=>{server.close();await server.closeGateway();});

  const revisionPath = '/__zeno-dev/revision';
  const revision = (await request(server,revisionPath)).body;
  for (const pathname of ['/','/docs/']) {
    const page = await request(server,pathname);
    assert.ok(page.body.includes(`data-revision="${revision}"`));
  }
  const relativePath = '/src/dev-reload-probe.js';
  await writeFile(join(directory,relativePath.slice(1)), '// saved in development');
  for (let attempt=0;attempt<80;attempt++) {
    if((await request(server,revisionPath)).body!==revision)break;
    await delay(50);
  }
  assert.notEqual((await request(server,revisionPath)).body,revision);
  assert.equal((await request(server,relativePath)).body,'// saved in development');
  assert.equal((await request(server,'/backend/gateway.mjs')).status,404);
});
