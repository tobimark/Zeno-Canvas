import {createHash} from 'node:crypto';
import {readFile, readdir} from 'node:fs/promises';
import {join} from 'node:path';
import {buildOperationPlan} from '../src/operation.js';
import {editSample} from '../src/provider-samples.js';
import {balance, cases, liveGrant, usageFor} from './grants.mjs';
import {atomicPrivate, requireAdmin as ensure} from './provider-store.mjs';
import {historyPageSize, newestFirst, pageOffset} from './ledger-order.mjs';

const runId = value => typeof value === 'string' && /^[a-z0-9-]{8,64}$/.test(value);
const digest = value => createHash('sha256').update(value).digest('hex');
const sampleRoot = new URL('../assets/provider-samples/', import.meta.url);

async function fixtureAsset(name) {
  const {sha256} = JSON.parse(await readFile(new URL('manifest.json', sampleRoot), 'utf8'));
  const bytes = await readFile(new URL(name, sampleRoot));
  ensure(sha256[name] === digest(bytes), 503, '固定样例完整性检查失败');
  return bytes;
}

export async function buildTestRequest(run, step, model, stageAsset) {
  const sample = cases.find(item => item.id === step.caseId);
  const edit = sample.operation === 'image.edit';
  const reference = !edit && sample.imageCount === 1;
  const request = {version:1, id:step.jobId, model:step.bindingId, operation:sample.operation,
    prompt:sample.prompt, context:sample.imageCount ? [editSample.source] : [], sourceId:edit ? editSample.source.id : null,
    annotations:edit ? editSample.annotations : [], referenceIds:reference ? [editSample.source.id] : [], constraints:{preserveOutsideSelection:true},
    output:{ratio:'1:1', count:1}, createdAt:run.createdAt, grantId:run.grantId, routeRevision:step.routeRevision};
  const plan = buildOperationPlan(request, model, edit ? editSample.source : undefined);
  ensure(!plan.error, 400, plan.error);
  const body = {...plan.request, imageAssets:[]};
  if (reference) body.imageAssets = [stageAsset(await fixtureAsset('source.png')).id];
  if (edit) {
    const {transportSize, bindings} = plan.request.plan;
    const size = transportSize[0];
    body.transportSize = transportSize;
    body.bindings = bindings;
    body.imageAssets = [stageAsset(await fixtureAsset('source-' + size + '.png')).id];
    if (model.mask === 'native') body.maskAsset = stageAsset(await fixtureAsset('mask-' + size + '.png')).id;
  }
  return body;
}

