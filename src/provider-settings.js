import {adminApi, setProviderSession, vaultUnlocked, fitTransport} from './remote.js';
import {allowedRatios} from './registry.js';
import {operationLabels} from './operation.js';
import {editSample} from './provider-samples.js';
import {composeSelection} from './precision.js';
import {loadImage} from './visual.js';

const e = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
const checked = state => state ? 'checked' : '';
const disabled = state => state ? 'disabled' : '';
const time = value => value ? new Date(value).toLocaleString('zh-CN',{hour12:false}) : '—';
const money = (micros,currency) => `${currency} ${(micros || 0)/1e6}`;
const evidence = {fixture:'本地 fixture',live:'真实渠道',local:'本机校验'};
const state = {running:'在途',success:'已返回',error:'失败',cancelled:'已停止本地等待',skipped:'未执行',
  queued:'等待执行',complete:'批次完成',stopped:'批次已停止'};
const copy = value => structuredClone(value);
const button = (action, text, id='', off=false) => `<button class="secondary-btn" type="button" data-mh="${action}"
  data-id="${e(id)}" ${disabled(off)}>${e(text)}</button>`;
const option = (id,name,selected) => `<option value="${e(id)}" ${id === selected ? 'selected' : ''}>${e(name)}</option>`;
const nowEnd = () => {
  const end = new Date();
  end.setHours(23,59,59);
  if (end.getTime() <= Date.now()) end.setDate(end.getDate() + 1);
  return new Date(end.getTime() - end.getTimezoneOffset() * 60000).toISOString().slice(0,16);
};
const pendingBatchKey = 'zeno.pending-test-batch';
const trackedRequest = path => adminApi(path,{signal:AbortSignal.timeout(3000)});

