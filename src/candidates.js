import {buildRequest} from './providers.js';
import {buildOperationPlan} from './operation.js';
import {uid} from './model.js';

export function candidatePlan(model,input){
  const request=buildRequest({...input,model:model.id,explicit:true});
  request.target={channelLabel:model.channelLabel,host:model.host,upstreamModel:model.upstreamModel,
    profileId:model.profileId,revision:model.routeRevision};
  return buildOperationPlan(request,model,input.objects.find(o=>o.id===request.sourceId),{guideSelection:true});
}

export function eligible(model,operation){
  return model.managed&&!model.canvasAccess&&model.ready&&model.createOperations?.includes(operation)&&model.remaining>0;
}

export function costSummary(entries){
  const totals=new Map();
  for(const {model} of entries){
    const micros=Math.round(model.reserve*1e6);
    if(!Number.isSafeInteger(micros)||micros<=0)throw Error('本机预留信息无效');
    totals.set(model.currency,(totals.get(model.currency)||0)+micros);
  }
  return [...totals].map(([currency,value])=>currency+' '+value/1e6).join(' + ');
}

export function candidateBudgetError(entries){
  for(const {model} of entries){
    const limits=model.candidateLimits;
    if(!limits)continue;
    const shared=entries.filter(item=>item.model.grantId===model.grantId);
    const micros=shared.reduce((sum,item)=>sum+Math.round(item.model.reserve*1e6),0);
    if(shared.length>limits.grantCalls)
      return '共享授权剩余 '+limits.grantCalls+' 次，本次需要 '+shared.length+' 次，请减少方案。';
    if(micros>limits.grantMicros)
      return '共享授权剩余 '+model.currency+' '+limits.grantMicros/1e6+'，本次需预留 '+model.currency+' '+micros/1e6+'，请减少方案。';
    const sameProfile=entries.filter(item=>item.model.profileId===model.profileId);
    if(sameProfile.length>limits.profileCalls)return '所选方案超过该模型类型的剩余次数，请减少方案。';
    if(entries.length>limits.gatewayCalls)return '所选方案超过网关剩余调用次数，请减少方案。';
  }
  return '';
}

// Two distinct channels at a time. Serialize candidates on the same channel.
export async function dispatchCandidates(entries,signal,execute){
  const lanes=new Map();
  for(const entry of entries){
    if(!lanes.has(entry.model.channelId))lanes.set(entry.model.channelId,[]);
    lanes.get(entry.model.channelId).push(entry);
  }
  const queue=[...lanes.values()];
  async function work(){
    while(queue.length&&!signal.aborted){
      for(const entry of queue.shift()){
        if(signal.aborted)return;
        await execute(entry);
      }
    }
  }
  const results=await Promise.allSettled([work(),work()]);
  const failure=results.find(result=>result.status==='rejected');
  if(failure)throw failure.reason;
}

export function chooseCandidates({models,input,openModal,esc,onStart}){
  const rows=models.filter(m=>eligible(m,input.mode)).map(model=>({model,plan:candidatePlan(model,input)}));
  if(!openModal('探索多个方案',`<p class="muted">选择 2–4 个方案。各渠道使用相同的指令和参考图，每个方案单独预留费用。</p>
    <p class="batch-prompt">${esc(input.prompt)}</p>
    <div class="batch-rows">${rows.map(({model:m,plan},i)=>`<label class="batch-option">
     <span><strong>${esc(m.channelLabel)}</strong> · ${esc(m.upstreamModel)}<small>${esc(m.host)} · ${esc(plan.error||
       (m.currency+' '+m.reserve+' / 次 · '+(plan.request.referenceIds.length+(plan.request.sourceId?1:0))+' 张输入图'))}</small></span>
     <select data-candidate="${i}" aria-label="${esc(m.channelLabel+' '+m.upstreamModel)} 方案数" ${plan.error?'disabled':''}>
     ${Array.from({length:Math.min(4,m.remaining)+1},(_,n)=>'<option value="'+n+'">'+n+' 个</option>').join('')}</select>
    </label>`).join('')||'<p>暂无支持此操作的创作授权。请先打开模型管理。</p>'}</div>
    <p role="status" id="batch-budget"></p>
    <div class="modal-actions"><button class="secondary-btn" data-act="close-modal">取消</button>
    <button class="primary-btn" id="batch-start" disabled>确认并提交</button></div>`,true))return;
  const root=document.querySelector('.batch-rows');
  const start=document.querySelector('#batch-start'),summary=document.querySelector('#batch-budget');
  function collect(){
    const entries=[];
    for(const select of root.querySelectorAll('select:not(:disabled)')){
      const row=rows[Number(select.dataset.candidate)];
      const count=Number(select.value);
      if(!Number.isInteger(count)||count<0||count>Math.min(4,row.model.remaining))throw Error('数量超出授权');
      for(let i=0;i<count;i++)entries.push({model:row.model,request:{...row.plan.request,id:uid('req')}});
    }
    const error=entries.length<2||entries.length>4?'请选择 2–4 个方案。':candidateBudgetError(entries);
    start.disabled=!!error;
    summary.textContent=error||entries.length+' 次调用 · 本机合计预留 '+costSummary(entries)+' · 实际费用未知';
    return entries;
  }
  root.onchange=collect;collect();
  start.onclick=async()=>{
    const entries=collect();
    if(start.disabled)return;
    start.disabled=true;root.inert=true;
    try{await onStart(entries,root);}
    catch(error){summary.textContent=error.message;root.inert=false;start.disabled=false;}
  };
}
