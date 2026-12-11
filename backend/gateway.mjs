import {generateVideo} from './video.mjs';
import {publicRequest} from './public-https.mjs';
import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {MODELS, allowedRatios, imageSize} from '../src/registry.js';
import {buildOperationPlan,MAX_GATEWAY_JOB_BYTES} from '../src/operation.js';
import {callProvider, mapUpstream, managedProfiles, providerRegistry, resultFromUpstream} from './adapters.mjs';
import {atomicPrivate, createProviderStore} from './provider-store.mjs';
import {createProviderAdmin, resolveBinding} from './provider-admin.mjs';
import {balance, cases, liveGrant, usageFor} from './grants.mjs';
import {createTestRunner} from './test-runner.mjs';
import {acquireGatewayWriter} from './gateway-writer.mjs';

const png = Buffer.from('89504e470d0a1a0a0000000d49484452','hex');
const maxAssetBytes = 16 * 1024 * 1024;
const errorCodes = {400:'invalid_request',401:'invalid_session',403:'forbidden',404:'not_found',409:'conflict',
  413:'payload_too_large',415:'invalid_content_type',423:'vault_locked',429:'limit_reached',503:'unavailable'};
const hash = data => createHash('sha256').update(data).digest('hex');
const assetId = value => typeof value === 'string' && /^[a-f0-9]{64}$/.test(value);
const jobId = value => typeof value === 'string' && /^req_[a-z0-9-]{8,64}$/i.test(value);
const bounded = (value, max) => typeof value === 'string' && value.length <= max;

class RequestError extends Error {
  constructor(status, message) {
    super(message);
    this.status = status;
  }
}
function requireValue(condition, message, status = 400) {
  if (!condition) throw new RequestError(status, message);
}

async function body(req, contentType, limit) {
  requireValue(req.headers['content-type']?.split(';')[0] === contentType, '请求格式不受支持', 415);
  requireValue(Number(req.headers['content-length'] || 0) <= limit, '请求超过大小上限', 413);
  let length = 0;
  let oversized = false;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) oversized = true;
    if (!oversized) chunks.push(chunk);
  }
  requireValue(!oversized, '请求超过大小上限', 413);
  return Buffer.concat(chunks);
}

function asJson(bytes) {
  try {return JSON.parse(bytes.toString('utf8'));} catch {throw new RequestError(400, '无效 JSON');}
}

function pngDimensions(bytes) {
  requireValue(bytes.length >= 33 && bytes.subarray(0,16).equals(png), '仅接收 PNG 图片');
  const width = bytes.readUInt32BE(16);
  const height = bytes.readUInt32BE(20);
  requireValue(width > 0 && height > 0 && width <= 4096 && height <= 4096 && width * height <= 4_300_000, 'PNG 尺寸超限');
  return [width, height];
}

