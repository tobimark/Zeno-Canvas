// Match the retained image to a provider return that discarded or moved its
// padding. The normal coordinate always runs from the retained side outward.
const SIZE=96;
const clamp=(v,min,max)=>Math.max(min,Math.min(v,max));

function orientation(width,height,strip) {
  const horizontal=strip.w===width && strip.h<height && strip.x===0;
  const vertical=strip.h===height && strip.w<width && strip.y===0;
  if ((!horizontal && !vertical) || (horizontal && strip.y!==0 && strip.y+strip.h!==height) ||
      (vertical && strip.x!==0 && strip.x+strip.w!==width)) return;
  const reverse=horizontal?strip.y===0:strip.x===0;
  const seam=1-(horizontal?strip.h/height:strip.w/width);
  if (seam<.45 || seam>.96) return;
  return {horizontal,reverse,seam};
}

function field(rgba,horizontal,reverse) {
  const stride=SIZE*3, data=new Float32Array(SIZE*stride);
  for (let d=0;d<SIZE;d++) for (let u=0;u<SIZE;u++) {
    const n=reverse?SIZE-1-d:d;
    const src=4*(horizontal?n*SIZE+u:u*SIZE+n);
    data[d*stride+u*3]=.299*rgba[src]+.587*rgba[src+1]+.114*rgba[src+2];
  }
  for (let d=1;d<SIZE-1;d++) for (let u=1;u<SIZE-1;u++) {
    const i=d*stride+u*3;
    data[i+1]=data[i+3]-data[i-3];
    data[i+2]=data[i+stride]-data[i-stride];
  }
  return data;
}

function samples(source,seam,near) {
  const points=[];
  const start=near?Math.max(.03,seam-.14):.025;
  for (let d=Math.ceil(start*SIZE);d<Math.floor(seam*SIZE)-1;d+=near?1:4) {
    for (let u=3;u<SIZE-3;u+=4) {
      const i=3*(d*SIZE+u);
      points.push({u:(u+.5)/SIZE,d:(d+.5)/SIZE,l:source[i],gx:source[i+1],gy:source[i+2]});
    }
  }
  return points;
}

function score(points,raw,m) {
  let aa=0,bb=0,ab=0,sa=0,sb=0,ga=0,gb=0,gab=0;
  for (const p of points) {
    const x=(m.t+m.tw*p.u)*SIZE-.5, y=(m.n+m.nw*p.d)*SIZE-.5;
    if (x<0 || y<0 || x>=SIZE-1 || y>=SIZE-1) return -1;
    const ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;
    const i=3*(iy*SIZE+ix), j=i+3*SIZE;
    const a=raw[i]+fx*(raw[i+3]-raw[i]), b=raw[j]+fx*(raw[j+3]-raw[j]);
    const l=a+fy*(b-a);
    // Signed horizontal and vertical gradients distinguish a shifted copy of
    // the same scene from an unrelated scene with a similar color distribution.
    const k=3*((iy+(fy>=.5?1:0))*SIZE+ix+(fx>=.5?1:0));
    const dx=raw[k+1],dy=raw[k+2];
    sa+=p.l; sb+=l; aa+=p.l*p.l; bb+=l*l; ab+=p.l*l;
    ga+=p.gx*p.gx+p.gy*p.gy; gb+=dx*dx+dy*dy; gab+=p.gx*dx+p.gy*dy;
  }
  const count=points.length;
  const va=aa-sa*sa/count, vb=bb-sb*sb/count;
  if (Math.min(va,vb)<25*count || Math.min(ga,gb)<10*count) return -1;
  return .72*(ab-sa*sb/count)/Math.sqrt(va*vb)+.28*gab/Math.sqrt(ga*gb);
}