export function mountProviderSettings(root, {bindingId,page='channels',onChange,onChoose}) {
  let catalog, status, selected, draft, busy=false, dirty=false, closed=false, conflict=false, notice='';
  let manual = {};
  let grantDraft = bindingId ? {purpose:'create'} : {};
  let preview, testGrant, viewedRun, timer, usage, filters={}, job, runPage;
  let pendingStart, refreshAfterRun=0, polling=false, checkDelayed=false;
  const activeRuns = new Map(), stopping = new Set();
  const probes = new Map(), checks = new Map();
  const live = () => root.isConnected && !closed;
  const q = selector => root.querySelector(selector);
  const channel = () => catalog?.channels.find(item => item.id === selected);
  const model = id => catalog?.models.find(item => item.id === id);
  const scopedTestGrant = () => catalog?.grants.find(item => item.id === testGrant &&
    item.active && item.purpose === 'test' && item.channelId === selected);
  const batchChannel = batch => batch.channelLabel || catalog.channels.find(item => item.id ===
    (batch.channelId || catalog.grants.find(grant => grant.id === batch.grantId)?.channelId))?.label || '已移除渠道';
  const batchInProgress = () => pendingStart || activeRuns.size || refreshAfterRun;
  const formValues = form => Object.fromEntries(new FormData(form));
  const report = (message, error=false) => {
    notice = message;
    if (!live()) return;
    const target = q('.mh-message');
    target.textContent = message;
    target.classList.toggle('request-error',error);
    if (error) target.focus();
  };
  async function load() {
    applyCatalog(await adminApi('catalog'));
  }
  function applyCatalog(next) {
    catalog = next;
    status = {initialized:true,evidence:catalog.evidence};
    selected ??= model(bindingId)?.channelId || catalog.channels[0]?.id;
    if (!dirty) draft = copy(channel());
    if (preview && preview.revision !== catalog.revision) {
      preview = undefined;
      report('渠道配置已更新，请重新预览授权。');
    }
  }
  function vault() {
    if (!status) return '<p class="mh-empty">正在读取网关状态…</p>';
    return `<div class="mh-locked"><section class="mh-card"><h3>${status.initialized ? '解锁本机凭据库' : '创建本机凭据库'}</h3>
      <p>${status.initialized ? '解锁后可管理渠道、授权与测试记录。' : 'Key 会加密保存在本机。请保管口令，遗失后无法找回已保存的 Key。'}</p>
      <form data-mh-form="vault"><label>本机口令<input name="password" type="password" autocomplete="off" minlength="12" maxlength="256" required></label>
      ${status.initialized ? '' : '<label>再次输入口令<input name="repeat" type="password" autocomplete="off" minlength="12" maxlength="256" required></label>'}
      <div class="modal-actions"><button class="primary-btn">${status.initialized ? '解锁' : '创建凭据库'}</button></div></form></section>
      <section class="mh-card"><h3>可用模板</h3><div class="mh-template-list">Canvas Mock · 本地模拟<br>Seedream 5.0 Flash<br>Seedream 4.0 · Seedance 2.5<br>OpenAI Compatible<br>GPT Image 2.6 Flare<br>GPT-5.4 mini</div>
      <button type="button" class="text-btn" data-act="model-setup">旧版环境配置说明</button></section></div>`;
  }
  function sidebar() {
    return catalog.templates.map(template => `<section class="mh-group"><h3>${e(template.name)}</h3>
      ${catalog.channels.filter(item => item.providerId === template.id).map(item =>
        `<button type="button" class="mh-channel" data-mh="channel" data-id="${item.id}" aria-current="${selected === item.id}">
          <strong>${e(item.label)}</strong><small>${item.enabled ? (item.configured ? '已保存 Key' : '缺少 Key') : '已停用'} · ${item.bindings.length} 个模型</small></button>`).join('')}
      <button type="button" class="text-btn mh-add" data-mh="new-channel" data-id="${template.id}">＋ 添加${e(template.name)}渠道</button></section>`).join('') +
      `<button type="button" class="mh-channel" data-mh="choose" data-id="mock"><strong>Canvas Mock</strong><small>本地模拟</small></button>
      ${catalog.legacy.length ? '<h3>环境渠道</h3>' + catalog.legacy.map(item => button('choose',item.label+' · '+item.remaining+' 次',item.id)).join('') : ''}
      ${catalog.defaultBindingId === 'mock' ? '<small>Mock · 新项目默认</small>' :
        button('default','默认改为 Mock','mock',dirty||!!manual.upstream)}`;
  }
  function channels() {
    if (!draft) return '<div class="mh-empty"><h3>配置模型渠道</h3><p>从左侧选择供应商。每条渠道保存一把 Key，可配置多个模型。</p></div>';
    const template = catalog.templates.find(item => item.id === draft.providerId);
    const probe = probes.get(draft.id);
    const compatible = template.id==='compatible';
    return `<form data-mh-form="channel" id="mh-channel-form">
      <div class="mh-title"><div><h3>${e(draft.label || '新建渠道')}</h3><small>${e(template.name)} / ${e(template.host || '自定义 HTTPS')}</small></div>
        <label class="mh-check"><input name="enabled" type="checkbox" ${checked(draft.enabled)}> 启用渠道</label></div>
      <div class="mh-fields"><label>渠道名称<input name="label" maxlength="48" value="${e(draft.label)}" placeholder="例如 方舟·创作" required></label>
        <label>API Key<input name="key" type="password" maxlength="512" autocomplete="off" placeholder="${draft.configured ? '留空保留已保存的 Key' : '输入此渠道的 Key'}"></label></div>
      <div class="mh-fields">
        ${compatible ? `<label>基础地址 · Endpoint<input type="url" name="endpoint" required maxlength="256" placeholder="https://api.example.com/v1" value="${e(draft.endpoint)}"></label>` : ''}
        <label>渠道并发上限<select name="concurrency">${Array.from({length:8},(_,i)=>option(i+1,i+1+' 个任务',draft.concurrency??2)).join('')}</select></label>
      </div>
      ${compatible ? '<small>仅使用受信任的公网 HTTPS 服务。试连将发送 Key。更换地址需重新填写 Key 并重新授权。目录仅提供型号，能力请按服务商文档选择。</small>' : ''}
      <div class="mh-inline"><small>${draft.configured ? '已加密保存 · '+time(draft.credentialUpdatedAt) : '尚未保存 Key'}</small>
        ${draft.configured ? button('clear','清除 Key') : ''}</div>
      <div class="mh-inline mh-probe">${button('probe','试连','',!draft.id || !draft.enabled || template.probe && !draft.configured)}
      ${template.probe ? button('models','拉取模型','',!draft.id || !draft.enabled || !draft.configured) : '<small>方舟模板支持本机校验</small>'}
      ${probe ? `<small>${e(probe.message)} · ${time(probe.at)}${probe.lastSuccessAt ? ' · 上次成功 '+time(probe.lastSuccessAt) : ''}</small>` : ''}</div>
      <h4>模型</h4><div class="mh-inline">${template.presets.filter(preset=>preset.upstreamModel).map(preset => button('preset','＋ '+preset.name,preset.id,
        draft.bindings.some(row => row.profileId === preset.id && row.upstreamModel === preset.upstreamModel))).join('')}</div>
      <details class="mh-card mh-manual" ${compatible || manual.open || manual.upstream ? 'open' : ''}><summary>手动添加型号${probe?.ids.length ? ' · 目录 '+probe.ids.length+' 项' : ''}</summary>
        <div class="mh-fields"><label>上游型号<input name="upstream" maxlength="128" list="mh-directory" value="${e(manual.upstream)}"></label>
          <label>能力模板<select name="profile">${template.presets.map(item => option(item.id,item.name,manual.profile)).join('')}</select></label></div>
        <datalist id="mh-directory">${(probe?.ids || []).map(id => option(id,id)).join('')}</datalist>${button('manual','添加绑定')}</details>
      <div class="mh-bindings">${draft.bindings.map((row,index) => {
        const preset = template.presets.find(item => item.id === row.profileId);
        const candidate = !compatible && preset.upstreamModel !== row.upstreamModel;
        const desc = model(row.id);
        const checks = desc?.recentChecks || [];
        return `<article class="mh-binding"><div class="mh-binding-head"><div><strong>${e(row.upstreamModel)}</strong>
          <small>${compatible ? e(preset.name) : preset.operations.map(op => operationLabels[op]).join(' / ')} · ${preset.references} 张参考图 ·
          ${e(preset.detail)}</small>
          ${candidate || !checks.length ? `<small>${candidate ? '候选型号 · 等待适配核实' : '真实能力待验证'}</small>` :
            checks.map(check => `<small>${e(evidence[check.evidence])} · ${e(operationLabels[check.operation]||check.caseId)}
              · ${e(state[check.status])} · ${time(check.finishedAt || check.startedAt)}</small>`).join('')}</div>
          ${button('remove','移除',index)}</div>
          <div class="mh-fields"><label>显示名称<input name="label-${index}" value="${e(row.label)}" maxlength="48" required></label>
            <label class="mh-check"><input type="checkbox" name="enabled-${index}" ${checked(row.enabled)} ${disabled(candidate)}> 启用</label></div>
          ${preset.operations.some(op=>op.startsWith('image.')) ? `<label>默认比例<select name="ratio-${index}">${allowedRatios.map(value=>option(value,value==='auto'?'自动':value,row.defaultRatio || 'auto')).join('')}</select></label>` : ''}
          ${preset.operations.includes('text.generate') ? `<label>输出上限 · tokens<input type="number" min="128" max="4096" name="tokens-${index}" required value="${e(row.maxTokens ?? (row.profileId==='openai-text'?1600:800))}"></label>` : ''}
          ${row.id && draft.configured && draft.enabled && row.enabled && !candidate ? `<div class="mh-inline">
          ${button('choose','在画布使用',row.id)}${catalog.defaultBindingId === row.id ? '<span class="mh-highlight">新项目默认</span>' :
            button('default','设为新项目默认',row.id)}${button('budget','分配额度',row.id)}</div>` : ''}</article>`;
      }).join('') || '<p class="muted">选择上方型号添加到此渠道。</p>'}</div></form>`;
  }
  function compilation(form) {
    const values = formValues(form);
    const target = catalog.channels.find(item => item.id === values.channel);
    const routes = [...form.querySelectorAll('fieldset')].flatMap(field => {
      const bound = model(field.dataset.binding);
      const scope = [...field.querySelectorAll('[name="scope"]:checked')].map(input => input.value);
      if (!scope.length) return [];
      const max = field.querySelector('[name="model-calls"]').value;
      const test = values.purpose === 'test';
      return [{bindingId:bound.id,routeRevision:bound.routeRevision,reserve:field.querySelector('[name="reserve"]').value,
        maxCalls:max ? Number(max) : undefined, operations:test ? scope.map(id => catalog.cases.find(item => item.id === id).operation) : scope,
        ...(test && {caseIds:scope})}];
    });
    return {purpose:values.purpose,channelId:values.channel,expires:values.expires,expiresAt:new Date(values.expires).getTime(),
      currency:catalog.templates.find(item => item.id === target?.providerId)?.currency,routes,
      maxCalls:Number(values.calls),maxAmount:values.total};
  }
  function grantEditor() {
    if (preview) {
      const {value} = preview;
      return `<section class="mh-card"><h3>确认${value.purpose === 'test' ? '固定样例测试' : '画布创作'}授权</h3>
        <p class="muted">${e(catalog.channels.find(item => item.id === value.channelId)?.label)}</p>
        <dl class="mh-budget-totals">
          <div><dt>调用上限</dt><dd>${value.maxCalls} 次</dd></div>
          <div><dt>本机最多预留</dt><dd>${e(value.currency+' '+value.maxAmount)}</dd></div>
          <div><dt>到期时间</dt><dd>${time(value.expiresAt)}</dd></div>
        </dl>
        ${value.routes.map(rule => `<div class="mh-confirm-row"><strong>${e(model(rule.bindingId)?.upstreamModel)}</strong>
          <p>${e(catalog.channels.find(item=>item.id===value.channelId)?.endpoint || model(rule.bindingId)?.host)} · ${rule.operations.map(op => operationLabels[op]).join(' / ')}${rule.maxCalls ? ' · 最多 '+rule.maxCalls+' 次' : ''}</p>
          ${rule.caseIds ? rule.caseIds.map(id => {
            const sample = catalog.cases.find(item => item.id === id);
            return `<p>${e(sample.prompt)} · ${sample.imageCount} 张${sample.operation==='image.edit' ? '内置图片（含编辑区和保护区）' : '图片'}</p>`;
          }).join('') : '<p>后续主动执行将发送当次指令与显式选取的素材。</p>'}</div>`).join('')}
        <details class="mh-budget-details"><summary>预留明细</summary>
          <ul>${value.routes.map(rule => `<li>${e(model(rule.bindingId)?.name)} · ${e(value.currency+' '+rule.reserve)} / 次</li>`).join('')}</ul>
        </details><p class="muted">实际费用未知。供应商按其账户和用量计费，本机预留仅用于准入控制。</p>
        <div class="modal-actions">${button('edit-grant','返回修改')}<button type="button" class="primary-btn" data-mh="confirm-grant">确认授权</button></div></section>`;
    }
    const target = catalog.channels.find(item => item.id === (grantDraft.channelId ?? selected));
    const currency = catalog.templates.find(item => item.id === target?.providerId)?.currency || '';
    const purpose = grantDraft.purpose || 'test';
    const bindings = catalog.models.filter(item => item.channelId === target?.id && item.enabled && target.enabled && item.configured && !item.candidate);
    return `<details class="mh-card" ${!catalog.grants.length || Object.keys(grantDraft).length ? 'open' : ''}><summary>新建授权</summary>
      <form data-mh-form="grant"><div class="mh-fields"><label>渠道<select name="channel" required>${option('','选择渠道')}
        ${catalog.channels.map(item => option(item.id,item.label,target?.id)).join('')}</select></label>
      <label>用途<select name="purpose">${option('test','固定样例测试',purpose)}${option('create','画布创作',purpose)}</select></label></div>
      <div class="mh-fields mh-three"><label>累计次数<input name="calls" type="number" min="1" max="100" value="${e(grantDraft.maxCalls ?? 2)}" required></label>
      <label>总预留 ${currency}<input name="total" inputmode="decimal" value="${e(grantDraft.maxAmount)}" placeholder="例如 0.50" required></label>
      <label>到期时间<input name="expires" type="datetime-local" value="${e(grantDraft.expires || nowEnd())}" required></label></div>
      ${bindings.map(bound => {
        const prior = grantDraft.routes?.find(rule => rule.bindingId === bound.id);
        const test = purpose === 'test';
        const scope = test ? catalog.cases.filter(item => (!item.profileId || item.profileId===bound.profileId) && bound.operations.includes(item.operation)) : bound.operations;
        return `<fieldset class="mh-rule" data-binding="${bound.id}"><legend>${e(bound.name)}</legend>
          <div class="mh-inline">${scope.map(item => {
            const id = test ? item.id : item;
            return `<label class="mh-check"><input type="checkbox" name="scope" value="${id}" ${checked(prior ?
              (test ? prior.caseIds?.includes(id) : prior.operations?.includes(id)) : bound.id === bindingId)}>${operationLabels[test ? item.operation : item]}</label>`;
          }).join('')}</div><div class="mh-fields"><label>单次预留 ${currency}<input name="reserve" inputmode="decimal" value="${e(prior?.reserve)}" placeholder="例如 0.20"></label>
          <label>分项次数<input name="model-calls" type="number" min="1" max="100" value="${e(prior?.maxCalls)}" placeholder="可选"></label></div></fieldset>`;
      }).join('') || '<p class="muted">请先保存 Key 并启用至少一个受支持的正式型号。</p>'}
      <div class="modal-actions"><button class="primary-btn" ${disabled(!bindings.length)}>预览授权</button></div></form></details>`;
  }
  function runReport() {
    const run = viewedRun;
    if (!run) return '';
    return `<section class="mh-card"><h4>${state[run.status]} · ${e(evidence[run.evidence])}</h4>
      <p>${e(batchChannel(run))} · ${time(run.createdAt)}${run.reason ? ' · '+e(run.reason) : ''}</p>
      <p class="muted">本批已预留 ${money(run.steps.reduce((sum,step) => sum+(step.startedAt ? step.reserveMicros : 0),0),run.currency)} · 实际费用未知</p>
      <ol class="mh-run-steps">${run.steps.map(step => `<li><strong>${e(step.model)} / ${e(step.caseId)}</strong> · ${state[step.status]}
        ${step.message ? `<small>${e(step.message)}</small>` : ''}
        ${step.result?.type==='video' ? `<a class="text-btn" href="/api/jobs/${step.jobId}/result" target="_blank" rel="noopener">查看样例视频</a>` : ''}
        ${step.result?.nodeCount ? `<small>${step.result.nodeCount} 个节点 · ${e(step.result.nodeKinds.join(' / '))}</small>` : ''}
        ${step.result?.metrics ? `<small>${step.result.metrics.width} × ${step.result.metrics.height} · SHA-256 ${e(step.result.metrics.sha256.slice(0,12))}…</small>
          <small>${e(checks.get(step.jobId) || '等待本机图像验证')}</small><a class="text-btn" href="/api/jobs/${step.jobId}/result" target="_blank" rel="noopener">查看样例图像</a>` : ''}</li>`).join('')}</ol></section>`;
  }
  function testEditor() {
    const grant = scopedTestGrant();
    if (!grant) return '';
    const steps = grant.routes.flatMap(rule => rule.caseIds.map(caseId => ({rule,caseId})));
    return `<section class="mh-card"><h4>固定样例批次</h4>
      <p class="muted">${e(channel()?.label)} · 授权于 ${time(grant.issuedAt)} · ${e(grant.id.slice(-8))}</p>
      <form data-mh-form="run" data-grant="${e(grant.id)}"><fieldset class="mh-test-steps" ${disabled(batchInProgress())}>
      ${steps.map(({rule,caseId},i) => `<label class="mh-check"><input type="checkbox" name="step" value="${rule.bindingId}/${caseId}" data-cost="${rule.reserveMicros}"
        ${checked(i === 0 && !batchInProgress() && rule.remaining)} ${disabled(!rule.remaining)}> ${e(model(rule.bindingId)?.name)} ·
        ${e(catalog.cases.find(item => item.id === caseId)?.prompt)}</label>`).join('')}
      <p id="mh-run-cost">本批预留 ${money(!batchInProgress() && steps[0]?.rule.remaining ? steps[0].rule.reserveMicros : 0,grant.currency)} · 实际费用未知</p>
      <div><button class="primary-btn" ${disabled(!steps.some(step => step.rule.remaining))}>启动测试</button></div></fieldset></form></section>`;
  }
  function grantCards() {
    return [...catalog.grants].reverse().map(grant =>
      `<article class="mh-card"><strong>${e(catalog.channels.find(item => item.id === grant.channelId)?.label || '已移除渠道')} · ${grant.purpose === 'test' ? '测试' : '创作'}</strong>
      <small>${grant.active ? '有效' : grant.revokedAt ? '已撤销' : '已到期'} · ${time(grant.expiresAt)} 到期</small>
      <p>占用 ${grant.usedCalls}/${grant.maxCalls} 次</p>
      <small>${grant.routes.map(rule => e(model(rule.bindingId)?.name || '已移除模型')+' 余 '+rule.remaining+' 次').join(' · ')}</small>
      <details class="mh-budget-details"><summary>用量明细</summary>
        <p>本机预留 ${money(grant.usedMicros,grant.currency)} / ${money(grant.maxMicros,grant.currency)}</p></details>
      <div class="mh-inline">${grant.active ? button('revoke','撤销授权',grant.id) : ''}
      ${grant.active && grant.purpose === 'test' ? button('test','配置测试批次',grant.id) : ''}
      ${!grant.active || grant.routes.every(rule => !rule.remaining) ? button('renew','准备续额',grant.id) : ''}</div></article>`).join('');
  }
  function runHistory() {
    const history=runPage || {offset:0,runs:catalog.runs,total:catalog.runTotal};
    return history.runs.length ? `<h4>历史批次</h4><div class="mh-inline">
        ${history.runs.map(batch => button('open-run',time(batch.createdAt)+' · '+batchChannel(batch)+' · '+state[batch.status],batch.id)).join('')}</div>
        ${history.total > 30 ? `<div class="mh-inline">${button('prev-batches','上一页','',!history.offset)}
          ${button('next-batches','下一页','',history.offset+30>=history.total)}<span>共 ${history.total} 批</span></div>` : ''}` : '';
  }
  function grants() {
    return `<h3>授权与测试</h3>${grantEditor()}<div class="mh-grants">${grantCards()}</div>
      <div id="mh-test-editor">${testEditor()}</div><div id="mh-run-report">${runReport()}</div>
      <div id="mh-run-history">${runHistory()}</div>`;
  }
  function batchControls() {
    if (!batchInProgress()) return '';
    return `<div id="mh-batch-controls" class="mh-inline" data-state="${e(batchControlState())}">
      ${pendingStart ? `<span role="status">${pendingStart.submitting ? '正在提交测试批次…' :
        '网关可能已接单，正在查询原批次…'}</span>` : ''}
      ${[...activeRuns.values()].map(batch => `<div class="mh-inline">
        ${button('active-run',batchChannel(batch)+' · 在途批次',batch.id)}
        ${button('stop','停止批次',batch.id,stopping.has(batch.id))}</div>`).join('')}
      ${checkDelayed && activeRuns.size ? '<span role="status">批次状态暂未更新，正在重试…</span>' : ''}
      ${refreshAfterRun && !activeRuns.size && !pendingStart ? '<span role="status">正在核对批次用量…</span>' : ''}</div>`;
  }
  function batchControlState() {
    return JSON.stringify([pendingStart?.submitting,[...activeRuns.keys()],[...stopping],checkDelayed]);
  }
  function records() {
    if (job) return `<section class="mh-card"><h3>请求详情</h3><p class="mh-break">${e(job.id)}</p><p>
      ${e(job.routeSnapshot?.channelLabel || '环境渠道')} · ${e(job.routeSnapshot?.upstreamModel || job.model)} · ${e(state[job.status] || job.status)}</p>
      <p>${time(job.createdAt)} · ${job.finishedAt ? Math.max(0,job.finishedAt-job.createdAt)+' 毫秒' : '等待完成'}</p>
      ${job.billing ? `<dl class="mh-budget-totals"><div><dt>本机预留</dt><dd>${e(job.billing.currency)} ${e(job.billing.estimated)}</dd></div>
        <div><dt>实际费用</dt><dd>未知</dd></div></dl>` : ''}
      ${job.caseId ? `<p>样例 ${e(job.caseId)}</p>` : ''}${job.error ? `<p>${e(job.error)}</p>` : ''}
      ${job.result?.type === 'image' ? `<a class="text-btn" href="/api/jobs/${e(job.id)}/result" target="_blank" rel="noopener">打开图像结果</a>` : ''}
      ${job.result?.type === 'video' ? `<a class="text-btn" href="/api/jobs/${e(job.id)}/result" target="_blank" rel="noopener">打开视频结果</a>` : ''}
      ${job.result?.nodes ? `<ul>${job.result.nodes.map(node => `<li>${e(node.kind)} · ${e(node.text)}</li>`).join('')}</ul>` : ''}
      ${button('back-records','返回记录')}</section>`;
    const select = (name,label,options) => `<label>${label}<select name="${name}">${option('','全部')}${options.map(([id,text])=>option(id,text,filters[name])).join('')}</select></label>`;
    return `<h3>调用记录</h3><form class="mh-usage-filters" data-mh-form="usage">
      ${select('purpose','用途',[['create','创作'],['test','测试'],['legacy','环境渠道']])}
      ${select('channel','渠道',catalog.channels.map(item => [item.id,item.label]))}
      ${select('model','模型',catalog.models.map(item => [item.id,item.channelLabel+' / '+item.name]))}
      ${select('status','状态',['running','success','error','cancelled'].map(id => [id,state[id]]))}
      <button class="secondary-btn">查询</button></form>
      <div id="mh-usage-results">${usageResults()}</div>`;
  }
  function usageResults() {
    return `<div class="mh-usage-list">${(usage?.jobs || []).map(record => `<button type="button" data-mh="job" data-id="${e(record.id)}" class="mh-channel">
        <strong>${e(record.routeSnapshot?.channelLabel || '环境渠道')} / ${e(record.routeSnapshot?.upstreamModel || record.model)}</strong>
        <small>${time(record.createdAt)} · ${e(state[record.status] || record.status)} · ${e(evidence[record.evidence] || '历史记录')}</small></button>`).join('') ||
        '<p class="muted">当前筛选没有调用记录。</p>'}</div>
      ${usage?.total > 30 ? `<div class="mh-inline">${button('prev','上一页','',!filters.offset)}
        ${button('next','下一页','',(filters.offset || 0)+30>=usage.total)}<span>共 ${usage.total} 条</span></div>` : ''}`;
  }
  function render(focus) {
    if (!live()) return;
    const scroll = q('.mh-content')?.scrollTop || 0;
    const unlocked = !!catalog && vaultUnlocked();
    root.innerHTML = `<div class="mh-head">${unlocked ? `<nav class="mh-navigation">${[['channels','渠道'],['grants','额度与测试'],['usage','记录']]
      .map(([id,name]) => `<button type="button" data-mh="tab" data-id="${id}" aria-current="${page===id}">${name}</button>`).join('')}</nav>` : ''}
      <span class="mh-env">${status?.evidence === 'fixture' ? '本地 fixture · 无外部费用' : '本机模型网关'}</span>
      ${unlocked ? button('lock','锁定凭据库') : '<span>凭据库已锁定</span>'}</div>
      <div class="mh-message" role="status" tabindex="-1">${e(notice)}</div>
      ${unlocked ? `<div class="mh-layout"><aside class="mh-sidebar">${sidebar()}</aside>
        <main class="mh-content">${page === 'channels' ? channels() : page === 'grants' ? grants() : records()}</main></div>
      <footer class="mh-footer">${batchControls()}
          ${conflict ? button('sync','读取新版本并保留草稿') : ''}
          ${page === 'channels' && draft ? `<span id="mh-dirty">${dirty ? '有未保存的更改' : ''}</span>
          ${draft.id ? button('delete','删除渠道') : ''}<button type="submit" form="mh-channel-form" class="primary-btn" ${disabled(conflict)}>保存渠道</button>` : ''}</footer>` : vault()}`;
    if (q('.mh-content')) q('.mh-content').scrollTop = scroll;
    if (dirty) markDirty();
    if (focus) q(focus)?.focus();
  }
  function resetContentScroll() {
    if (q('.mh-content')) q('.mh-content').scrollTop = 0;
  }
  function markDirty() {
    dirty = true;
    if (q('#mh-dirty')) q('#mh-dirty').textContent = '有未保存的更改';
    root.querySelectorAll('[data-mh="probe"],[data-mh="models"],[data-mh="delete"],[data-mh="clear"],[data-mh="budget"],[data-mh="default"]').forEach(item => item.disabled = true);
  }
  function discard() {
    if ((dirty || manual.upstream) && !window.confirm('放弃此渠道未保存的更改？')) return false;
    dirty = false;
    manual = {};
    return true;
  }
  function grantContext(channelId, draftValues = {}, preferredBinding) {
    if (selected !== channelId || bindingId !== preferredBinding) {
      testGrant = undefined;
      report('');
    }
    selected = channelId;
    bindingId = preferredBinding;
    grantDraft = {...draftValues,channelId};
    preview = undefined;
  }
  function syncDraft(form) {
    const values = formValues(form);
    draft.label = values.label;
    draft.enabled = !!values.enabled;
    draft.concurrency = Number(values.concurrency);
    if (draft.providerId==='compatible') draft.endpoint = values.endpoint.trim();
    for (const [index,row] of draft.bindings.entries()) {
      row.label = values['label-'+index];
      row.enabled = !!values['enabled-'+index];
      if (values['ratio-'+index]) row.defaultRatio=values['ratio-'+index];
      if ('tokens-'+index in values) row.maxTokens=Number(values['tokens-'+index]);
    }
    return values;
  }
  async function mutate(path,value,method='POST',revision=catalog.revision,{savedChannel=false}={}) {
    const result = await adminApi(path,{method,value,revision});
    if (savedChannel) dirty = false;
    conflict = false;
    await load();
    await onChange(true);
    return result;
  }
  async function save(credentialAction,writeOnlyKey) {
    const old = draft.id;
    const value = {providerId:draft.providerId,endpoint:draft.endpoint,concurrency:draft.concurrency,label:draft.label,enabled:draft.enabled,bindings:draft.bindings,credentialAction,writeOnlyKey};
    const result = await mutate(old ? 'channels/'+old : 'channels',value,old ? 'PATCH' : 'POST',catalog.revision,{savedChannel:true});
    selected = result.id;
    draft = copy(channel());
    probes.delete(old);
    report('渠道已保存');
  }
  async function loadUsage() {
    usage = await adminApi(usagePath(filters));
  }
  const usagePath = values => 'usage?'+new URLSearchParams(Object.entries(values).filter(([,value]) => value));
  async function checkPixels(step) {
    if (!step.result?.metrics || checks.has(step.jobId)) return;
    checks.set(step.jobId,'正在解码图像…');
    try {
      const path = '/api/jobs/'+step.jobId+'/result';
      const image = await loadImage(path);
      if (image.naturalWidth !== step.result.metrics.width || image.naturalHeight !== step.result.metrics.height) throw Error();
      const source = {...editSample.source,src:'/assets/provider-samples/source.png'};
      if (step.caseId === 'edit-v1') {
        const {width,height,precision} = await composeSelection(source,path,editSample.annotations,
          fitTransport(source.pixelWidth,source.pixelHeight,image.naturalWidth,image.naturalHeight));
        checks.set(step.jobId,`本机像素检查 · ${width} × ${height} · 保护区变化 ${precision.protectedChanges} · 编辑区变化 ${precision.changed}${precision.changed ? '' : '（需复核）'}`);
      } else checks.set(step.jobId,'本机图像解码及尺寸检查通过');
    } catch {checks.set(step.jobId,'本机图像验证失败');}
  }
  function paint(selector, html) {
    const node = q(selector);
    if (node) node.innerHTML = html();
  }
  function paintBatchControls() {
    const footer = q('.mh-footer');
    if (!footer) return;
    const previous = q('#mh-batch-controls');
    if (!batchInProgress() || previous?.dataset.state !== batchControlState()) {
      previous?.remove();
      footer.insertAdjacentHTML('afterbegin',batchControls());
    }
    const fieldset = q('.mh-test-steps');
    if (fieldset) fieldset.disabled = !!batchInProgress();
  }
  function showBatch(batch) {
    viewedRun = batch;
    paint('#mh-run-report',runReport);
    const unchecked = batch.steps.filter(step => step.status === 'success' && !checks.has(step.jobId));
    if (unchecked.length) void Promise.all(unchecked.map(checkPixels)).then(() => {
      if (live() && catalog && viewedRun?.id === batch.id) paint('#mh-run-report',runReport);
    });
  }
  function clearPending() {
    pendingStart = undefined;
    sessionStorage.removeItem(pendingBatchKey);
  }
  function acceptBatch(batch, show=false) {
    if (pendingStart?.id === batch.id) clearPending();
    if (batch.status === 'running') activeRuns.set(batch.id,batch);
    else {
      activeRuns.delete(batch.id);
      stopping.delete(batch.id);
      refreshAfterRun++;
    }
    if (show || viewedRun?.id === batch.id) showBatch(batch);
    paintBatchControls();
    scheduleBatchCheck();
  }
  function restoreBatches() {
    for (const batch of catalog.activeRuns) activeRuns.set(batch.id,batch);
    const id = sessionStorage.getItem(pendingBatchKey);
    if (id) {
      pendingStart = {id,submitting:false,checkUntil:Date.now()+4000};
      const active = activeRuns.get(id);
      if (active) acceptBatch(active,!viewedRun);
    }
    if (!viewedRun && activeRuns.size) showBatch(activeRuns.values().next().value);
    scheduleBatchCheck();
  }
  function resetBatchView() {
    clearTimeout(timer);
    timer = pendingStart = viewedRun = undefined;
    refreshAfterRun = 0;
    checkDelayed = false;
    activeRuns.clear();
    stopping.clear();
  }
  function scheduleBatchCheck() {
    if (live() && catalog && vaultUnlocked() && batchInProgress() && !polling && !timer) {
      timer = setTimeout(checkBatches,450);
    }
  }
  async function checkBatches() {
    timer = undefined;
    if (!live() || !catalog || !vaultUnlocked()) return;
    polling = true;
    const ticket = pendingStart;
    try {
      const updates = await Promise.allSettled([...activeRuns.values()].map(async batch => {
        const next = await trackedRequest('runs/'+batch.id);
        if (live() && vaultUnlocked() && activeRuns.get(batch.id) === batch) acceptBatch(next);
      }));
      if (!live() || !catalog) return;
      checkDelayed = updates.some(result => result.status === 'rejected');
      if (!vaultUnlocked()) {await hideLockedCatalog();return;}
      if (ticket && !ticket.submitting && pendingStart === ticket) {
        try {
          const batch = await trackedRequest('runs/'+ticket.id);
          if (live() && vaultUnlocked() && pendingStart === ticket) acceptBatch(batch,!viewedRun);
        } catch (error) {
          if (error.code !== 'run_not_found') throw error;
          if (live() && pendingStart === ticket && Date.now() >= ticket.checkUntil) {
            clearPending();
            refreshAfterRun++;
            report('网关未找到该批次。确认用量后可重新启动。');
          }
        }
      }
      if (live() && !busy && vaultUnlocked() && refreshAfterRun) await refreshBatchLedger();
    } catch (error) {
      if (live() && !vaultUnlocked() && catalog) await hideLockedCatalog();
    } finally {
      polling = false;
      if (live() && catalog) paintBatchControls();
      scheduleBatchCheck();
    }
  }
  async function refreshBatchLedger() {
    const before = catalog, count = refreshAfterRun, offset = runPage?.offset;
    const currentFilters = page === 'usage' ? filters : undefined;
    const [next,history,records] = await Promise.all([trackedRequest('catalog'),
      offset && trackedRequest('runs?offset='+offset),currentFilters && trackedRequest(usagePath(currentFilters))]);
    if (!live() || busy || before !== catalog || !vaultUnlocked()) return;
    applyCatalog(next);
    if (runPage?.offset === offset) runPage = history || undefined;
    if (records && currentFilters === filters) usage = records;
    refreshAfterRun -= count;
    paint('.mh-grants',grantCards);
    paint('#mh-test-editor',testEditor);
    paint('#mh-run-history',runHistory);
    paint('#mh-usage-results',usageResults);
    paintBatchControls();
    await onChange(false);
  }
  async function hideLockedCatalog(announce=false) {
    resetBatchView();
    catalog = draft = runPage = undefined;
    await onChange(announce);
    render();
  }
  async function submitBatch(ticket, grantId, steps) {
    try {
      const batch = await adminApi('runs',{method:'POST',value:{runId:ticket.id,grantId,steps},signal:AbortSignal.timeout(3000)});
      if (live() && pendingStart === ticket) acceptBatch(batch,!viewedRun);
    } catch (error) {
      if (!live() || pendingStart !== ticket) return;
      if (error.status >= 400 && error.status < 500 && error.status !== 408) {
        clearPending();
        if (!vaultUnlocked()) await hideLockedCatalog();
        report(error.message,true);
      } else {
        ticket.submitting = false;
        ticket.checkUntil = Date.now()+4000;
      }
      paintBatchControls();
      scheduleBatchCheck();
    }
  }
  async function stopBatch(id) {
    if (!activeRuns.has(id) || stopping.has(id)) return;
    stopping.add(id);
    paintBatchControls();
    try {
      const batch = await adminApi('runs/'+id+'/stop',{method:'POST',value:{},signal:AbortSignal.timeout(3000)});
      if (!live() || !catalog || !vaultUnlocked()) return;
      if (activeRuns.has(id)) acceptBatch(batch);
      report('已请求停止。正在执行的任务可能已产生费用。');
    } catch (error) {
      if (!live()) return;
      stopping.delete(id);
      if (!vaultUnlocked() && catalog) await hideLockedCatalog();
      paintBatchControls();
      report(error.message,true);
    }
  }
  async function action(key,id) {
    if (['channel','new-channel','tab','choose','lock','active-run'].includes(key) && !discard()) return;
    if (key === 'channel' || key === 'new-channel') {
      grantContext(key === 'channel' ? id : undefined);
      draft = selected ? copy(channel()) : {providerId:id,label:'',enabled:true,bindings:[]};
      dirty = key === 'new-channel';
      conflict = false;
      page = 'channels';
      resetContentScroll();
      render(key === 'new-channel' ? '[name="label"]' : `[data-mh="channel"][data-id="${id}"]`);
      return;
    }
    if (key === 'choose') {onChoose(id);return;}
    if (key === 'tab') {
      if (page !== id) {
        preview = undefined;
        report('');
      }
      page = id;
      draft = copy(channel());
      resetContentScroll();
      if (page === 'usage') {job=undefined;await loadUsage();}
    }
    if (key === 'lock') {
      await adminApi('lock',{method:'POST',value:{}});
      setProviderSession();
      testGrant = undefined;
      grantContext(undefined);
      await hideLockedCatalog(true);
      return;
    }
    if (['preset','manual','remove'].includes(key)) {
      const values = syncDraft(q('#mh-channel-form'));
      if (key === 'remove') draft.bindings.splice(Number(id),1);
      else {
        const preset = catalog.templates.find(item => item.id === draft.providerId).presets.find(item => item.id === (key === 'preset' ? id : values.profile));
        const upstreamModel = key === 'preset' ? preset.upstreamModel : values.upstream.trim();
        if (!/^[a-zA-Z0-9][a-zA-Z0-9_./:-]{0,127}$/.test(upstreamModel)) throw Error('请输入有效的上游型号');
        if (draft.bindings.some(item => item.profileId === preset.id && item.upstreamModel === upstreamModel)) throw Error('此模型已在渠道中');
        draft.bindings.push({profileId:preset.id,upstreamModel,label:upstreamModel === preset.upstreamModel ? preset.name : upstreamModel.slice(0,48),
          enabled:draft.providerId==='compatible' || upstreamModel === preset.upstreamModel});
        if (key === 'manual') manual = {profile:preset.id,open:true};
      }
      markDirty();
      render(key === 'remove' ? (draft.providerId==='compatible' ? '[name="upstream"]' : '[data-mh="preset"]:not(:disabled)') : `[name="label-${draft.bindings.length-1}"]`);
      q('[name="key"]').value = values.key;
      return;
    }
    if (key === 'clear' && window.confirm('清除此渠道的 Key 并撤销相关授权？')) {
      syncDraft(q('#mh-channel-form'));
      await save('clear');
    }
    if (key === 'delete') {
      const count = catalog.grants.filter(grant => grant.active && grant.channelId === draft.id).length;
      const reset = draft.bindings.some(item => item.id === catalog.defaultBindingId);
      if (window.confirm(`删除「${draft.label}」？\n模型：${draft.bindings.map(row => row.label).join('、') || '无'}\n有效授权：${count} 份${reset ? '。新项目默认将恢复为 Mock。' : ''}`)) {
        await mutate('channels/'+draft.id,{},'DELETE');
        grantContext(catalog.channels[0]?.id);
        draft = copy(channel());
        report('渠道已删除');
      }
    }
    if (key === 'default') {
      if (dirty || manual.upstream) return;
      await mutate('default',{bindingId:id},'PUT');
      report('新项目默认模型已保存');
    }
    if (key === 'probe' || key === 'models') {
      if (dirty || q('[name="key"]').value) throw Error('请先保存渠道更改');
      manual.open = q('.mh-manual').open;
      const current = draft.id;
      const value = await adminApi('channels/'+current+'/'+key,{method:'POST',revision:catalog.revision,value:{channelRevision:draft.revision}});
      if (!live() || dirty || draft?.id !== current) return;
      probes.set(current,value);
      report(value.message,value.state === 'error');
    }
    if (key === 'budget') {
      if (dirty || !discard()) return;
      page = 'grants';
      grantContext(model(id)?.channelId,{purpose:'create'},id);
      resetContentScroll();
    }
    if (key === 'edit-grant') preview = undefined;
    if (key === 'sync') {
      await load();
      const latest = channel();
      if (dirty && draft?.id && !latest) {
        draft = {...draft,id:undefined,configured:false,bindings:draft.bindings.map(row => ({...row,id:undefined}))};
        grantContext(undefined);
        report('原渠道已被删除。草稿可保存为新渠道，请重新输入 Key。');
      } else {
        if (dirty && latest) {
          draft.configured = latest.configured;
          draft.credentialUpdatedAt = latest.credentialUpdatedAt;
          const currentIds = new Set(latest.bindings.map(row => row.id));
          draft.bindings = draft.bindings.map(row => row.id && !currentIds.has(row.id) ? {...row,id:undefined} : row);
        }
        report('已读取最新配置。请核对草稿和 Key 后再提交。');
      }
      conflict = false;
      preview = undefined;
    }
    if (key === 'confirm-grant') {
      if (!preview || preview.revision !== catalog.revision || preview.value.channelId !== selected) {
        preview = undefined;
        throw Error('授权目标已变更，请重新预览。');
      }
      const {value,revision} = preview;
      preview = undefined;
      const record = await mutate('grants',{...value,confirm:true},'POST',revision);
      preview = undefined;
      grantDraft = {};
      testGrant = record.purpose === 'test' ? record.id : undefined;
      report('授权已保存');
    }
    if (key === 'revoke' && window.confirm('撤销授权？之前的预留和任务记录仍可查询。')) {
      await mutate('grants/'+id+'/revoke',{});
      report('授权已撤销');
    }
    if (key === 'renew') {
      const record = catalog.grants.find(item => item.id === id);
      if (record.active) {
        if (!window.confirm('撤销现有授权，并按原范围准备新授权？')) return;
        await mutate('grants/'+id+'/revoke',{});
      }
      grantContext(record.channelId,{purpose:record.purpose,maxCalls:record.maxCalls,maxAmount:String(record.maxMicros/1e6),
        routes:record.routes.map(rule => ({...rule,reserve:String(rule.reserveMicros/1e6)}))});
    }
    if (key === 'test') {
      const grant = catalog.grants.find(item => item.id === id && item.active && item.purpose === 'test');
      if (!grant) throw Error('测试授权已失效');
      if (selected !== grant.channelId) grantContext(grant.channelId);
      testGrant = grant.id;
    }
    if (key === 'open-run') showBatch(await trackedRequest('runs/'+id));
    if (key === 'active-run') {
      const batch = activeRuns.get(id);
      if (!batch) return;
      page = 'grants';
      showBatch(batch);
    }
    if (key === 'prev-batches' || key === 'next-batches') {
      const offset = Math.max(0,(runPage?.offset || 0)+(key === 'next-batches' ? 30 : -30));
      runPage = await adminApi('runs?offset='+offset);
      if (!offset) {
        catalog.runs = runPage.runs;
        catalog.runTotal = runPage.total;
        runPage = undefined;
      }
    }
    if (key === 'job') {
      const response = await fetch('/api/jobs/'+id);
      if (!response.ok) throw Error('无法读取原任务');
      job = await response.json();
    }
    if (key === 'back-records') job=undefined;
    if (key === 'prev' || key === 'next') {
      filters.offset = Math.max(0,(filters.offset || 0)+(key === 'next' ? 30 : -30));
      await loadUsage();
    }
    render(key === 'tab' ? `[data-mh="tab"][data-id="${id}"]` : undefined);
  }
  async function guard(fn) {
    if (busy) return;
    busy=true;
    root.setAttribute('aria-busy','true');
    try {await fn();}
    catch (error) {
      if (!live()) return;
      if (!vaultUnlocked() && catalog) await hideLockedCatalog();
      if (error.code === 'revision_conflict') {
        if (dirty && q('#mh-channel-form')) syncDraft(q('#mh-channel-form'));
        conflict = true;
        render();
      }
      if (page === 'grants' && !preview && q('[data-mh="confirm-grant"]')) render();
      report(error.code === 'revision_conflict' ? '另一标签已保存新版本。请读取新版本再核对已保留的草稿。' : error.message,true);
    }
    finally {busy=false;root.removeAttribute('aria-busy');}
  }
  root.addEventListener('click', event => {
    const control=event.target.closest('[data-mh]');
    if (!control) return;
    event.preventDefault();
    const {mh,id} = control.dataset;
    if (mh === 'stop') void stopBatch(id);
    else void guard(() => action(mh,id));
  });
  root.addEventListener('input', event => {
    if (event.target.closest('[data-mh-form="channel"]')) {
      const {name,value} = event.target;
      if (name === 'upstream' || name === 'profile') {
        manual[name] = value;
        manual.open = true;
        const defaults = q('[data-mh="default"][data-id="mock"]');
        if (defaults) defaults.disabled = dirty || !!manual.upstream;
      } else markDirty();
    }
    const form = event.target.closest('[data-mh-form="run"]');
    const record = form && scopedTestGrant();
    if (record) {
      q('#mh-run-cost').textContent='本批预留 '+money([...form.querySelectorAll('[name="step"]:checked')]
        .reduce((sum,item) => sum+Number(item.dataset.cost),0),record.currency)+' · 实际费用未知';
    }
  });
  root.addEventListener('change', event => {
    const form = event.target.closest('[data-mh-form="grant"]');
    if (form && ['purpose','channel'].includes(event.target.name)) {
      const value = compilation(form);
      if (event.target.name === 'channel') value.maxAmount = '';
      grantContext(value.channelId,{...value,routes:[]},event.target.name === 'purpose' ? bindingId : undefined);
      render(`[name="${event.target.name}"]`);
    }
  });
  root.addEventListener('submit', event => {
    const form=event.target;
    const type=form.dataset.mhForm;
    if (!type) return;
    event.preventDefault();
    void guard(async () => {
      if (type === 'vault') {
        const {password,repeat}=formValues(form);
        form.reset();
        if (!status.initialized && repeat !== password) throw Error('两次输入的口令不同');
        const result=await adminApi(status.initialized ? 'unlock' : 'init',{method:'POST',value:{password}});
        setProviderSession(result.token);
        await load();
        restoreBatches();
        await onChange(false);
        if (page === 'usage') await loadUsage();
      }
      if (type === 'channel') {
        const key=syncDraft(form).key.trim();
        form.elements.key.value='';
        await save(key ? 'replace' : 'keep',key || undefined);
      }
      if (type === 'grant') {
        const value=compilation(form);
        if (!value.routes.length || value.routes.some(rule => !rule.reserve)) throw Error('请选择操作并为每个模型填写单次预留');
        grantContext(value.channelId,value,bindingId);
        preview={value,revision:catalog.revision};
      }
      if (type === 'run') {
        const grant = scopedTestGrant();
        if (batchInProgress()) return;
        if (!form.isConnected || !grant || form.dataset.grant !== grant.id) throw Error('测试目标已变更，请重新配置批次。');
        const steps=new FormData(form).getAll('step').map(value => {
          const [bindingId,caseId]=value.split('/');
          return {bindingId,caseId};
        });
        if (!steps.length) throw Error('请先选择样例');
        const ticket = {id:crypto.randomUUID(),submitting:true};
        sessionStorage.setItem(pendingBatchKey,ticket.id);
        pendingStart = ticket;
        viewedRun = undefined;
        paint('#mh-run-report',runReport);
        paintBatchControls();
        report('');
        void submitBatch(ticket,grant.id,steps);
        return;
      }
      if (type === 'usage') {filters=formValues(form);await loadUsage();}
      render(type === 'grant' ? '[data-mh="confirm-grant"]' : undefined);
    });
  });
  render();
  void guard(async () => {
    status=await adminApi('status');
    if (vaultUnlocked()) {
      try {await load();}
      catch (error) {if (vaultUnlocked()) throw error;}
    }
    if (catalog) {
      if (page === 'usage') await loadUsage();
      restoreBatches();
    }
    render(status.initialized && !catalog ? '[name="password"]' : undefined);
  });
  return () => {
    if (!discard()) return false;
    closed=true;
    clearTimeout(timer);
    root.querySelectorAll('input[type="password"]').forEach(input => input.value='');
    return true;
  };
}
