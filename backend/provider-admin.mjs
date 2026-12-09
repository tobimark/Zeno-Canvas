import {randomUUID} from 'node:crypto';
import {endpointBase} from './public-https.mjs';
import {allowedRatios, MODELS} from '../src/registry.js';
import {officialTemplates, compatibleTemplate, managedProfiles, probeOfficial} from './adapters.mjs';
import {balance, cases, invalidateGrants, issueGrant, liveGrant, usageFor} from './grants.mjs';
import {requireAdmin as ensure} from './provider-store.mjs';
import {historyPageSize, newestFirst, pageOffset} from './ledger-order.mjs';

const profiles = [...MODELS,...managedProfiles];
const templates = [...officialTemplates,compatibleTemplate].map(template => ({...template,
  presets:Object.entries(template.profiles).map(([id, upstreamModel]) => {
    const {name, operations, mask, references, detail} = profiles.find(model => model.id === id);
    return {id, upstreamModel, name, operations, mask, references, detail};
  })}));
const templateMap = new Map(templates.map(template => [template.id, template]));
const validModel = value => typeof value === 'string' && /^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,127}$/.test(value);
const label = value => {
  ensure(typeof value === 'string' && value.trim().length > 0 && value.length <= 48 && !/[\x00-\x1f\x7f]/.test(value), 400, '名称应为 1–48 个字符');
  return value.trim();
};
const channelPublic = ({id, providerId, endpoint, concurrency = 2, label, enabled, updatedAt, credentialUpdatedAt, revision, key, bindings}) =>
  ({id, providerId, endpoint, concurrency, label, enabled, updatedAt, credentialUpdatedAt, revision,
    credentialSource:'vault', configured:!!key, bindings:bindings.map(({canvasAccess, ...binding}) => binding)});

export function resolveBinding(id, catalog) {
  for (const channel of catalog?.channels || []) {
    const binding = channel.bindings.find(item => item.id === id);
    if (!binding) continue;
    const template = templateMap.get(channel.providerId);
    const builtin = profiles.find(item => item.id === binding.profileId);
    const candidate = !channel.endpoint && template.profiles[binding.profileId] !== binding.upstreamModel;
    const descriptor = {...builtin, ...binding, name:binding.label, managed:true, candidate,
      channelId:channel.id, channelLabel:channel.label, provider:template.name, host:channel.endpoint ? new URL(channel.endpoint).hostname : template.host, configured:!!channel.key,
      verification:candidate ? 'candidate' : 'unknown', currency:template.currency,
      routeRevision:[channel.routeVersion, binding.routeVersion, 1].join('.')};
    return {channel, binding, descriptor, provider:{key:channel.key, endpoint:channel.endpoint, maxTokens:binding.maxTokens, profileId:binding.profileId, model:binding.upstreamModel}};
  }
}

