import {clone,uid} from './model.js';
import {loadImage,rasterizeAnnotations,selectionBounds,box999} from './visual.js';
/** Model registry: candidate integrations are intentionally not advertised as live or verified. */
export const MODELS=[
 {id:'mock',name:'Canvas Mock',provider:'本地模拟',ready:true,capabilities:['text','image','edit','layout','diagram'],detail:'零费用 · 模拟结果，仅用于交互验证'},
 {id:'openai',name:'GPT Image',provider:'OpenAI',ready:false,capabilities:[],detail:'待接入 · 具体模型能力须验证'},
 {id:'seedream',name:'Seedream',provider:'火山方舟',ready:false,capabilities:[],detail:'待接入 · 按具体模型注册能力'},
 {id:'gemini',name:'Nano Banana',provider:'Google',ready:false,capabilities:[],detail:'待接入 · 多模态编辑'},
 {id:'wanx',name:'通义万相',provider:'阿里云',ready:false,capabilities:[],detail:'待接入 · 蒙版编辑'},
 {id:'seedance',name:'Seedance',provider:'火山方舟',ready:false,capabilities:[],detail:'待接入 · 视频生成'},
];
export function buildRequest({prompt,mode,model,objects,sourceId,ratio='auto'}){
 const source=objects.find(o=>o.id===sourceId&&o.kind==='image')||objects.find(o=>o.kind==='image'&&o.annotations?.length)||objects.find(o=>o.kind==='image');
 let operation=mode;if(mode==='auto')operation=source?.annotations?.length?'image.edit':source?'image.generate':'text.generate';
 return {version:1,id:uid('req'),operation,model,prompt,context:objects.map(o=>({id:o.id,kind:o.kind,title:o.title||'',...(o.text?{text:o.text}:{}),...(o.kind==='image'?{assetId:o.id,pixelWidth:o.pixelWidth,pixelHeight:o.pixelHeight}:{}),...(o.kind==='frame'?{members:objects.filter(c=>c.parent===o.id).map(c=>c.id)}:{})})),sourceId:source?.id||null,annotations:clone(source?.annotations||[]),referenceIds:objects.filter(o=>o.kind==='image'&&o.id!==source?.id).map(o=>o.id),constraints:{preserveOutsideSelection:true},output:{ratio,count:1},createdAt:Date.now()};
}
export function describeConversions(request){return {sourceId:request.sourceId,normalized:request.annotations,boxes999:request.annotations.map(a=>box999(selectionBounds(a))),notes:'Mask is white on transparent in internal representation; actual API polarity and parameters require provider adaptation.'};}
const wait=(ms,signal)=>new Promise((res,rej)=>{const id=setTimeout(res,ms);signal?.addEventListener('abort',()=>{clearTimeout(id);rej(new DOMException('Aborted','AbortError'));},{once:true});});
export const mockProvider={
 async execute(request,{objects,signal,onEvent}){
  const step=async(msg,ms=380)=>{onEvent?.(msg);await wait(ms,signal);};
  await step('已读取上下文');await step('正在转换视觉指令');
  if(request.model!=='mock')throw Error('模型未连接');
  if(request.operation==='layout'){await step('计算布局');return {type:'layout',ids:request.context.map(c=>c.id),note:'本地规则布局，非 AI'};}
  if(request.operation==='diagram'){await step('构建可编辑节点');return {type:'diagram',title:'流程示例',labels:['输入与需求','分析与规划','执行与验证'],note:'本地预设结构，非 AI'};}
  if(request.operation==='text.generate'){await step('构建模拟文本');return {type:'text',title:'Mock · 指令摘要',text:`【本地模拟，非模型输出】\n任务：${request.prompt}\n引用对象：${request.context.map(c=>c.title||c.kind).join('、')||'无'}\n\n此卡片用于验证 AI 输出回写、版本记录与撤销。`,note:'模拟文本，非 AI'};}
  if(!['image.edit','image.generate'].includes(request.operation))throw Error('不支持的操作');
  await step('生成本地模拟图片',520);
  const source=objects.find(o=>o.id===request.sourceId);const im=await loadImage(source?.src||'assets/studio-original.svg');if(signal?.aborted)throw new DOMException('Aborted','AbortError');
  const c=document.createElement('canvas');const scale=Math.min(1,1400/Math.max(im.naturalWidth,im.naturalHeight));c.width=Math.round(im.naturalWidth*scale);c.height=Math.round(im.naturalHeight*scale);const ctx=c.getContext('2d');ctx.drawImage(im,0,0,c.width,c.height);
  const anns=request.annotations||[];
  if(request.operation==='image.edit'&&anns.length){
   const mask=rasterizeAnnotations(anns,c.width,c.height,'mask');const original=ctx.getImageData(0,0,c.width,c.height);const data=original.data;const a=mask.getContext('2d').getImageData(0,0,c.width,c.height).data;
   // Deliberately simple deterministic tint. Pixels outside the rasterized mask remain untouched.
   for(let i=0;i<data.length;i+=4){const alpha=a[i+3]/255*.52;if(alpha===0)continue;const lum=.21*data[i]+.72*data[i+1]+.07*data[i+2];const tone=[Math.min(255,lum+57),Math.min(255,lum+43),Math.min(255,lum+26)];for(let j=0;j<3;j++)data[i+j]=Math.round(data[i+j]*(1-alpha)+tone[j]*alpha);}ctx.putImageData(original,0,0);
  }else{ctx.fillStyle='rgba(216,189,145,.13)';ctx.fillRect(0,0,c.width,c.height);}
  await step('准备回写画布',230);return {type:'image',src:c.toDataURL('image/png'),width:c.width,height:c.height,sourceId:source?.id,note:'本地像素模拟，不执行语义指令'};
 }
};
export async function executeRequest(request,options){const model=MODELS.find(m=>m.id===request.model);if(!model?.ready)throw Error('该供应商尚未接入，请先使用 Canvas Mock');return mockProvider.execute(request,options);}