// All model fitting operates on two fixed-size thumbnails. Only high-confidence
// changes to the normal axis are accepted. Tangential bounds retain either the
// input fit or the entire raw width, so corner samples always lie in the PNG.
export function estimateOutpaintRegistration(original,returned,width,height,strip,fit) {
  const view=orientation(width,height,strip);
  if (!view || original.length!==SIZE*SIZE*4 || returned.length!==original.length) return;
  for (let i=3;i<original.length;i+=4) if (original[i]!==255 || returned[i]!==255) return;
  const {horizontal,reverse,seam}=view;
  const source=field(original,horizontal,reverse),raw=field(returned,horizontal,reverse);
  const normal=horizontal?fit.y/fit.canvasHeight:fit.x/fit.canvasWidth;
  const extent=horizontal?fit.height/fit.canvasHeight:fit.width/fit.canvasWidth;
  const prior={t:horizontal?fit.x/fit.canvasWidth:fit.y/fit.canvasHeight,
    tw:horizontal?fit.width/fit.canvasWidth:fit.height/fit.canvasHeight,
    n:reverse?1-normal-extent:normal,nw:extent};
  const scene=samples(source,seam,false),join=samples(source,seam,true);
  const previous=score(scene,raw,prior),oldJoin=score(join,raw,prior);
  if (previous>.92 && oldJoin>.79) return;
  const full={t:0,tw:1,n:0,nw:1};
  const fullScore=score(scene,raw,full);
  let best=fullScore>previous?full:prior, global=Math.max(fullScore,previous),second=-1;
  const trials=[[seam,fullScore]];
  const options=prior.tw>.995?[prior]:[prior,{...prior,t:0,tw:1}];
  for (const tangent of options) {
    for (let size=.70;size<=1.38;size+=.045) for (let offset=-.21;offset<=.22;offset+=.0175) {
      const trial={...tangent,n:prior.n+offset,nw:extent*size};
      if (trial.n<-.005 || trial.n+trial.nw*seam>.976) continue;
      const quality=score(scene,raw,trial);
      trials.push([trial.n+trial.nw*seam,quality]);
      if (quality>global) {best=trial;global=quality;}
    }
  }
  const globalEdge=best.n+best.nw*seam;
  for (const [edge,quality] of trials) if (Math.abs(edge-globalEdge)>.065) second=Math.max(second,quality);
  if (global<.75 || global<previous+.105 || global<second+.025) return;
  let chosen=globalEdge, local=-1;
  // Perspective can drift towards the boundary even when the main scene aligns.
  for (let delta=-.055;delta<=.055;delta+=.003) for (let scale=.90;scale<=1.23;scale+=.05) {
    const edge=globalEdge+delta, nw=best.nw*scale;
    if (edge>.973 || edge<.2) continue;
    const quality=score(join,raw,{...best,n:edge-nw*seam,nw});
    if (quality>local) {local=quality;chosen=edge;}
  }
  if (local<.71 || local<oldJoin+.1 || Math.abs(chosen-prior.n-prior.nw*seam)<.022) return;
  let limit=1;
  // Discard any flat gray transport padding still visible at the far edge.
  while (limit>chosen+.025) {
    const row=Math.min(SIZE-1,Math.floor(limit*SIZE-.5));
    let padding=0;
    for (let u=2;u<SIZE-2;u++) if (Math.abs(raw[3*(row*SIZE+u)]-128)<5) padding++;
    if (padding<(SIZE-4)*.96) break;
    limit=row/SIZE;
  }
  const need=best.nw*(1-seam), end=Math.min(limit,chosen+need);
  // Reject a cropped-away extension. Even a strong overlap cannot reconstruct
  // missing imagery; require at least 27% of the expected strip to be present.
  if (end-chosen<Math.max(.025,need*.27)) return;
  return {...view,t:best.t,tw:best.tw,start:Math.max(0,best.n),edge:chosen,end};
}

function thumbnail(image) {
  const canvas=document.createElement('canvas');
  canvas.width=canvas.height=SIZE;
  const ctx=canvas.getContext('2d',{willReadFrequently:true});
  ctx.imageSmoothingQuality='high';
  ctx.drawImage(image,0,0,SIZE,SIZE);
  return ctx.getImageData(0,0,SIZE,SIZE).data;
}

export function drawRegisteredOutpaint(ctx,source,returned,strip,fit) {
  const {width,height}=source;
  const match=estimateOutpaintRegistration(thumbnail(source),thumbnail(returned),width,height,strip,fit);
  if (!match) return false;
  const {horizontal,reverse,seam,t,tw,start,edge,end}=match;
  const rect=(a,b,u,w,rw,rh)=>horizontal
    ? [u*rw,(reverse?1-b:a)*rh,w*rw,(b-a)*rh]
    : [(reverse?1-b:a)*rw,u*rh,(b-a)*rw,w*rh];
  for (const [a,b,c,d] of [[start,edge,0,seam],[edge,end,seam,1]]) {
    ctx.drawImage(returned,...rect(a,b,t,tw,fit.canvasWidth,fit.canvasHeight),...rect(c,d,0,1,width,height));
  }
  return true;
}
