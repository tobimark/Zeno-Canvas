import {clone,uid} from './model.js';
import {loadImage,selectionBounds,box999} from './visual.js';
import {MODELS} from './registry.js';
import {executeRemote} from './remote.js';
import {composeSelection, pixelCanvas, pngBlob} from './precision.js';
import {addAsset} from './assets.js';
import {resolveOperation} from './operation.js';
import {canvasOutpaintGuide,guidedImage,sketchEditAreas,sketchIntent} from './outpaint.js';
export {MODELS};
export function buildRequest({prompt,mode,model,objects,sourceId,ratio='auto',explicit=false,creativeContext='',canvasObjects=[]}){
 const source=objects.find(o=>o.id===sourceId&&o.kind==='image')||(!explicit&&(objects.find(o=>o.kind==='image'&&o.annotations?.length)||objects.find(o=>o.kind==='image')));
 const operation=resolveOperation(mode,MODELS.find(item=>item.id===model)||model,source);
 const editSource=operation==='image.edit'||model==='mock'?source:null;
 const annotations=clone(editSource?.annotations||[]);
 const guide=operation==='image.edit'&&canvasOutpaintGuide(editSource,canvasObjects);
 const area=guide && annotations.find(a=>a.id===guide.regionId && a.type==='rect' && a.role==='edit');
 if(area){
  area.intent=(area.intent||'沿接缝延续原图的背景、线条与光线，填满整个新增区域。')
   .replace('按新增区域草图的位置、比例和轮廓绘制物体，并消除草稿线。',sketchIntent);
  const base=area.intent;
  if(!base.includes(sketchIntent)){
   if(base.length+sketchIntent.length<=160)area.intent=base+sketchIntent;
   else prompt+='\n'+sketchIntent;
  }
  // Dialog strokes already have stored, editable masks. Only canvas objects
  // drawn over the draft need additional masks for this request.
  const canvasPaths=guide.paths.slice(editSource.outpaintSketchPaths?.length||0);
  annotations.push(...sketchEditAreas(canvasPaths,area,editSource.pixelWidth,editSource.pixelHeight));
 }
 return {version:1,id:uid('req'),operation,model,prompt,context:objects.map(o=>({id:o.id,kind:o.kind,title:o.title||'',...(o.text?{text:o.text}:{}),...(o.kind==='image'?{assetId:o.assetId || o.id,pixelWidth:o.pixelWidth,pixelHeight:o.pixelHeight}:{}),...(o.kind==='frame'?{members:objects.filter(c=>c.parent===o.id).map(c=>c.id)}:{})})),sourceId:editSource?.id||null,annotations,...(guide&&{canvasGuide:guide}),referenceIds:objects.filter(o=>o.kind==='image'&&o.id!==editSource?.id).map(o=>o.id),...(creativeContext&&{creativeContext}),constraints:{preserveOutsideSelection:true},output:{ratio,count:1},createdAt:Date.now()};
}
export function describeConversions(request){return {sourceId:request.sourceId,normalized:request.annotations,boxes999:request.annotations.map(a=>box999(selectionBounds(a))),notes:'Mask is white on transparent in internal representation; actual API polarity and parameters require provider adaptation.'};}
const wait=(ms,signal)=>new Promise((res,rej)=>{if(signal?.aborted)return rej(signal.reason);const stop=()=>{clearTimeout(id);rej(signal.reason);};const id=setTimeout(()=>{signal?.removeEventListener('abort',stop);res();},ms);signal?.addEventListener('abort',stop,{once:true});});
export const mockProvider={
 async execute(request,{objects,signal,onEvent,assetOutput=false}){
  const step=async(msg,ms=380)=>{onEvent?.(msg);await wait(ms,signal);};
  await step('已读取上下文');await step('正在转换视觉指令');
  if(request.model!=='mock')throw Error('模型未连接');
  if(request.operation==='layout'){await step('计算布局');return {type:'layout',ids:request.context.map(c=>c.id),note:'本地规则布局，非 AI'};}
  if(request.operation==='diagram'){await step('构建可编辑节点');return {type:'diagram',title:'流程示例',labels:['输入与需求','分析与规划','执行与验证'],note:'本地预设结构，非 AI'};}
  if(request.operation==='text.generate'){await step('构建模拟文本');return {type:'text',title:'Mock · 指令摘要',text:`【本地模拟，非模型输出】\n任务：${request.prompt}\n引用对象：${request.context.map(c=>c.title||c.kind).join('、')||'无'}\n\n此卡片用于验证 AI 输出回写、版本记录与撤销。`,note:'模拟文本，非 AI'};}
  if(!['image.edit','image.generate'].includes(request.operation))throw Error('不支持的操作');
  await step('生成本地模拟图片',520);
  const source=objects.find(o=>o.id===request.sourceId);const im=await loadImage(source?.src||'assets/studio-original.svg');if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const w=im.naturalWidth,h=im.naturalHeight,c=pixelCanvas(w,h),ctx=c.getContext('2d');
  ctx.drawImage(guidedImage(im,request),0,0,w,h);
  ctx.fillStyle='rgba(228,185,111,.35)';
  ctx.fillRect(0,0,w,h);
  const blob=assetOutput?await pngBlob(c):null;
  const proposed=blob?URL.createObjectURL(blob):c.toDataURL('image/png');
  c.width=0;
  let output;
  try{
   output=request.operation==='image.edit'
    ?await composeSelection(source,proposed,request.annotations,undefined,{assetOutput})
    :{src:blob?(await addAsset(blob)).src:proposed,width:w,height:h};
  }finally{if(blob)URL.revokeObjectURL(proposed);}
  await step('准备回写画布',230);
  return {type:'image',...output,sourceId:source?.id,note:'本地像素模拟，不执行语义指令'};
 }
};
export async function executeRequest(request,options) {
  const model=options.selected || MODELS.find(m=>m.id===request.model);
  if(!model?.ready) throw Error('该供应商尚未接入或尚未配置运行权限');
  if(!model.operations.includes(request.operation)) throw Error('所选模型不支持该任务类型');
  return model.id==='mock' ? mockProvider.execute(request,options) : executeRemote(request,options,model);
}