function saveChannel(catalog, id, input, now) {
  ensure(Object.keys(input).every(key => ['providerId','label','enabled','credentialAction','writeOnlyKey','bindings','endpoint','concurrency'].includes(key)),
    400, '渠道仅接受已注册模板和已知配置字段');
  const prior = id && catalog.channels.find(channel => channel.id === id);
  ensure(!id || prior, 404, '渠道不存在');
  ensure(prior || catalog.channels.length < 32, 409, '本机最多可配置 32 条渠道');
  const template = templateMap.get(input.providerId);
  ensure(template && (!prior || prior.providerId === template.id) && typeof input.enabled === 'boolean', 400, '无效供应商或渠道状态');
  ensure(['keep','replace','clear'].includes(input.credentialAction), 400, '请选择凭据操作');
  const newKey = input.writeOnlyKey;
  ensure(input.credentialAction === 'replace' ? typeof newKey === 'string' && /^[\x21-\x7e]{8,512}$/.test(newKey) : !newKey,
    400, 'Key 格式无效，或凭据操作互相冲突');
  const key = input.credentialAction === 'replace' ? newKey : input.credentialAction === 'clear' ? undefined : prior?.key;
  const compatible = template.id === 'compatible';
  ensure(compatible || input.endpoint === undefined,400,'官方模板不接受自定义地址');
  const endpoint = compatible ? endpointBase(input.endpoint) : undefined;
  const endpointChanged = prior && prior.endpoint !== endpoint;
  ensure(!endpointChanged || !prior.key || input.credentialAction !== 'keep',400,'修改基础地址时，请重新输入或清除 Key');
  const concurrency = input.concurrency ?? prior?.concurrency ?? 2;
  ensure(Number.isInteger(concurrency) && concurrency >= 1 && concurrency <= 8,400,'渠道并发数应为 1–8');
  const channelLabel = label(input.label);
  ensure(Array.isArray(input.bindings) && input.bindings.length <= 64, 400, '每条渠道最多配置 64 个模型');
  const pairs = new Set();
  const ids = new Set();
  const changed = new Set();
  const keys = [...catalog.channels.map(channel => channel.key), key].filter(Boolean);
  ensure(!endpoint || !keys.some(secret => endpoint.toLowerCase().includes(secret.toLowerCase())),400,'基础地址不能包含凭据');
  ensure(!keys.some(secret => channelLabel.includes(secret)), 400, '名称不能包含凭据');
  const bindings = input.bindings.map(row => {
    const preset = template.presets.find(item => item.id === row?.profileId);
    ensure(preset && validModel(row.upstreamModel) && typeof row.enabled === 'boolean' &&
      Object.keys(row).every(key => ['id','profileId','upstreamModel','label','enabled','routeVersion','defaultRatio','maxTokens'].includes(key)), 400, '型号或能力模板无效');
    const name = label(row.label);
    ensure(!keys.some(secret => name.includes(secret) || row.upstreamModel.includes(secret)), 400, '模型信息不能包含凭据');
    const pair = row.profileId + '/' + row.upstreamModel;
    ensure(!pairs.has(pair), 400, '渠道中已有相同的模型与能力模板');
    pairs.add(pair);
    const old = prior?.bindings.find(binding => binding.id === row.id);
    ensure(!row.id || (old && !ids.has(row.id) && old.profileId === row.profileId &&
      old.upstreamModel === row.upstreamModel), 400, '更换型号或能力时，请新增模型绑定');
    if (row.id) ids.add(row.id);
    const enabled = row.enabled && (compatible || preset.upstreamModel === row.upstreamModel);
    const image = preset.operations.some(op=>op.startsWith('image.'));
    const text = preset.operations.includes('text.generate');
    ensure(row.defaultRatio === undefined || image && allowedRatios.includes(row.defaultRatio),400,'不支持该模型默认比例');
    ensure(row.maxTokens === undefined || text && Number.isInteger(row.maxTokens) && row.maxTokens>=128 && row.maxTokens<=4096,
      400,'文本输出上限应为 128–4096');
    const defaultRatio = image ? row.defaultRatio || 'auto' : undefined;
    const tokenDefault = row.profileId==='openai-text' ? 1600 : 800;
    const maxTokens = text ? row.maxTokens ?? tokenDefault : undefined;
    const routeChanged = old && (old.enabled !== enabled || text && (old.maxTokens ?? tokenDefault)!==maxTokens ||
      image && (old.defaultRatio || 'auto')!==defaultRatio);
    if (routeChanged) changed.add(old.id);
    const canvasAccess = !routeChanged && old?.canvasAccess;
    return {id:old?.id || 'm-' + randomUUID(), profileId:row.profileId, upstreamModel:row.upstreamModel,
      ...(canvasAccess && {canvasAccess}),
      label:name, enabled, defaultRatio, maxTokens, routeVersion:old ? old.routeVersion + Number(routeChanged) : 1};
  });
  const credentialChanged = key !== prior?.key;
  const changedChannel = !!prior && (credentialChanged || endpointChanged || input.enabled !== prior.enabled);
  if (changedChannel) for (const binding of bindings) delete binding.canvasAccess;
  const channel = {id:prior?.id || 'ch-' + randomUUID(), providerId:template.id, label:channelLabel, enabled:input.enabled,
    key, endpoint, concurrency, credentialUpdatedAt:credentialChanged ? now : prior?.credentialUpdatedAt, updatedAt:now,
    revision:(prior?.revision || 0) + 1, routeVersion:(prior?.routeVersion || 0) + Number(!prior || changedChannel), bindings};
  if (prior) {
    for (const binding of prior.bindings) if (!ids.has(binding.id)) changed.add(binding.id);
    invalidateGrants(catalog, prior.id, changedChannel ? undefined : changed, now);
    catalog.channels[catalog.channels.indexOf(prior)] = channel;
    const selected = bindings.find(binding => binding.id === catalog.defaultBindingId);
    if (prior.bindings.some(binding => binding.id === catalog.defaultBindingId) &&
        (!channel.enabled || !channel.key || !selected?.enabled)) catalog.defaultBindingId = 'mock';
  } else catalog.channels.push(channel);
  return channelPublic(channel);
}

