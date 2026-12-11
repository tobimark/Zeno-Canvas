import {outpaintShapeBox} from './outpaint-placement.js';
import {composeSelection,editImagePair,pngBlob} from './precision.js';
import {savedModelImage} from './remote.js';
import {rectFrom} from './visual.js';

export function correctionGuide(source,request) {
  const guide=request?.canvasGuide;
  if (!source || request?.operation!=='image.edit' || request.model==='mock' || !request.plan?.fit ||
      guide?.coordinateSpace!=='image' || guide.paths?.length!==1 || request.annotations?.length!==1) return;
  const a=request.annotations[0],w=source.pixelWidth,h=source.pixelHeight;
  if (a.id!==source.outpaintAreaId || a.id!==guide.regionId || a.type!=='rect' || a.role!=='edit') return;
  const strip={x:Math.round(a.x*w),y:Math.round(a.y*h),w:Math.round(a.w*w),h:Math.round(a.h*h)};
  const edge=(strip.w===w && strip.x===0 && strip.h>0 && strip.h<h && (strip.y===0 || strip.y+strip.h===h)) ||
    (strip.h===h && strip.y===0 && strip.w>0 && strip.w<w && (strip.x===0 || strip.x+strip.w===w));
  const target=outpaintShapeBox(guide.paths[0],w,h);
  if (!edge || !target || target.x<strip.x || target.y<strip.y ||
      target.x+target.w>strip.x+strip.w || target.y+target.h>strip.y+strip.h) return;
  return {strip,target};
}

function opaqueSolid(ctx,strip) {
  const {data}=ctx.getImageData(strip.x,strip.y,strip.w,strip.h);
  for(let i=0;i<data.length;i+=4){
    if(data[i+3]!==255 || Math.abs(data[i]-data[0])>5 || Math.abs(data[i+1]-data[1])>5 ||
       Math.abs(data[i+2]-data[2])>5)return false;
  }
  return true;
}

export const correctionForm=`<section id="placement-form">
 <p>在模型原图中拖框选取主体。框内全部像素会按原比例放到草图位置，新增区域的其余部分恢复底色。</p>
 <p id="placement-status" role="status">正在读取本机保存的模型原图…</p>
 <div class="placement-pair" hidden>
  <figure><figcaption>模型原图 · 拖动选框</figcaption><div class="placement-frame">
   <canvas id="placement-raw" aria-label="模型原图，拖动选取像素"></canvas><i class="placement-box" hidden></i></div></figure>
  <figure><figcaption>校正预览</figcaption><div class="placement-frame">
   <canvas id="placement-preview" aria-label="校正预览"></canvas><i class="placement-box target"></i></div></figure>
 </div>
 <details id="placement-coordinates" hidden><summary>按像素选框</summary><div>
  ${[['x','左'],['y','上'],['w','宽'],['h','高']].map(([key,title])=>`<label>${title}<input type="number" step="1" name="${key}" aria-label="选框${title}"></label>`).join('')}
 </div></details><div class="modal-actions"><button class="secondary-btn" data-act="close-modal">取消</button>
 <button class="primary-btn" id="placement-save" disabled>保存为新版本</button></div></section>`;

function positionMark(mark,rect,width,height) {
  mark.hidden=!rect;
  if (rect) Object.assign(mark.style,{left:100*rect.x/width+'%',top:100*rect.y/height+'%',
    width:100*rect.w/width+'%',height:100*rect.h/height+'%'});
}

