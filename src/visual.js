import {clamp} from './model.js';
export function normalizePoint(x,y,object){return [clamp((x-object.x)/object.w,0,1),clamp((y-object.y)/object.h,0,1)];}
export function rectFrom(a,b){return {x:Math.min(a[0],b[0]),y:Math.min(a[1],b[1]),w:Math.abs(a[0]-b[0]),h:Math.abs(a[1]-b[1])};}
export function box999(a){return [a.x,a.y,a.x+a.w,a.y+a.h].map(v=>Math.round(clamp(v,0,1)*999));}
export const brushDiameter = (annotation,width) => Math.max(3,(annotation.width||.035)*width);
export const sourcePoints = (points,width,height) => points.map(([x,y])=>[x*width,y*height]);
export function selectionBounds(a,width,height){
 if(['rect','ellipse'].includes(a.type))return {x:a.x,y:a.y,w:a.w,h:a.h};
 if(a.type==='point'){const x=clamp(a.x-.035,0,1),y=clamp(a.y-.035,0,1);return {x,y,w:clamp(a.x+.035,0,1)-x,h:clamp(a.y+.035,0,1)-y};}
 const points=a.points||[];
 if(!points.length)return {x:0,y:0,w:0,h:0};
 let left=1,top=1,right=0,bottom=0;
 for(const [x,y] of points){
  left=Math.min(left,x);top=Math.min(top,y);right=Math.max(right,x);bottom=Math.max(bottom,y);
 }
 if(a.type==='brush'&&width&&height){
  const radius=brushDiameter(a,width)/2;
  left=clamp(left-radius/width,0,1);right=clamp(right+radius/width,0,1);
  top=clamp(top-radius/height,0,1);bottom=clamp(bottom+radius/height,0,1);
 }
 return {x:left,y:top,w:right-left,h:bottom-top};
}
/** Draw normalized vector annotations to image-sized canvas. Mask is white on transparent; provider adapter must map polarity. */
export function drawAnnotations(ctx,annotations,w,h,{mask=false}={}){
 for(const a of annotations){
  const color=mask?'#ffffff':a.color||'#cb604e'; ctx.save();ctx.strokeStyle=color;ctx.fillStyle=color;ctx.lineWidth=a.type==='brush'?brushDiameter(a,w):Math.max(3,.006*w);ctx.lineCap='round';ctx.lineJoin='round';
  ctx.beginPath();
  if(a.type==='rect'){ctx.rect(a.x*w,a.y*h,a.w*w,a.h*h);mask?ctx.fill():ctx.stroke();}
  else if(a.type==='ellipse'){ctx.ellipse((a.x+a.w/2)*w,(a.y+a.h/2)*h,Math.max(1,a.w*w/2),Math.max(1,a.h*h/2),0,0,2*Math.PI);mask?ctx.fill():ctx.stroke();}
  else if(a.type==='point'){ctx.arc(a.x*w,a.y*h,Math.max(8,.022*w),0,Math.PI*2);mask?ctx.fill():ctx.stroke();}
  else if(a.points?.length){sourcePoints(a.points,w,h).forEach(([x,y],i)=>i?ctx.lineTo(x,y):ctx.moveTo(x,y));if(a.type==='lasso'){ctx.closePath();mask?ctx.fill():ctx.stroke();}else if(a.type==='arrow'){const end=a.points.at(-1),start=a.points[0],dx=(end[0]-start[0])*w,dy=(end[1]-start[1])*h,angle=Math.atan2(dy,dx),r=.025*w;ctx.stroke();ctx.beginPath();ctx.moveTo(end[0]*w-r*Math.cos(angle-.5),end[1]*h-r*Math.sin(angle-.5));ctx.lineTo(end[0]*w,end[1]*h);ctx.lineTo(end[0]*w-r*Math.cos(angle+.5),end[1]*h-r*Math.sin(angle+.5));ctx.stroke();}else ctx.stroke();}
  ctx.restore();
 }
}
export function rasterizeAnnotations(annotations,w,h,mode='mask'){
 const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;drawAnnotations(canvas.getContext('2d'),annotations,w,h,{mask:mode==='mask'});return canvas;
}
export function loadImage(src){return new Promise((resolve,reject)=>{const image=new Image();image.onload=()=>resolve(image);image.onerror=()=>reject(Error('无法读取图片'));image.src=src;});}
