import {allowedRatios} from './registry.js';
import {operationLabels} from './operation.js';
import {button, checked, disabled, e, evidence, option, state, time} from './provider-settings-ui.js';

export function channelSidebar({catalog,selected,draft,dirty,manual}) {
  return `<div class="mh-channel-nav"><h3>已配置渠道</h3>
    ${catalog.channels.map(channel => {
      const provider = catalog.templates.find(template => template.id === channel.providerId);
      return `<button type="button" class="mh-channel" data-mh="channel" data-id="${e(channel.id)}" aria-current="${selected === channel.id}">
        <strong>${e(channel.label)}</strong><small>${e(provider.name)}<span class="mh-key-state">${channel.enabled ? (channel.configured ? 'Key 已保存' : '缺少 Key') : '已停用'}</span></small>
      </button>`;
    }).join('')}
    <button type="button" class="mh-channel" data-mh="choose" data-id="mock">
      <strong>Canvas Mock</strong><small>本地模拟${catalog.defaultBindingId === 'mock' ? ' · 新项目默认' : ''}</small>
    </button>
    ${catalog.defaultBindingId !== 'mock' ? button('default','默认改为 Mock','mock',dirty||!!manual.upstream) : ''}
    ${catalog.legacy.length ? '<h3>环境渠道</h3>' + catalog.legacy.map(item => button('choose',item.label+' · '+item.remaining+' 次',item.id)).join('') : ''}
    <h3>添加渠道</h3>
    <div class="mh-provider-choices">${catalog.templates.map(template => `
      <button type="button" class="mh-channel" data-mh="new-channel" data-id="${e(template.id)}"
        aria-current="${!draft?.id && draft?.providerId === template.id}">
        <strong>${e(template.name)}</strong><span aria-hidden="true">＋</span>
      </button>`).join('')}</div>
  </div>`;
}

function connection({draft,template,probe}) {
  const compatible = template.id === 'compatible';
  return `<section class="mh-panel">
    <div class="mh-panel-head"><h4>连接</h4>
      <label class="mh-check"><input name="enabled" type="checkbox" ${checked(draft.enabled)}> 启用渠道</label>
    </div>
    <div class="mh-fields">
      <label>渠道名称<input name="label" maxlength="48" value="${e(draft.label)}" placeholder="例如 方舟·创作" required></label>
      <label>API Key<input name="key" type="password" maxlength="512" autocomplete="off"
        placeholder="${draft.configured ? '输入新 Key 可替换' : '输入此渠道的 Key'}"></label>
      ${compatible ? `<label class="mh-field-wide">基础地址<input type="url" name="endpoint" required maxlength="256"
        placeholder="https://api.example.com/v1" value="${e(draft.endpoint)}"></label>` : ''}
    </div>
    <div class="mh-panel-actions mh-probe">
      <small>${draft.configured ? 'Key 已加密保存' : 'Key 尚未保存'}</small>
      ${button('probe','测试连接','',!draft.id || !draft.enabled || template.probe && !draft.configured)}
      ${template.probe ? button('models','拉取模型','',!draft.id || !draft.enabled || !draft.configured) : ''}
      ${probe ? `<p class="mh-probe-result">${e(probe.message)} <time>${time(probe.at)}</time>${probe.lastSuccessAt ? ' · 上次成功 '+time(probe.lastSuccessAt) : ''}</p>` : ''}
    </div>
    <details class="mh-channel-options" data-mh-section="connection-${e(draft.id || template.id)}"><summary>连接选项</summary>
      ${compatible ? '<p class="muted">使用受信任的公网 HTTPS 服务。测试连接会将 Key 发给这个地址。更换地址时请重新填写 Key。</p>' : ''}
      <div class="mh-inline"><label>同时运行的任务上限<select name="concurrency">${Array.from({length:8},(_,i)=>
        option(i+1,i+1+' 个任务',draft.concurrency??2)).join('')}</select></label>
        ${draft.configured ? button('clear','清除 Key') : ''}</div>
    </details>
  </section>`;
}