function validate(request, model) {
  requireValue(request?.version === 1 && jobId(request.id), '无效请求 ID 或协议版本');
  requireValue(model.operations.includes(request.operation), '模型不支持该任务类型');
  requireValue(bounded(request.prompt, 3000) && request.prompt.trim(), '请输入 1–3000 字的指令');
  requireValue(request.output?.count === 1 && allowedRatios.includes(request.output?.ratio), '仅支持单张输出');
  requireValue(Array.isArray(request.context) && request.context.length <= 30 && request.context.every(item =>
    item && bounded(item.title, 120) && (item.text === undefined || bounded(item.text, 2000))), '引用上下文超限');
  requireValue(request.creativeContext === undefined || bounded(request.creativeContext, 1000), '风格约束超限');
  requireValue(request.bindings === undefined || (Array.isArray(request.bindings) && request.bindings.length <= 20 &&
    request.bindings.every(binding => binding && ['point','bbox',undefined].includes(binding.kind) && bounded(binding.intent, 160) && Array.isArray(binding.region) &&
      binding.region.length === 4 && binding.region.every(n => Number.isFinite(n) && n >= 0 && n <= 1))), '无效区域绑定');
  requireValue(Array.isArray(request.imageAssets) && request.imageAssets.every(assetId), '无效图像资产');
  requireValue(request.imageAssets.length <= model.references + (request.operation === 'image.edit' ? 1 : 0), '参考图数量超限');
  requireValue(request.operation !== 'image.edit' || request.imageAssets.length >= 1, '缺少编辑目标');
  requireValue(!request.maskAsset || (request.operation === 'image.edit' && model.mask === 'native' && assetId(request.maskAsset)), '无效蒙版资产');
  requireValue(request.operation !== 'image.edit' || model.mask !== 'native' || request.maskAsset, '缺少编辑蒙版');
  if (request.operation === 'image.edit') {
    requireValue(Array.isArray(request.transportSize) &&
      allowedRatios.slice(1).some(ratio => imageSize(model, ratio).join('x') === request.transportSize.join('x')), '不支持的编辑尺寸');
  } else requireValue(request.transportSize === undefined, '此任务不接受自定义尺寸');
  if(request.planVersion!==undefined){
    requireValue(request.planVersion===1 && Array.isArray(request.referenceIds) && Array.isArray(request.annotations), '无效操作计划');
    const source=request.context.find(item=>item.id===request.sourceId&&item.kind==='image');
    if(request.operation==='image.edit'){
      requireValue(source&&Number.isInteger(source.pixelWidth)&&Number.isInteger(source.pixelHeight)&&
        source.pixelWidth>0&&source.pixelHeight>0&&source.pixelWidth*source.pixelHeight<=40e6, '无效编辑源尺寸');
    }
    let plan;
    try {plan=buildOperationPlan(request,model,source);}
    catch {throw new RequestError(400,'无效操作计划');}
    requireValue(!plan.error,plan.error);
    requireValue(request.imageAssets.length===request.referenceIds.length+(source?1:0), '引用素材与上传顺序不一致');
    requireValue(JSON.stringify(request.bindings)===JSON.stringify(plan.request.plan?.bindings)&&
      JSON.stringify(request.transportSize)===JSON.stringify(plan.request.plan?.transportSize), '区域绑定或坐标与操作计划不一致');
  }
}

const json = (res, status, value) => {
  res.writeHead(status, {'content-type':'application/json; charset=utf-8','cache-control':'no-store','x-content-type-options':'nosniff'});
  res.end(JSON.stringify(value));
};

function modelLimits(raw, providers) {
  if (!raw?.trim()) return null;
  const parsed = JSON.parse(raw);
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    throw Error('ZENO_MODEL_CALL_LIMITS 必须是模型 ID 到累计次数的 JSON 对象');
  }
  const limits = Object.entries(parsed);
  if (!limits.length || !limits.every(([id, limit]) =>
    (providers.has(id) || managedProfiles.some(item=>item.id===id)) && Number.isInteger(limit) && limit >= 1 && limit <= 100)) {
    throw Error('ZENO_MODEL_CALL_LIMITS 包含无效模型或次数');
  }
  return new Map(limits);
}