export function createTestRunner({directory, now, jobs, lookup, providerStore, admit, serialize, remaining, cancel, stageAsset, evidence,workspace}) {
  const runs = new Map();
  const active = new Map();
  let lastSequence = 0;
  const file = id => join(directory, 'run_' + id + '.json');
  async function save(run) {
    if(workspace)workspace().record('run',run);
    else await atomicPrivate(file(run.id), JSON.stringify(run));
    runs.set(run.id, run);
  }
  async function load() {
    const records=workspace?workspace().ledger('run'):[];
    if(!workspace)for (const name of await readdir(directory)) {
      if (!name.startsWith('run_') || !name.endsWith('.json')) continue;
      const id = name.slice(4,-5);
      if (!runId(id)) continue;
      const run = JSON.parse(await readFile(file(id), 'utf8'));
      ensure(run.id === id && Array.isArray(run.steps), 503, '测试记录损坏');
      records.push(run);
    }
    for(const run of records){
      const id=run.id;
      if (Number.isSafeInteger(run.sequence)) lastSequence = Math.max(lastSequence,run.sequence);
      if (run.status === 'running') await save({...run,status:'stopped',reason:'网关重启，剩余步骤未执行',finishedAt:now()});
      else runs.set(id, run);
    }
  }
  function report(run) {
    return {...run, steps:run.steps.map(step => {
      const job = jobs.get(step.jobId);
      return {...step, status:job?.status || (run.status === 'running' ? 'queued' : 'skipped'),
        message:job?.error || (!job && run.status !== 'running' ? run.reason : undefined),
        startedAt:job?.createdAt, finishedAt:job?.finishedAt, result:job?.result && {
          type:job.result.type, metrics:job.result.metrics, nodeCount:job.result.nodes?.length,
          nodeKinds:job.result.nodes?.map(node => node.kind),
        }};
    })};
  }
  function get(id) {
    const run = runs.get(id);
    ensure(run, 404, '测试批次不存在', 'run_not_found');
    return report(run);
  }
  async function execute(run, token, control) {
    let reason;
    let complete = true;
    try {
      for (const step of run.steps) {
        const job = await serialize(async () => {
          ensure(!control.reason, 409, control.reason);
          const catalog = providerStore.authorize(token);
          const route = lookup(step.bindingId, catalog);
          ensure(route, 409, '模型已移除');
          const body = await buildTestRequest(run, step, route.descriptor, stageAsset);
          control.jobId = step.jobId;
          return admit(body, token, {runId:run.id,caseId:step.caseId});
        });
        while (jobs.get(job.id)?.status === 'running') await new Promise(resolve => setTimeout(resolve, 120));
        const finished = jobs.get(job.id);
        control.jobId = undefined;
        ensure(!control.reason, 409, control.reason);
        ensure(finished?.status === 'success', 409, finished?.error || '任务状态未知');
      }
    } catch (error) {
      complete = false;
      reason = control.reason || (error.status ? error.message : '本地测试处理失败');
    }
    const final = {...run,status:complete ? 'complete' : 'stopped', reason, finishedAt:now()};
    try { await save(final); }
    catch { runs.set(run.id, {...final, status:'stopped', reason:'测试记录保存失败，已准入任务可按原 ID 查询'}); }
    finally { active.delete(run.id); }
  }
  async function start(input, catalog, token) {
    ensure(input && Object.keys(input).every(key => ['runId','grantId','steps'].includes(key)) &&
      runId(input.runId) && Array.isArray(input.steps) && input.steps.length >= 1 && input.steps.length <= 16 &&
      input.steps.every(step => step && Object.keys(step).length === 2 &&
        Object.hasOwn(step,'bindingId') && Object.hasOwn(step,'caseId') &&
        typeof step.bindingId === 'string' && cases.some(sample => sample.id === step.caseId)), 400, '无效固定测试计划');
    const prior = runs.get(input.runId);
    if (prior) {
      ensure(prior.grantId === input.grantId && prior.steps.length === input.steps.length &&
        prior.steps.every((step, index) => step.bindingId === input.steps[index].bindingId &&
          step.caseId === input.steps[index].caseId), 409, '该批次 ID 已用于其他计划');
      return report(prior);
    }
    const grant = catalog.grants.find(item => item.id === input.grantId && item.purpose === 'test');
    ensure(grant && liveGrant(grant, now()), 403, '测试授权已失效');
    ensure(![...active.keys()].some(id => runs.get(id).grantId === grant.id), 409, '该授权的批次已在运行');
    const used = usageFor(grant, jobs.values());
    const staged = [];
    const steps = input.steps.map(({bindingId,caseId}, index) => {
      const route = lookup(bindingId, catalog);
      const rule = grant.routes.find(item => item.bindingId === bindingId);
      ensure(rule?.caseIds.includes(caseId) && route?.channel.key && route.channel.enabled && route.binding.enabled &&
        rule.routeRevision === route.descriptor.routeRevision, 403, '样例或模型不在测试授权内');
      ensure(balance(grant, rule, used) > 0 && remaining(route.descriptor.profileId, staged) > 0, 429, '当前额度不足以运行完整批次');
      used.calls++;
      used.amount += rule.reserveMicros;
      used.byBinding.set(bindingId, (used.byBinding.get(bindingId) || 0) + 1);
      staged.push({model:bindingId, routeSnapshot:{profileId:route.descriptor.profileId}});
      const jobId = 'req_' + digest(input.runId + '/' + index).slice(0,40);
      return {jobId,bindingId,caseId,model:route.binding.upstreamModel,routeRevision:rule.routeRevision,reserveMicros:rule.reserveMicros};
    });
    const channel = catalog.channels.find(item => item.id === grant.channelId);
    const run = {id:input.runId, grantId:grant.id, channelId:channel.id, channelLabel:channel.label,
      currency:grant.currency, createdAt:now(),
      sequence:lastSequence+1, steps, evidence, status:'running'};
    await save(run);
    lastSequence = run.sequence;
    const control = {};
    active.set(run.id, control);
    control.done = execute(run, token, control);
    return report(run);
  }
  function stop(id, reason = '操作者停止批次') {
    const control = active.get(id);
    if (control) {
      control.reason ??= reason;
      if (control.jobId) cancel(control.jobId);
    }
    return get(id);
  }
  function stopAll(reason) {
    for (const id of active.keys()) stop(id, reason);
  }
  function list(value) {
    const offset = pageOffset(value,runs.size);
    return {offset,total:runs.size,
      runs:[...runs.values()].sort(newestFirst).slice(offset,offset+historyPageSize).map(report)};
  }
  return {load, start, stop, stopAll, get, settled:() => Promise.all([...active.values()].map(item => item.done)),
    list, inProgress:() => [...runs.values()].filter(run => run.status === 'running').sort(newestFirst).map(report)};
}
