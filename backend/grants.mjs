import {randomUUID} from 'node:crypto';
import {requireAdmin as ensure} from './provider-store.mjs';

export const cases = [
  {id:'chat-v1',profileId:'compatible-chat',operation:'text.generate',prompt:'请为一盏暖光台灯写一句文案。',imageCount:0},
  {id:'vision-v1',profileId:'compatible-vision',operation:'text.generate',prompt:'请概括这张室内设计图的配色。',imageCount:1},
  {id:'video-v1',profileId:'seedance',operation:'video.generate',prompt:'缓慢推进镜头，保留原有布置和光线。',imageCount:1},
  {id:'gen-v1', operation:'image.generate', prompt:'生成一盏暖光台灯，浅色背景', imageCount:0},
  {id:'nodes-v1', operation:'diagram', prompt:'创建入口、检查、完成三个流程节点', imageCount:0},
  {id:'edit-v1', operation:'image.edit', prompt:'将圈选的沙发改为浅米色布艺，其他保持不变。', imageCount:1},
];

export function micros(decimal) {
  ensure(typeof decimal === 'string' && /^\d{1,9}(?:\.\d{1,6})?$/.test(decimal), 400, '请填写正数金额，最多六位小数');
  const [whole, fraction = ''] = decimal.split('.');
  const amount = Number(whole) * 1_000_000 + Number(fraction.padEnd(6, '0'));
  ensure(Number.isSafeInteger(amount) && amount > 0, 400, '预留金额必须大于零');
  return amount;
}

export const liveGrant = (grant, now) => !grant.revokedAt && grant.expiresAt > now;
export function usageFor(grant, jobs) {
  const byBinding = new Map();
  let calls = 0;
  let amount = 0;
  for (const job of jobs) {
    if (job.grantId !== grant.id) continue;
    calls++;
    amount += job.reserveMicros;
    byBinding.set(job.model, (byBinding.get(job.model) || 0) + 1);
  }
  return {calls, amount, byBinding};
}
export function balance(grant, rule, used) {
  return Math.max(0, Math.min(grant.maxCalls - used.calls,
    Math.floor((grant.maxMicros - used.amount) / rule.reserveMicros),
    (rule.maxCalls ?? Infinity) - (used.byBinding.get(rule.bindingId) || 0)));
}

export function issueGrant(catalog, input, now, lookup) {
  ensure(input.confirm === true && ['test','create'].includes(input.purpose), 403, '请确认授权范围和预留');
  ensure(Number.isInteger(input.maxCalls) && input.maxCalls >= 1 && input.maxCalls <= 100, 400, '调用次数应为 1–100');
  ensure(Number.isSafeInteger(input.expiresAt) && input.expiresAt > now && input.expiresAt <= now + 7 * 86400_000,
    400, '到期时间必须在七天内');
  ensure(Array.isArray(input.routes) && input.routes.length > 0 && input.routes.length <= 64, 400, '请选择授权模型');
  ensure(catalog.grants.length < 5000, 409, '授权记录已达本机上限');
  const maxMicros = micros(input.maxAmount);
  const routes = input.routes.map(rule => {
    const {channel, binding, descriptor} = lookup(rule?.bindingId, catalog) || {};
    ensure(descriptor?.configured && channel.enabled && binding.enabled && !descriptor.candidate &&
      channel.id === input.channelId && descriptor.routeRevision === rule.routeRevision, 409, '渠道或模型已变更，请更新授权预览');
    ensure(input.currency === descriptor.currency, 400, '授权币种须与模型一致');
    ensure(Array.isArray(rule.operations) && rule.operations.length && new Set(rule.operations).size === rule.operations.length &&
      rule.operations.every(op => descriptor.operations.includes(op)), 400, '模型不支持所选操作');
    const reserveMicros = micros(rule.reserve);
    ensure(reserveMicros <= maxMicros, 400, '单次预留超过总预留');
    ensure(rule.maxCalls === undefined || (Number.isInteger(rule.maxCalls) && rule.maxCalls >= 1 &&
      rule.maxCalls <= input.maxCalls), 400, '分项次数超出范围');
    const caseIds = input.purpose === 'test' ? rule.caseIds : undefined;
    if (input.purpose === 'test') ensure(Array.isArray(caseIds) && caseIds.length && new Set(caseIds).size === caseIds.length &&
      caseIds.every(id => cases.some(sample => sample.id === id && (!sample.profileId || descriptor.profileId === sample.profileId) && rule.operations.includes(sample.operation))), 400, '请选择受支持的固定样例');
    return {bindingId:binding.id, routeRevision:descriptor.routeRevision, operations:rule.operations, caseIds,
      reserveMicros, maxCalls:rule.maxCalls};
  });
  const ids = new Set(routes.map(route => route.bindingId));
  ensure(ids.size === routes.length, 400, '授权模型重复');
  ensure(!catalog.grants.some(grant => grant.purpose === input.purpose && liveGrant(grant, now) &&
    grant.routes.some(route => ids.has(route.bindingId))), 409, '已有重叠授权，请先撤销旧授权');
  const grant = {id:'g-' + randomUUID(), purpose:input.purpose, channelId:input.channelId, routes, maxMicros,
    maxCalls:input.maxCalls, currency:input.currency, issuedAt:now, expiresAt:input.expiresAt};
  catalog.grants.push(grant);
  return grant;
}

export function invalidateGrants(catalog, channelId, bindingIds, now) {
  for (const grant of catalog.grants) {
    if (grant.channelId === channelId && !grant.revokedAt &&
        (!bindingIds || grant.routes.some(route => bindingIds.has(route.bindingId)))) grant.revokedAt = now;
  }
}