export function createGateway({directory, service, env = process.env, upstream, timeoutMs = 150_000, videoTimeoutMs = 900_000, adapters,
  now = Date.now, writeVault = atomicPrivate, writeJob = atomicPrivate}) {
  const {models,providers} = providerRegistry(env,MODELS,adapters);
  const maxCalls = Number(env.ZENO_MAX_PAID_CALLS);
  const selectedModel = env.ZENO_ONLY_MODEL?.trim();
  const limits = modelLimits(env.ZENO_MODEL_CALL_LIMITS, providers);
  const enabled = Number.isInteger(maxCalls) && maxCalls > 0 && maxCalls <= 100;
  const globalLimit = env.ZENO_MAX_PAID_CALLS === undefined ? Infinity : enabled ? maxCalls : 0;
  const jobs = new Map();
  let lastJobSequence = 0;
  const running = new Map();
  const assets = new Map();
  let initialized;
  let releaseWriter;
  let queue = Promise.resolve();
  let assetBytes = 0;
  const allowed = id => (!selectedModel || selectedModel === id) && (!limits || limits.has(id));
  const ready = (id, provider) => !!(enabled && provider?.key && provider?.reserve && allowed(id));
  const globalRemaining = () => Math.max(0, globalLimit - jobs.size);
  function remaining(id, staged = []) {
    if (!allowed(id)) return 0;
    const global = Math.max(0, globalRemaining() - staged.length);
    if (!limits) return global;
    let used = 0;
    for (const job of jobs.values()) if ((job.routeSnapshot?.profileId || job.model) === id) used++;
    for (const job of staged) if (job.routeSnapshot.profileId === id) used++;
    return Math.max(0, Math.min(global, (limits.get(id) || 0) - used));
  }
  let workspace;
  const store = createProviderStore(directory,{now,write:writeVault,workspace:service && (()=>workspace)});
  const evidence = upstream ? 'fixture' : 'live';
  const containsCredential = (value, key) => [key, ...[...providers.values()].map(item => item.key),
    ...(store.current()?.channels.map(channel => channel.key) || [])].some(secret => secret && value.includes(secret));
  function serialize(operation) {
    const task = queue.then(operation);
    queue = task.catch(() => {});
    return task;
  }
  const cancel = id => running.get(id)?.controller.abort('cancelled');
  const runs = createTestRunner({directory,now,jobs,lookup:resolveBinding,providerStore:store,admit,serialize,
    remaining,cancel,stageAsset,evidence,workspace:service && (()=>workspace)});
  const admin = createProviderAdmin({store,jobs,runs,serialize,now,upstream,evidence,remaining,globalRemaining,
    legacy:() => [...providers.keys()].filter(id => providers.get(id).key).map(id => ({
      id, label:models.get(id).name, remaining:ready(id,providers.get(id)) ? remaining(id) : 0,
    }))});

  async function record(job, resultBytes, inputs=[]) {
    if(workspace)workspace.transaction(()=>{
      const result=resultBytes?workspace.put(resultBytes):null;
      for(const bytes of inputs){
        const hash=workspace.put(bytes);
        workspace.run('INSERT OR IGNORE INTO inputs VALUES(?,?)',job.id,hash);
      }
      workspace.record('job',job,result);
    });
    else await writeJob(join(directory, job.id + '.json'), JSON.stringify(job));
    jobs.set(job.id, job);
  }
  function load() {
    return initialized ??= (async () => {
      releaseWriter = await acquireGatewayWriter(directory);
      workspace=await service?.open();
      const records=workspace?workspace.ledger('job'):[];
      if(!workspace)for (const file of await readdir(directory)) {
        const id = file.slice(0, -5);
        if (!file.endsWith('.json') || !jobId(id)) continue;
        const job = JSON.parse(await readFile(join(directory, file), 'utf8'));
        if (job.id !== id) throw Error('执行账本损坏');
        records.push(job);
      }
      for(const job of records){
        const id=job.id;
        if (Number.isSafeInteger(job.sequence)) lastJobSequence = Math.max(lastJobSequence,job.sequence);
        if (job.status === 'running') {
          await record({...job,status:'error',finishedAt:now(),error:'网关重启，远端执行与费用未知'});
        } else jobs.set(id, job);
      }
      await runs.load();
    })();
  }
  async function execute(job, provider, mapped, controller) {
    const video = job.operation==='video.generate';
    const timer = setTimeout(() => controller.abort('timeout'), video ? videoTimeoutMs : timeoutMs);
    let next,resultBytes;
    try {
      const response = video
        ? await generateVideo({...mapped,provider,signal:controller.signal,upstream})
        : await callProvider(mapped,provider.key,controller.signal,upstream || (provider.endpoint ? publicRequest : fetch));
      const {data,error,providerRequestId:rawId}=response;
      const providerRequestId = rawId && !containsCredential(rawId,provider.key) ? rawId : undefined;
      if (controller.signal.aborted) throw Error('执行中止');
      if (error) next = {...job,status:'error',error,providerRequestId};
      else if (video) {
        if(workspace)resultBytes=response.bytes;
        else await atomicPrivate(join(directory, job.id + '.video'),response.bytes);
        next = {...job,status:'success',result:{type:'video',contentType:response.contentType},providerRequestId};
      }
      else {
        const result = provider.decode ? provider.decode(data) : resultFromUpstream(provider.profileId || job.model, data);
        if (result.type === 'image') {
          let metrics;
          if (job.caseId) {
            const dimensions = pngDimensions(result.bytes);
            requireValue(dimensions.join('x') === job.expectedSize?.join('x'), '样例输出尺寸与模板不符');
            metrics = {width:dimensions[0], height:dimensions[1], sha256:hash(result.bytes)};
          }
          if(workspace)resultBytes=result.bytes;
          else await atomicPrivate(join(directory, job.id + '.image'), result.bytes);
          next = {...job,status:'success',result:{type:'image',contentType:result.contentType,metrics},providerRequestId};
        } else {
          requireValue(!containsCredential(JSON.stringify(result),provider.key), '供应商返回了受保护数据');
          next = {...job,status:'success',result,providerRequestId};
        }
      }
    } catch {
      next = controller.signal.aborted
        ? {...job,status:controller.signal.reason === 'timeout' ? 'error' : 'cancelled',
            error:controller.signal.reason === 'timeout' ? '等待超时，远端执行与费用未知' : '本地已停止等待，远端执行与费用未知'}
        : {...job,status:'error',error:'供应商响应无法处理或连接失败，实际费用未知'};
    } finally {
      clearTimeout(timer);
    }
    try {
      if (controller.signal.aborted && next.status === 'success') {
        next = {...job,status:'cancelled',error:'本地已停止等待，远端执行与费用未知'};
      }
      await record({...next,finishedAt:now()},next.status==='success'?resultBytes:null);
    } catch {
      jobs.set(job.id, {...job,status:'error',error:'本地执行记录保存失败，远端执行与费用未知'});
    } finally {
      running.delete(job.id);
    }
  }

  async function admit(request, token, test) {
    const managed = typeof request?.model === 'string' && !models.has(request.model) && request.model.startsWith('m-');
    const catalog = managed ? store.authorize(token,!test) : undefined;
    const signature = hash(JSON.stringify(request));
    const earlier = jobs.get(request?.id);
    if (earlier) {
      requireValue(earlier.signature === signature, '请求 ID 已被不同内容使用', 409);
      return earlier;
    }
    const route = managed ? resolveBinding(request.model, catalog) : undefined;
    const model = managed ? route?.descriptor : models.get(request?.model);
    const provider = managed ? route?.provider : providers.get(model?.id);
    let rule, grant, routeSnapshot, direct;
    if (managed) {
      requireValue(!['approved','purpose','reserveMicros','runId','caseId','billing','profileId','routeSnapshot','upstreamModel','host','url','endpoint','maxTokens']
        .some(field => Object.hasOwn(request,field)), '请求包含服务端保留字段');
      requireValue(route && provider.key && route.channel.enabled && route.binding.enabled && !model.candidate,
        '原渠道或模型不可用，请检查设置或重新选择', 409);
      requireValue(request.routeRevision === model.routeRevision, '渠道配置已变更，请更新模型后重试', 409);
      requireValue(request.planVersion === 1, '当前渠道需要有效的操作计划');
      if (request.canvasAccess !== undefined) {
        requireValue(!test && request.grantId === undefined && typeof request.canvasAccess === 'string' &&
          route.binding.canvasAccess === request.canvasAccess, '画布调用权限已变更，请重新启用', 403);
        direct = true;
      } else {
        grant = catalog.grants.find(item => item.id === request.grantId);
        rule = grant?.routes.find(item => item.bindingId === model.id);
        requireValue(grant?.purpose === (test ? 'test' : 'create') && liveGrant(grant,now()) &&
          rule?.routeRevision === model.routeRevision && rule.operations.includes(request.operation) &&
          (!test || rule.caseIds.includes(test.caseId) && cases.some(sample =>
            sample.id === test.caseId && sample.operation === request.operation)), '缺少当前用途与操作的有效授权', 403);
        requireValue(balance(grant,rule,usageFor(grant,jobs.values())) > 0, '当前授权预留或调用次数已用完', 429);
      }
      const inFlight = [...running.keys()].filter(id=>jobs.get(id)?.routeSnapshot?.channelId===route.channel.id).length;
      requireValue(inFlight < (route.channel.concurrency ?? 2),'渠道并发已满，请等待其他任务结束后重试。本次未预留。',429);
      routeSnapshot = {channelId:route.channel.id, channelLabel:route.channel.label, bindingId:model.id, profileId:model.profileId,
        upstreamModel:model.upstreamModel, revision:model.routeRevision, host:model.host};
    } else {
      requireValue(!test && !request?.grantId && !request?.purpose && !request?.routeRevision &&
        request?.canvasAccess === undefined, '旧版模型仅接受环境配置授权', 403);
      requireValue(model && ready(model.id, provider), '当前模型尚未启用或缺少预算配置', 503);
      requireValue(request.approved === true, '该请求需要费用授权', 403);
    }
    validate(request, model);
    requireValue(remaining(managed ? model.profileId : model.id) > 0, '当前模型的网关授权调用次数已用完', 429);
    const getAsset = key => {
      const asset = assets.get(key);
      requireValue(asset && asset.expires > now(), '上传的图像资产已失效，请重新执行', 409);
      return asset;
    };
    const inputs = request.imageAssets.map(getAsset);
    const mask = request.maskAsset && getAsset(request.maskAsset);
    if (request.operation === 'image.edit') {
      requireValue(inputs[0].size.join('x') === request.transportSize.join('x'), '目标图和编辑坐标尺寸不同');
      if (mask) requireValue(mask.size.join('x') === inputs[0].size.join('x') && mask.bytes.length < 4 * 1024 * 1024, '蒙版尺寸无效');
    }
    const encode = provider.encode || mapUpstream;
    const images = inputs.map(input => input.bytes);
    const mapped = request.operation==='video.generate' ? {request,images} : encode(request,provider,images,mask?.bytes);
    const job = {id:request.id, status:'running', model:model.id, signature, createdAt:now(),
      sequence:lastJobSequence+1, operation:request.operation, evidence,
      billing:{estimated:direct ? null : rule ? rule.reserveMicros / 1e6 : provider.reserve, actual:null,
        currency:grant?.currency || provider.currency || model.currency,
        source:direct ? 'provider-billing' : provider.priceSource || 'operator-reservation'},
      ...(managed && {purpose:grant?.purpose || 'create', routeSnapshot}),
      ...(rule && {grantId:grant.id, reserveMicros:rule.reserveMicros}),
      ...(test && {...test, expectedSize:request.transportSize || (request.operation === 'image.generate' ?
        imageSize(model, request.output.ratio) : undefined)})};
    await record(job,null,mask?[...images,mask.bytes]:images);
    lastJobSequence = job.sequence;
    const controller = new AbortController();
    const done = execute(job, provider, mapped, controller);
    running.set(job.id, {controller,done});
    return job;
  }

  function stageAsset(bytes) {
    const size = pngDimensions(bytes);
    for (const [id, asset] of assets) if (asset.expires <= now()) {
      assetBytes -= asset.bytes.length;
      assets.delete(id);
    }
    const id = hash(bytes);
    if (!assets.has(id)) {
      requireValue(assets.size < 60 && assetBytes + bytes.length <= 96 * 1024 * 1024, '临时素材空间已满', 429);
      assetBytes += bytes.length;
    }
    assets.set(id,{bytes,size,expires:now() + 10 * 60_000});
    return {id,width:size[0],height:size[1]};
  }
  const handle = async (req, res, path) => {
    try {
      const host = req.headers.host;
      const actualPort = req.socket.localPort;
      requireValue(/^(127\.0\.0\.1|localhost)(:\d+)?$/.test(host || '') &&
        Number(host.split(':')[1] || 80) === actualPort &&
        (!req.headers.origin || req.headers.origin === 'http://' + host) &&
        req.headers['sec-fetch-site'] !== 'cross-site', '只接受本机同源请求', 403);
      const token = req.headers['x-zeno-session'];
      const strictOrigin = () => requireValue(req.headers.origin === 'http://' + host, '写入需要本机同源页面', 403);
      if(service && path.startsWith('/api/workspace/')){
        if(req.method!=='GET')strictOrigin();
        await load();
        const epoch=workspace.setting('epoch');
        requireValue(!req.headers['x-zeno-workspace']||req.headers['x-zeno-workspace']===epoch,'工作空间已切换，请刷新后重新打开',409);
        res.setHeader('x-zeno-workspace',epoch);
        const value=await service.handle(path.slice('/api/workspace/'.length),req.method,new URL(req.url,'http://'+host).searchParams,
          (type,limit)=>body(req,type,limit));
        if(Buffer.isBuffer(value)){
          res.writeHead(200,{'content-type':'application/octet-stream','cache-control':'no-store','x-content-type-options':'nosniff'});
          return res.end(value);
        }
        return json(res,200,value);
      }
      if (path.startsWith('/api/admin/')) {
        requireValue(!req.headers['sec-fetch-site'] || req.headers['sec-fetch-site'] === 'same-origin', '只接受本机同源页面', 403);
        const isRead = req.method === 'GET';
        if (!isRead) strictOrigin();
        const input = isRead ? {} : asJson(await body(req,'application/json',MAX_GATEWAY_JOB_BYTES));
        requireValue(input && typeof input === 'object' && !Array.isArray(input), '无效管理参数');
        await load();
        return json(res,200,await admin.handle(path.slice(11),req.method,token,req.headers['if-match'],input,
          new URL(req.url,'http://' + host).searchParams));
      }
      if (req.method === 'GET' && path === '/api/models') {
        if (enabled || token) await load();
        const catalog = token ? store.authorize(token) : undefined;
        if (evidence === 'fixture') res.setHeader('x-zeno-evidence',evidence);
        if (catalog) res.setHeader('x-zeno-default', catalog.defaultBindingId);
        return json(res,200,[...[...models.values()].map(item => {
          const provider = providers.get(item.id);
          return provider ? {...item,ready:ready(item.id,provider),configured:!!provider.key,
            excluded:!allowed(item.id),priceSource:provider.priceSource,
            reserve:provider.reserve,remaining:ready(item.id,provider) ? remaining(item.id) : 0} : item;
        }), ...admin.publicModels(catalog)]);
      }
      if (req.method === 'POST' && path === '/api/assets') {
        if (token) { strictOrigin(); store.authorize(token,true); }
        else requireValue([...providers].some(([id,provider]) => ready(id,provider)), '当前未启用外部模型', 503);
        const bytes = await body(req, 'image/png', maxAssetBytes);
        return json(res,201,stageAsset(bytes));
      }
      if (req.method === 'POST' && path === '/api/jobs') {
        const request = asJson(await body(req,'application/json',MAX_GATEWAY_JOB_BYTES));
        if (typeof request?.model === 'string' && request.model.startsWith('m-') && !models.has(request.model)) strictOrigin();
        await load();
        return json(res,202,await serialize(() => admit(request,token)));
      }
      const [,id,action] = path.match(/^\/api\/jobs\/([^/]+)(?:\/(result|cancel))?$/) || [];
      requireValue(jobId(id), '端点不存在', 404);
      await load();
      const job = jobs.get(id);
      requireValue(job, '执行记录不存在', 404);
      if (req.method === 'GET' && !action) return json(res,200,job);
      if (req.method === 'POST' && action === 'cancel') {
        await body(req,'application/json',256);
        if (job.purpose) strictOrigin();
        cancel(id);
        return json(res,202,{status:job.status,acknowledged:true});
      }
      if (req.method === 'GET' && action === 'result' && job.status === 'success' && ['image','video'].includes(job.result.type)) {
        const bytes = workspace?workspace.result(id):await readFile(join(directory,id + '.' + job.result.type));
        res.writeHead(200,{'content-type':job.result.contentType,'cache-control':'no-store','x-content-type-options':'nosniff'});
        return res.end(bytes);
      }
      return json(res,404,{error:'端点或结果不存在'});
    } catch (error) {
      if (!error.status) console.error('Zeno gateway: local processing failure');
      if (!res.headersSent) json(res,error.status || 500,{error:error.status ? error.message : '本地网关处理失败',
        code:error.status ? error.code || errorCodes[error.status] : 'gateway_error'});
      else res.end();
    }
  };
  let closing;
  handle.close = () => closing ??= (async () => {
    await initialized?.catch(() => {});
    await queue;
    runs.stopAll('网关已关闭');
    store.lock();
    const pending = [...running.values()];
    for (const {controller} of pending) controller.abort('cancelled');
    await Promise.all([runs.settled(), ...pending.map(item => item.done)]);
    await service?.close();
    await releaseWriter?.();
  })();
  return handle;
}