function modelEditor({row,index,template,draft,desc,isDefault}) {
  const preset = template.presets.find(item => item.id === row.profileId);
  const candidate = template.id !== 'compatible' && preset.upstreamModel !== row.upstreamModel;
  const available = row.id && draft.configured && draft.enabled && row.enabled && !candidate;
  const canChoose = available && desc?.ready;
  const canEnable = available && desc?.blockedReason === '请先启用画布调用';
  const availability = candidate ? '候选型号' : canChoose ? (isDefault ? '新项目默认' : '可在画布使用') :
    canEnable ? '尚未启用' : desc?.blockedReason;
  const checks = desc?.recentChecks || [];
  return `<article class="mh-binding">
    <div class="mh-model-head">
      <div class="mh-model-name"><strong>${e(row.label)}</strong>
        <small>${e(preset.operations.map(op => operationLabels[op]).join(' / '))} · ${preset.references} 张参考图</small></div>
      <div class="mh-model-actions">
        ${canChoose ? button('choose','在画布选用',row.id) : ''}
        ${canEnable ? button('choose','启用并选用',row.id,false,'primary') : ''}
        <small>${e(availability)}</small>
      </div>
    </div>
    <details class="mh-model-options" ${row.id ? `data-mh-section="model-${e(row.id)}"` : 'open'}><summary>模型选项</summary>
      <small>模型标识　${e(row.upstreamModel)}</small>
      <div class="mh-fields">
        <label>显示名称<input name="label-${index}" value="${e(row.label)}" maxlength="48" required></label>
        <label class="mh-check"><input type="checkbox" name="enabled-${index}" ${checked(row.enabled)} ${disabled(candidate)}> 启用</label>
        ${preset.operations.some(op=>op.startsWith('image.')) ? `<label>默认比例<select name="ratio-${index}">${allowedRatios.map(value=>
          option(value,value==='auto'?'自动':value,row.defaultRatio || 'auto')).join('')}</select></label>` : ''}
        ${preset.operations.includes('text.generate') ? `<label>输出上限 · tokens<input type="number" min="128" max="4096" name="tokens-${index}"
          required value="${e(row.maxTokens ?? (row.profileId==='openai-text'?1600:800))}"></label>` : ''}
      </div>
      <small>${e(preset.detail)} · ${candidate ? '等待适配核实' : '真实能力按样例分别验证'}</small>
      ${checks.map(check => `<small>${e(evidence[check.evidence] || '历史记录')} ·
        ${e(operationLabels[check.operation] || check.caseId)} · ${e(state[check.status])} · ${time(check.finishedAt || check.startedAt)}</small>`).join('')}
      <div class="mh-inline">
        ${available && !isDefault ? button('default','设为新项目默认',row.id) : ''}
        ${available ? button('budget','分配额度',row.id) : ''}
        ${desc?.canvasAccess ? button('disable-canvas','停用画布调用',row.id) : ''}
        ${button('remove','移除',index)}
      </div>
    </details>
  </article>`;
}

function modelPicker({draft,template,probe,manual}) {
  const presets = template.presets.filter(preset=>preset.upstreamModel);
  return `${presets.length ? `<div class="mh-inline mh-preset-choices">${presets.map(preset =>
    button('preset','＋ '+preset.name,preset.id,draft.bindings.some(row =>
      row.profileId === preset.id && row.upstreamModel === preset.upstreamModel))).join('')}</div>` : ''}
    <details class="mh-manual mh-channel-options" ${template.id === 'compatible' && !draft.bindings.length || manual.open || manual.upstream ? 'open' : ''}>
      <summary>手动添加型号${probe?.ids.length ? ' · 目录 '+probe.ids.length+' 项' : ''}</summary>
      <div class="mh-fields">
        <label>上游型号<input name="upstream" maxlength="128" list="mh-directory" value="${e(manual.upstream)}"></label>
        <label>能力模板<select name="profile">${template.presets.map(item => option(item.id,item.name,manual.profile)).join('')}</select></label>
      </div>
      <datalist id="mh-directory">${(probe?.ids || []).map(id => option(id,id)).join('')}</datalist>
      <div class="mh-inline">${button('manual','添加绑定')}</div>
    </details>`;
}

export function channelEditor({catalog,draft,model,probe,manual}) {
  if (!draft) return `<div class="mh-onboard"><h3>连接你的模型</h3>
    <p>从左侧选择供应商，添加渠道、保存 Key，再选择要使用的模型。</p>
    ${button('choose','使用 Canvas Mock','mock')}</div>`;
  const template = catalog.templates.find(item => item.id === draft.providerId);
  return `<form data-mh-form="channel" id="mh-channel-form">
    <div class="mh-title">
      <div><h3>${e(draft.label || '新建渠道')}</h3><small>${e(template.name)} · ${e(template.host || '自定义 HTTPS')}</small></div>
    </div>
    ${connection({draft,template,probe})}
    <section class="mh-panel">
      <div class="mh-panel-head"><h4>模型<span class="count">${draft.bindings.length}</span></h4></div>
      <div class="mh-bindings">${draft.bindings.map((row,index) => modelEditor({
        row,index,template,draft,desc:model(row.id),isDefault:catalog.defaultBindingId === row.id
      })).join('')}</div>
      ${modelPicker({draft,template,probe,manual})}
    </section>
  </form>`;
}
