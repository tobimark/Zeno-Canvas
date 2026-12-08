import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {Readable} from 'node:stream';
import {setTimeout as wait} from 'node:timers/promises';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {createGateway} from '../backend/gateway.mjs';
import {officialTemplates} from '../backend/adapters.mjs';

export const password = 'vault-fixture-password-only';
export const apiKey = 'api-fixture-secret-only';
export const origin = 'http://127.0.0.1:4173';

export async function temporary(t, prefix) {
  const root = fileURLToPath(new URL('../test-results/',import.meta.url));
  await mkdir(root,{recursive:true});
  const directory = await mkdtemp(join(root,prefix+'-'));
  t.after(() => rm(directory,{force:true,recursive:true}));
  return directory;
}

export function client(gateway) {
  return async (method,path,value,headers={}) => {
    const bytes = Buffer.isBuffer(value) ? value : value === undefined ? undefined : Buffer.from(JSON.stringify(value));
    const req = Readable.from(bytes ? [bytes] : []);
    req.method = method;
    req.url = path;
    req.socket = {localPort:4173};
    req.headers = {host:'127.0.0.1:4173',...(method !== 'GET' && {origin}),
      ...(bytes && {'content-type':Buffer.isBuffer(value) ? 'image/png' : 'application/json',
        'content-length':String(bytes.length)}),...headers};
    const res = {
      setHeader(name,value) {this.headers = {...this.headers,[name]:value};},
      writeHead(status, headers) {this.status=status;this.headers={...this.headers,...headers};this.headersSent=true;},
      end(body) {this.body = this.headers['content-type'].startsWith('application/json') ? JSON.parse(body) : body;},
    };
    await gateway(req,res,path.split('?')[0]);
    return res;
  };
}

export function nodeResponse(text = '入口') {
  return Response.json({status:'completed',output:[{content:[{type:'output_text',text:JSON.stringify({
    title:'结构化样例',nodes:[{kind:'rect',text}],
  })}]}]});
}

export function session(call,token) {
  return (method,path,value,revision,overrides={}) => call(method,path,value,
    {'x-zeno-session':token,...(revision !== undefined && {'if-match':String(revision)}),...overrides});
}

export async function fixture(t, options = {}) {
  const directory = options.directory || await temporary(t,'mh01');
  const capture = [];
  const handlers = [];
  const create = overrides => {
    const gateway = createGateway({directory,env:{}, upstream:async (url, request) => {
      capture.push({url,method:request.method,key:request.headers.authorization});
      return nodeResponse();
    },...options,...overrides});
    handlers.push(gateway);
    return gateway;
  };
  const gateway = create();
  t.after(async () => {for (const handler of handlers) await handler.close();});
  const call = client(gateway);
  const started = await call('POST','/api/admin/init',{password});
  assert.equal(started.status,200,JSON.stringify(started.body));
  const send = session(call,started.body.token);
  return {directory,gateway,send,call,capture,create,token:started.body.token};
}

export const loadCatalog = async send => {
  const response = await send('GET','/api/admin/catalog');
  assert.equal(response.status,200,JSON.stringify(response.body));
  return response.body;
};

export function channelInput(profiles = ['openai-text'], key=apiKey, label='工作渠道') {
  const template = officialTemplates.find(item => Object.hasOwn(item.profiles,profiles[0]));
  return {providerId:template.id,label,enabled:true,credentialAction:'replace',writeOnlyKey:key,
    bindings:profiles.map(profileId => ({profileId,upstreamModel:template.profiles[profileId],label:profileId,enabled:true}))};
}

export async function addChannel(send,input) {
  const {revision} = await loadCatalog(send);
  const result = await send('POST','/api/admin/channels',input,revision);
  assert.equal(result.status,200,JSON.stringify(result.body));
  const catalog = await loadCatalog(send);
  return {channel:result.body,models:catalog.models.filter(item=>item.channelId===result.body.id),catalog};
}

export function grantInput(models, {purpose='create',calls=1,total='0.5',reserves,expiry=Date.now()+60_000} = {}) {
  const ids = {'image.generate':'gen-v1','image.edit':'edit-v1',diagram:'nodes-v1'};
  return {confirm:true,purpose,channelId:models[0].channelId,currency:models[0].currency,maxCalls:calls,maxAmount:total,expiresAt:expiry,
    routes:models.map((item,index) => {
      const operations = purpose === 'test' ? item.operations.filter(op=>ids[op]) : item.operations;
      return {bindingId:item.id,routeRevision:item.routeRevision,reserve:reserves?.[index] || '0.2',operations,
        ...(purpose === 'test' && {caseIds:operations.map(op=>ids[op])})};
    })};
}

export async function issue(send, input) {
  return send('POST','/api/admin/grants',input,(await loadCatalog(send)).revision);
}

export const jobFor = (model, grant, extra) => ({version:1,planVersion:1,id:'req_'+randomUUID(),model:model.id,
  operation:model.operations.includes('diagram') ? 'diagram' : 'image.generate',prompt:'生成测试结果',context:[],sourceId:null,
  output:{ratio:'1:1',count:1},annotations:[],referenceIds:[],imageAssets:[],routeRevision:model.routeRevision,grantId:grant?.id,...extra});

export async function until(fn, passes, attempts = 160) {
  for (let i=0;i<attempts;i++) {
    const data = await fn();
    if (passes(data)) return data;
    await wait(25);
  }
  assert.fail('Timed out waiting for fixture state');
}
