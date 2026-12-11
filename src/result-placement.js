import {bounds,MAX_OBJECTS,MAX_VERSIONS,uid} from './model.js';
import {rememberVersion} from './edit-stack.js';
import {inheritedAreas} from './edit-session.js';
import {requiredObjectSlots} from './job-state.js';
import {editableAreas} from './precision.js';

export function availableResultSpace(document,output){
 if(document.objects.length+requiredObjectSlots(output)>MAX_OBJECTS)return false;
 return output.type!=='image'||Object.keys(document.versions||{}).length<MAX_VERSIONS;
}
export function arrangeObjects(document,ids){const objs=document.objects.filter(o=>ids.includes(o.id)&&o.kind!=='frame'&&!ids.includes(o.parent));if(objs.length<2)return false;const b=bounds(objs);let x=b.x,y=b.y,rowH=0;const maxW=Math.max(500,b.w);for(const o of objs){if(x>b.x&&x+o.w>b.x+maxW){x=b.x;y+=rowH+42;rowH=0;}o.x=x;o.y=y;x+=o.w+24;rowH=Math.max(rowH,o.h);}for(const f of document.objects.filter(o=>o.kind==='frame')){const children=document.objects.filter(o=>o.parent===f.id);if(children.length){const cb=bounds(children);f.x=Math.min(f.x,cb.x-16);f.y=Math.min(f.y,cb.y-26);f.w=Math.max(f.w,cb.x+cb.w+16-f.x);f.h=Math.max(f.h,cb.y+cb.h+34-f.y);}}}
export function insertResult(document,result,req){
 const b=bounds(document.objects);
 const isMock=req.model==='mock';
 const pos={x:document.objects.length?b.x+b.w+65:70,y:document.objects.length?b.y+26:50};
 let obj;
 if(result.type==='image'){
  const w=Math.min(432,Math.max(180,result.width));
  const title=req.outpaintSourceId?'扩画版本':
   ({'image.merge':'合并版本','image.edit':'编辑版本','image.position':'主体位置校正'})[req.operation]||'生成图像';
  const inherits=['image.edit','image.position'].includes(req.operation)&&editableAreas(req.annotations||[]).length>0;
  obj={id:uid('img'),kind:'image',title:(isMock?'Mock · ':'')+title,...pos,w,
   h:Math.max(1,w*result.height/result.width),src:result.src,pixelWidth:result.width,pixelHeight:result.height,
   annotations:inherits?inheritedAreas(req.annotations):[],
   sourceId:result.sourceId,mock:isMock,requestId:req.id,
   ...(req.outpaintSourceId&&{outpaintInputId:req.sourceId})};
  document.objects.push(obj);rememberVersion(document,obj);
 }else if(result.type==='text'){
  obj={id:uid('text'),kind:'text',title:result.title,text:result.text,...pos,w:355,h:225,mock:isMock,requestId:req.id};
  document.objects.push(obj);
 }else if(result.type==='nodes'){
  const columns=Math.min(3,result.nodes.length);
  obj={id:uid('frame'),kind:'frame',title:result.title||'画布对象',...pos,w:columns*208+24,h:Math.ceil(result.nodes.length/columns)*112+40,requestId:req.id};
  const nodes=result.nodes.map(({kind,text},i)=>({id:uid(),kind,x:pos.x+20+(i%columns)*208,
   y:pos.y+28+Math.floor(i/columns)*112,w:184,h:92,title:kind==='text'?'文本':'图形',text,parent:obj.id,requestId:req.id}));
  document.objects.push(obj,...nodes);
 }else if(result.type==='diagram'){
  const fr={id:uid('frame'),kind:'frame',title:'Mock · 可编辑流程图',x:pos.x,y:pos.y,w:590,h:175};
  document.objects.push(fr);
  const ns=result.labels.map((label,i)=>({id:uid(),kind:'rect',x:pos.x+20+i*195,y:pos.y+50,w:160,h:70,title:label,text:label,parent:fr.id,mock:true}));
  document.objects.push(...ns);
  for(let i=0;i<ns.length-1;i++)document.objects.push({id:uid(),kind:'arrow',x:ns[i].x+ns[i].w,y:ns[i].y+35,w:35,h:1,points:[[0,.5],[1,.5]],title:'连接',parent:fr.id});
  obj=fr;
 }else if(result.type==='layout')arrangeObjects(document,result.ids);
 return obj;
}
