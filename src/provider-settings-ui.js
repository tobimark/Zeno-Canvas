export const e = value => String(value ?? '').replace(/[&<>"']/g, char =>
  ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'})[char]);
export const checked = value => value ? 'checked' : '';
export const disabled = value => value ? 'disabled' : '';
export const time = value => value ? new Date(value).toLocaleString('zh-CN',{hour12:false}) : '—';
export const button = (action, text, id='', off=false, variant='secondary') =>
  `<button class="${variant}-btn" type="button" data-mh="${action}"
    data-id="${e(id)}" ${disabled(off)}>${e(text)}</button>`;
export const option = (id,name,selected) => `<option value="${e(id)}" ${id === selected ? 'selected' : ''}>${e(name)}</option>`;
export const evidence = {fixture:'本地 fixture',live:'真实渠道',local:'本机校验'};
export const state = {running:'在途',success:'已返回',error:'失败',cancelled:'已停止本地等待',skipped:'未执行',
  queued:'等待执行',complete:'批次完成',stopped:'批次已停止'};