export async function mountCorrection(root,{result,source,request,strip,target,onSave}) {
  const status=root.querySelector('#placement-status'), save=root.querySelector('#placement-save');
  let pair,url;
  try{
    url=URL.createObjectURL(await savedModelImage(request.id));
    if (!root.isConnected) return;
    pair=await editImagePair(source,url,request.plan.fit);
    if (!root.isConnected) return;
    if (!opaqueSolid(pair.base,strip)) throw Error('新增区域带有图案或透明像素，仅支持纯色底图');
  }catch(error){
    if(root.isConnected){
      let message=error.message;
      if(error.status===404)message='本机没有这次任务的模型原图。请在生成该结果的工作空间打开。';
      else if(error instanceof TypeError)message='无法连接本机模型网关。恢复服务后可重新打开。';
      status.textContent=message;
    }
    return;
  }finally{if(url)URL.revokeObjectURL(url);}
  const {base,candidate,width,height}=pair, frame=root.querySelector('.placement-pair');
  const raw=candidate.canvas, preview=root.querySelector('#placement-preview');
  const mark=root.querySelector('.placement-box'), details=root.querySelector('details');
  const fields=[...details.querySelectorAll('input')];
  const placeholder=root.querySelector('#placement-raw');
  raw.id=placeholder.id;raw.setAttribute('aria-label',placeholder.getAttribute('aria-label'));placeholder.replaceWith(raw);
  preview.width=width;preview.height=height;
  frame.style.setProperty('--placement-ratio',String(width/height));
  frame.hidden=details.hidden=false;
  const ctx=preview.getContext('2d');
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(base.canvas,0,0);
  positionMark(root.querySelector('.target'),target,width,height);
  status.textContent='请框选一个主体，也可以按像素输入选框。';
  fields.forEach(input=>{
    const side=['x','w'].includes(input.name)?width:height;
    input.min=input.name==='x'||input.name==='y'?'0':'1';input.max=String(side-Number(input.min==='0'));
  });
  let crop=null,anchor,active,busy=false;
  function showCrop(rect) {
    crop=rect&&rect.w>=1&&rect.h>=1&&rect.x>=0&&rect.y>=0&&rect.x+rect.w<=width&&rect.y+rect.h<=height?rect:null;
    positionMark(mark,crop,width,height);
    save.disabled=!crop;
    ctx.drawImage(base.canvas,target.x,target.y,target.w,target.h,target.x,target.y,target.w,target.h);
    if (!crop) {status.textContent='请在原图内选择有宽度和高度的区域。';return;}
    const scale=Math.min(target.w/crop.w,target.h/crop.h);
    const w=Math.max(1,Math.round(crop.w*scale)),h=Math.max(1,Math.round(crop.h*scale));
    const x=target.x+Math.floor((target.w-w)/2),y=target.y+Math.floor((target.h-h)/2);
    ctx.drawImage(raw,crop.x,crop.y,crop.w,crop.h,x,y,w,h);
    status.textContent=`已选 ${crop.w} × ${crop.h} 像素，放置为 ${w} × ${h} 像素。`;
  }
  function point(event) {
    const bounds=raw.getBoundingClientRect();
    return [['clientX','left','width',width],['clientY','top','height',height]].map(([key,origin,size,pixels])=>
      Math.round(Math.max(0,Math.min(1,(event[key]-bounds[origin])/bounds[size]))*pixels));
  }
  raw.onpointerdown=event=>{
    if (busy || active!==undefined || event.button!==0) return;
    event.preventDefault();
    anchor=point(event);active=event.pointerId;raw.setPointerCapture(active);save.disabled=true;
    positionMark(mark,null,width,height);
  };
  raw.onpointermove=event=>{
    if(event.pointerId===active)positionMark(mark,rectFrom(anchor,point(event)),width,height);
  };
  raw.onpointerup=event=>{
    if(event.pointerId!==active)return;
    const rect=rectFrom(anchor,point(event));active=undefined;
    fields.forEach(input=>input.value=String(rect[input.name]));showCrop(rect);
  };
  raw.onlostpointercapture=()=>{
    if(active!==undefined){active=undefined;positionMark(mark,crop,width,height);save.disabled=!crop;}
  };
  details.oninput=()=>{
    if(busy)return;
    const rect=Object.fromEntries(fields.map(input=>[input.name,input.valueAsNumber]));
    showCrop(Object.values(rect).every(Number.isInteger)?rect:null);
  };
  save.onclick=async()=>{
    if(busy||!crop)return;
    busy=save.disabled=true;
    fields.forEach(input=>input.disabled=true);
    status.textContent='正在校验并保存新版本…';
    let outputURL;
    try{
      outputURL=URL.createObjectURL(await pngBlob(preview));
      if(!root.isConnected)return;
      const output=await composeSelection(result,outputURL,request.annotations,undefined,{assetOutput:true});
      if(root.isConnected)onSave(output,crop);
    }catch(error){if(root.isConnected)status.textContent=error.message||'校正版本保存失败';}
    finally{
      if(outputURL)URL.revokeObjectURL(outputURL);
      busy=save.disabled=false;fields.forEach(input=>input.disabled=false);
    }
  };
}