export function createProviderAdmin({store, jobs, runs, serialize, now, upstream, evidence, remaining, globalRemaining, legacy}) {
  const probes = new Map();
  function grants(catalog) {
    return catalog.grants.map(grant => {
      const used = usageFor(grant, jobs.values());
      const active = liveGrant(grant, now());
      return {...grant, active, usedCalls:used.calls, usedMicros:used.amount, routes:grant.routes.map(rule => {
        const route = resolveBinding(rule.bindingId, catalog);
        return {...rule, remaining:active && route ? Math.min(balance(grant, rule, used), remaining(route.descriptor.profileId)) : 0};
      })};
    });
  }
  function publicModels(catalog) {
    if (!catalog) return [];
    const approvals = grants(catalog).filter(grant => grant.active);
    const gatewayCalls = globalRemaining();
    return catalog.channels.flatMap(channel => channel.bindings.map(binding => {
      const {descriptor} = resolveBinding(binding.id, catalog);
      const approval = purpose => approvals.find(grant => grant.purpose === purpose &&
        grant.routes.some(rule => rule.bindingId === binding.id));
      const create = approval('create'), test = approval('test');
      const rule = create?.routes.find(item => item.bindingId === binding.id);
      const testRule = test?.routes.find(item => item.bindingId === binding.id);
      const limit = remaining(binding.profileId);
      const candidateLimits = rule && {
        grantCalls:Math.max(0, create.maxCalls - create.usedCalls),
        grantMicros:Math.max(0, create.maxMicros - create.usedMicros),
        ...(Number.isFinite(limit) && {profileCalls:limit}),
        ...(Number.isFinite(gatewayCalls) && {gatewayCalls}),
      };
      const direct = !rule && binding.canvasAccess;
      const blockedReason = !descriptor.configured ? '缺少 Key' : !channel.enabled || !binding.enabled ? '已停用' :
        descriptor.candidate ? '候选型号，等待适配核实' : limit === 0 ? '网关限制已达上限' :
        rule ? (!rule.remaining ? '创作额度已用完' : undefined) : direct ? undefined : '请先启用画布调用';
      // Authorization IDs are routing references. They are only sent to a valid in-memory session.
      return {...descriptor, ready:!blockedReason, blockedReason, canvasAccess:direct || undefined,
        remaining:direct ? (Number.isFinite(limit) ? limit : undefined) : rule?.remaining || 0, createRemaining:rule?.remaining || 0,
        testRemaining:testRule?.remaining || 0, reserve:rule && rule.reserveMicros / 1e6,
        createOperations:direct ? descriptor.operations : rule?.operations, grantId:create?.id, candidateLimits};
    }));
  }
  async function probe(token, channelId, revision, input) {
    ensure(Object.keys(input).every(key => key === 'channelRevision'), 400, '探测仅使用已保存的渠道');
    const catalog = store.authorize(token, true);
    ensure(revision === String(catalog.revision), 409, '请刷新已保存配置');
    const channel = catalog.channels.find(item => item.id === channelId);
    ensure(channel?.revision === input.channelRevision && channel?.enabled, 409, '请先保存并启用渠道');
    const template = templateMap.get(channel.providerId);
    const at = now();
    if (!template.probe) return {state:'local', at, elapsedMs:0, ids:[], evidence:'local',
      message:channel.key ? '本机配置有效，模板没有已核实的只读试连接口' : '本机配置缺少 Key，模板没有已核实的只读试连接口'};
    ensure(channel.key, 409, '请先保存 Key');
    let cached = probes.get(channelId);
    if (cached?.revision !== channel.revision) {
      cached = {revision:channel.revision, calls:[]};
      probes.set(channelId, cached);
    }
    const finish = result => {
      const latest = store.authorize(token);
      ensure(latest.channels.some(item => item.id === channelId && item.revision === channel.revision), 409, '渠道已变更，已忽略旧探测结果');
      return {...result, ids:result.ids.filter(id => !latest.channels.some(item => item.key && id.includes(item.key)))};
    };
    if (cached.pending) return finish(await cached.pending);
    cached.calls = cached.calls.filter(stamp => at - stamp < 60_000);
    ensure(cached.calls.length < 3, 429, '探测过于频繁，请稍后重试');
    cached.calls.push(at);
    cached.pending = (async () => {
      let result;
      const signal = AbortSignal.timeout(5000);
      try {
        result = await probeOfficial(channel.key, signal, upstream, channel.endpoint);
      } catch {
        result = {error:signal.aborted ? '试连超时' : '目录连接失败或响应格式无效'};
      }
      const elapsedMs = now() - at;
      if (result.error) return {state:'error', at, elapsedMs, evidence, message:result.error,
        ids:cached.last?.ids || [], lastSuccessAt:cached.last?.at};
      cached.last = {state:'ok', at, elapsedMs, evidence, ids:result.ids,
        message:result.ids.length ? '只读目录可用' : '连接成功，当前账号目录为空'};
      return cached.last;
    })();
    try { return finish(await cached.pending); }
    finally { delete cached.pending; }
  }
  async function handle(path, method, token, revision, input, params) {
    if (method === 'GET' && path === 'status') return {initialized:await store.exists(), evidence};
    if (method === 'POST' && ['init','unlock'].includes(path)) {
      return serialize(() => store.unlock(input.password, path === 'init'));
    }
    if (method === 'POST' && path === 'lock') return serialize(() => {
      store.authorize(token);
      runs.stopAll('凭据库已锁定');
      store.lock();
      return {locked:true};
    });
    if (method === 'GET' && path === 'catalog') {
      const catalog = store.authorize(token,true);
      const {runs:recentRuns,total:runTotal} = runs.list();
      const recentChecks = new Map();
      const tested = [...jobs.values()].filter(job => job.purpose === 'test' && job.routeSnapshot?.revision &&
        ['success','error','cancelled'].includes(job.status)).sort(newestFirst);
      for (const job of tested) {
        const key = job.model + '/' + job.routeSnapshot.revision;
        const checks = recentChecks.get(key) || new Map();
        if (!checks.has(job.caseId)) checks.set(job.caseId,{caseId:job.caseId,operation:job.operation,
          status:job.status,evidence:job.evidence,finishedAt:job.finishedAt,startedAt:job.createdAt});
        recentChecks.set(key,checks);
      }
      return {revision:catalog.revision, defaultBindingId:catalog.defaultBindingId, templates, cases,
        evidence, legacy:legacy(), channels:catalog.channels.map(channelPublic), grants:grants(catalog),
        models:publicModels(catalog).map(model => ({...model,
          recentChecks:[...(recentChecks.get(model.id+'/'+model.routeRevision)?.values() || [])]})),
        runs:recentRuns,runTotal,activeRuns:runs.inProgress()};
    }
    if (method === 'GET' && path === 'grants') return grants(store.authorize(token));
    if (method === 'GET' && path === 'usage') {
      store.authorize(token,true);
      const filtered = [...jobs.values()].filter(job =>
        ['purpose','model','status'].every(field => !params.has(field) || (job[field] || 'legacy') === params.get(field)) &&
        (!params.has('channel') || job.routeSnapshot?.channelId === params.get('channel'))).sort(newestFirst);
      const offset = pageOffset(params.get('offset'),filtered.length);
      return {total:filtered.length, jobs:filtered.slice(offset, offset + historyPageSize).map(({signature, result, ...job}) =>
        ({...job, result:result && {type:result.type, metrics:result.metrics}}))};
    }
    const run = path.match(/^runs\/([a-z0-9-]{8,64})(\/stop)?$/);
    if (run || path === 'runs') {
      if (method === 'GET' && path === 'runs') { store.authorize(token); return runs.list(params.get('offset')); }
      if (method === 'GET' && run && !run[2]) return serialize(() => {
        store.authorize(token);
        return runs.get(run[1]);
      });
      if (method === 'POST' && run?.[2]) return serialize(() => { store.authorize(token, true); return runs.stop(run[1]); });
      if (method === 'POST' && path === 'runs') return serialize(() => {
        const catalog = store.authorize(token, true);
        return runs.start(input, catalog, token);
      });
    }
    const route = path.match(/^channels\/([a-z0-9-]+)(?:\/(probe|models))?$/);
    const id = route?.[1];
    if (method === 'POST' && route?.[2]) return probe(token, id, revision, input);
    if (method === 'POST' && path === 'channels' || method === 'PATCH' && id && !route[2]) {
      return serialize(async () => {
        const saved = await store.update(token, revision, catalog => saveChannel(catalog, id, input, now()));
        if (id) probes.delete(id);
        return saved;
      });
    }
    if (method === 'DELETE' && id && !route[2]) return serialize(async () => {
      await store.update(token, revision, catalog => {
        const index = catalog.channels.findIndex(channel => channel.id === id);
        ensure(index >= 0, 404, '渠道不存在');
        const [channel] = catalog.channels.splice(index, 1);
        invalidateGrants(catalog, id, null, now());
        if (channel.bindings.some(binding => binding.id === catalog.defaultBindingId)) catalog.defaultBindingId = 'mock';
      });
      probes.delete(id);
      return {deleted:true};
    });
    if (method === 'PUT' && path === 'default') return serialize(() => store.update(token, revision, catalog => {
      const route = resolveBinding(input.bindingId, catalog);
      ensure(input.bindingId === 'mock' || (route?.channel.enabled && route.binding.enabled &&
        route.channel.key && !route.descriptor.candidate), 400, '请选择已配置的默认模型');
      catalog.defaultBindingId = input.bindingId;
      return {bindingId:input.bindingId};
    }));
    if (method === 'PUT' && path === 'canvas-access') return serialize(() => store.update(token, revision, catalog => {
      const route = resolveBinding(input.bindingId, catalog);
      ensure(typeof input.enabled === 'boolean' && route && route.descriptor.routeRevision === input.routeRevision,
        409, '模型配置已变更，请重新选择');
      if (input.enabled) {
        ensure(route.channel.enabled && route.channel.key && route.binding.enabled && !route.descriptor.candidate,
          400, '请先保存 Key 并启用受支持的模型');
        ensure(!catalog.grants.some(grant => grant.purpose === 'create' && liveGrant(grant,now()) &&
          grant.routes.some(rule => rule.bindingId === route.binding.id)), 409, '该模型正在使用创作额度，请先撤销该授权');
        route.binding.canvasAccess ??= randomUUID();
      } else delete route.binding.canvasAccess;
      return {enabled:!!route.binding.canvasAccess};
    }));
    if (method === 'POST' && path === 'grants') return serialize(() => store.update(token, revision, catalog => {
      const grant = issueGrant(catalog, input, now(), resolveBinding);
      if (grant.purpose === 'create') {
        for (const rule of grant.routes) delete resolveBinding(rule.bindingId,catalog).binding.canvasAccess;
      }
      return grant;
    }));
    const revoke = path.match(/^grants\/([a-z0-9-]+)\/revoke$/);
    if (method === 'POST' && revoke) return serialize(() => store.update(token, revision, catalog => {
      const grant = catalog.grants.find(item => item.id === revoke[1]);
      ensure(grant, 404, '授权不存在');
      grant.revokedAt ??= now();
      return {id:grant.id, revokedAt:grant.revokedAt};
    }));
    ensure(false, 404, '管理端点不存在');
  }
  return {handle, publicModels};
}
