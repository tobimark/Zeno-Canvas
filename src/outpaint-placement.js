// Conservative placement for an isolated, flat-color subject on a solid poster
// extension. Coordinates below are in the clean expanded image, after letterboxing.
export function outpaintShapeBox(path,width,height) {
  if (!Array.isArray(path) || ![5,129].includes(path.length)) return;
  const first=path[0], last=path.at(-1);
  if (!first || !last || Math.abs(first.x-last.x)+Math.abs(first.y-last.y)>1e-6) return;
  let l=1,t=1,r=0,b=0;
  for (const p of path) {
    if (!p || !Number.isFinite(p.x) || !Number.isFinite(p.y)) return;
    l=Math.min(l,p.x); t=Math.min(t,p.y); r=Math.max(r,p.x); b=Math.max(b,p.y);
  }
  if ((r-l)*width<16 || (b-t)*height<16) return;
  const ellipse=path.length===129;
  if (ellipse) {
    const horizontal=first.x>(l+r)/2?1:-1, vertical=path[32].y>(t+b)/2?1:-1;
    for (let i=0;i<128;i++) {
      const {x,y}=path[i], angle=i*Math.PI/64;
      if (Math.abs((2*x-l-r)/(r-l)-horizontal*Math.cos(angle))>1e-5 ||
          Math.abs((2*y-t-b)/(b-t)-vertical*Math.sin(angle))>1e-5) return;
    }
  } else {
    const corners=new Set();
    for (let i=0;i<4;i++) {
      const p=path[i], next=path[i+1];
      if ((p.x!==l && p.x!==r) || (p.y!==t && p.y!==b) ||
          (p.x!==next.x && p.y!==next.y)) return;
      corners.add((p.x===l?0:1)+(p.y===t?0:2));
    }
    if (corners.size!==4) return;
  }
  return {x:Math.round(l*width),y:Math.round(t*height),w:Math.round((r-l)*width),h:Math.round((b-t)*height),ellipse};
}

const distance=(data,i,color)=>Math.max(Math.abs(data[i]-color[0]),Math.abs(data[i+1]-color[1]),Math.abs(data[i+2]-color[2]));

function posterBackground(data,width,height,strip) {
  const center=4*((strip.y+Math.floor(strip.h/2))*width+strip.x+Math.floor(strip.w/2));
  const background=data.slice(center,center+3);
  const step=Math.max(1,Math.floor(Math.min(width,height)/100));
  const palette=new Uint32Array(4096);
  let original=0, flat=0;
  for (let y=0;y<height;y+=step) for (let x=0;x<width;x+=step) {
    const i=4*(y*width+x);
    if (x>=strip.x && y>=strip.y && x<strip.x+strip.w && y<strip.y+strip.h) {
      if (distance(data,i,background)>5) return;
    } else {
      original++;
      if (distance(data,i,background)<=10) flat++;
      palette[(data[i]>>4)*256+(data[i+1]>>4)*16+(data[i+2]>>4)]++;
    }
  }
  if (!original || flat<original*.40) return;
  const dominant=palette.sort().slice(-8).reduce((a,b)=>a+b,0);
  if (dominant>=original*.88) return background;
}

function targetColor(pixels,width,box,background) {
  const bins=new Uint32Array(512), sums=new Uint32Array(1536);
  let samples=0, best=0;
  const step=Math.max(1,Math.floor(Math.min(box.w,box.h)/100));
  for (let y=0;y<box.h;y+=step) for (let x=0;x<box.w;x+=step) {
    if (box.ellipse && (2*x/box.w-1)**2+(2*y/box.h-1)**2>1) continue;
    samples++;
    const i=4*((y+box.y)*width+x+box.x);
    if (distance(pixels,i,background)<100) continue;
    const bin=(pixels[i]>>5)*64+(pixels[i+1]>>5)*8+(pixels[i+2]>>5);
    bins[bin]++;
    for (let c=0;c<3;c++) sums[bin*3+c]+=pixels[i+c];
    if (bins[bin]>bins[best]) best=bin;
  }
  if (bins[best]<samples*.25) return;
  return [0,1,2].map(c=>sums[best*3+c]/bins[best]);
}

// Mark the connected primary color, then flood the exterior of its outline.
// Enclosed lettering and other secondary colors stay in the extracted image.
function component(pixels,width,height,box,color) {
  const tags=new Uint8Array(width*height), queue=new Int32Array(tags.length);
  let start=-1, matching=0, nearest=Infinity;
  for (let y=box.y;y<box.y+box.h;y++) for (let x=box.x;x<box.x+box.w;x++) {
    const index=y*width+x;
    if (distance(pixels,index*4,color)>72) continue;
    matching++;
    const d=(x-box.x-box.w/2)**2+(y-box.y-box.h/2)**2;
    if (d<nearest) {nearest=d;start=index;}
  }
  if (start<0 || matching<box.w*box.h*.32) return;
  let l=width,r=0,t=height,b=0, inBox=0;
  let head=0,tail=0;
  function offer(index,tag) {
    if (tags[index] || (tag===1 && distance(pixels,index*4,color)>72)) return;
    tags[index]=tag; queue[tail++]=index;
  }
  offer(start,1);
  while (head<tail) {
    const k=queue[head++],x=k%width,y=(k-x)/width;
    // A clipped color region cannot supply a complete subject.
    if (x<2 || y<2 || x>=width-2 || y>=height-2) return;
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
    if (x>=box.x && x<box.x+box.w && y>=box.y && y<box.y+box.h) inBox++;
    offer(k-1,1);offer(k+1,1);offer(k-width,1);offer(k+width,1);
  }
  const w=r-l+1,h=b-t+1;
  if (inBox<matching*.97 || tail<w*h*.50 || w/h/(box.w/box.h)<.48 || w/h/(box.w/box.h)>2.1) return;
  if (w<=box.w*1.12 && h<=box.h*1.12 &&
      Math.abs((l+r)/2-box.x-box.w/2)<=box.w*.13 && Math.abs((t+b)/2-box.y-box.h/2)<=box.h*.13) return;
  head=tail=0;
  offer((t-1)*width+l-1,2);
  while (head<tail) {
    const k=queue[head++],x=k%width,y=(k-x)/width;
    if (x>l-1) offer(k-1,2);
    if (x<r+1) offer(k+1,2);
    if (y>t-1) offer(k-width,2);
    if (y<b+1) offer(k+width,2);
  }
  return {x:l,y:t,w,h,contains:(x,y)=>x>=l && x<=r && y>=t && y<=b && tags[y*width+x]!==2};
}

function isolated(original,pixels,width,strip,box,subject,background,color) {
  let residual=0,neutral=0,noise=0,overlap=0,area=0;
  const edges=[new Set(),new Set(),new Set(),new Set()];
  const step=Math.max(1,Math.floor(Math.min(strip.w,strip.h)/200));
  // The dialog centers its brush on the rectangle. Include the outer half
  // of that stroke when matching a generated locator to its recorded path.
  const tolerance=Math.max(3,Math.round(Math.min(box.w,box.h)*.04),
    3+Math.ceil(Math.min(width,original.length/(4*width))*.004));
  const ink=Math.max(2,step+1);
  for (let y=strip.y+2;y<strip.y+strip.h-2;y+=step) for (let x=strip.x+2;x<strip.x+strip.w-2;x+=step) {
    const i=4*(y*width+x);
    if (subject.contains(x,y) || distance(pixels,i,background)<=60) continue;
    if (subject.contains(x-ink,y)||subject.contains(x+ink,y)||subject.contains(x,y-ink)||subject.contains(x,y+ink)) continue;
    if (x>=box.x-tolerance && x<box.x+box.w+tolerance && y>=box.y-tolerance && y<box.y+box.h+tolerance) {
      residual++;
      if (Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2])<=65) {
        neutral++;
        if (Math.abs(x-box.x)<=tolerance) edges[0].add(y);
        if (Math.abs(x-box.x-box.w)<=tolerance) edges[1].add(y);
        if (Math.abs(y-box.y)<=tolerance) edges[2].add(x);
        if (Math.abs(y-box.y-box.h)<=tolerance) edges[3].add(x);
      }
    } else noise++;
  }
  const allowance=Math.max(3,Math.floor(.0025*strip.w*strip.h/(step*step)));
  if (noise>allowance) return false;
  const paper=residual>allowance;
  if (paper && (box.ellipse || neutral<residual*.94 || residual*step*step>box.w*box.h*.58 ||
      Math.max(...color)-Math.min(...color)<90 ||
      Math.max(edges[0].size,edges[1].size)*step<box.h*.35 || Math.max(edges[2].size,edges[3].size)*step<box.w*.65)) return false;
  for (let y=subject.y;y<subject.y+subject.h;y+=step) for (let x=subject.x;x<subject.x+subject.w;x+=step) {
    if (!subject.contains(x,y)) continue;
    area++;
    if (distance(original,4*(y*width+x),color)<50) overlap++;
  }
  return overlap<=area*.05 && {paper,tolerance};
}

function includeEdges(original,pixels,width,height,subject,box,background,paper) {
  const left=Math.max(0,subject.x-3),top=Math.max(0,subject.y-3);
  const right=Math.min(width,subject.x+subject.w+3),bottom=Math.min(height,subject.y+subject.h+3);
  const w=right-left,h=bottom-top,mask=new Uint8Array(w*h);
  let l=right,r=left,t=bottom,b=top;
  for (let y=top;y<bottom;y++) for (let x=left;x<right;x++) {
    if (!subject.contains(x,y)) {
      const i=4*(y*width+x);
      if (distance(pixels,i,background)<45) continue;
      if (paper && x>=box.x-3 && x<=box.x+box.w+3 && y>=box.y-3 && y<=box.y+box.h+3 &&
          Math.max(pixels[i],pixels[i+1],pixels[i+2])-Math.min(pixels[i],pixels[i+1],pixels[i+2])<75) continue;
      if (distance(original,i,background)>65 && distance(pixels,i,original.subarray(i,i+3))<45) continue;
      let touches=false;
      for (let dy=-3;dy<=3&&!touches;dy++) for (let dx=-3;dx<=3;dx++) {
        if (subject.contains(x+dx,y+dy)) {touches=true;break;}
      }
      if (!touches) continue;
    }
    mask[(y-top)*w+x-left]=1;
    l=Math.min(l,x);r=Math.max(r,x);t=Math.min(t,y);b=Math.max(b,y);
  }
  return {x:l,y:t,w:r-l+1,h:b-t+1,contains:(x,y)=>x>=l&&x<=r&&y>=t&&y<=b&&mask[(y-top)*w+x-left]===1};
}

function clearFootprint(candidate,width,strip,box,subject,background,{paper,tolerance}) {
  const mask=new Uint8Array(strip.w*strip.h);
  for (let v=0;v<strip.h;v++) for (let u=0;u<strip.w;u++) {
    const x=strip.x+u,y=strip.y+v,i=4*(y*width+x);
    const onBoard=paper && x>=box.x-tolerance && x<box.x+box.w+tolerance &&
      y>=box.y-tolerance && y<box.y+box.h+tolerance && distance(candidate,i,background)>40 &&
      Math.max(candidate[i],candidate[i+1],candidate[i+2])-Math.min(candidate[i],candidate[i+1],candidate[i+2])<=100;
    if (subject.contains(x,y) || onBoard) mask[v*strip.w+u]=1;
  }
  // Include a narrow anti-alias fringe. Leave the model's other background
  // pixels intact, including low-contrast gradients and paper texture.
  for(let radius=1;radius<=3;radius++)for (let v=1;v<strip.h-1;v++) for (let u=1;u<strip.w-1;u++) {
    const k=v*strip.w+u;
    if (!mask[k] && (mask[k-1]===radius || mask[k+1]===radius ||
        mask[k-strip.w]===radius || mask[k+strip.w]===radius)) mask[k]=radius+1;
  }
  // Interpolate the low-frequency color inside the hole from a coarse grid
  // of undamaged background samples. Individual JPEG edge pixels would smear
  // into horizontal stripes if used as scanline endpoints.
  const cell=Math.max(8,Math.min(40,Math.floor(Math.min(strip.w,strip.h)/10)),Math.ceil(Math.max(strip.w,strip.h)/64));
  const cols=Math.ceil(strip.w/cell), rows=Math.ceil(strip.h/cell), size=cols*rows;
  const grid=new Float32Array(size*3),counts=new Uint32Array(size),anchors=[];
  for(let v=2;v<strip.h-2;v+=3)for(let u=2;u<strip.w-2;u+=3){
    if(mask[v*strip.w+u])continue;
    const i=4*((strip.y+v)*width+strip.x+u);
    if(distance(candidate,i,background)>42)continue;
    const k=Math.floor(v/cell)*cols+Math.floor(u/cell);
    for(let c=0;c<3;c++)grid[k*3+c]+=candidate[i+c];
    counts[k]++;
  }
  for(let k=0;k<size;k++)if(counts[k]>=3){
    for(let c=0;c<3;c++)grid[k*3+c]/=counts[k];
    anchors.push(k);
  }
  for(let k=0;k<size;k++)if(counts[k]<3){
    const x=k%cols,y=Math.floor(k/cols);
    let total=0,r=0,g=0,b=0;
    for(const a of anchors){
      const dx=x-a%cols, dy=y-Math.floor(a/cols), weight=1/(1+dx*dx+dy*dy)**2;
      total+=weight;r+=weight*grid[a*3];g+=weight*grid[a*3+1];b+=weight*grid[a*3+2];
    }
    grid.set(total?[r/total,g/total,b/total]:background.subarray(0,3),k*3);
  }
  for(let v=0;v<strip.h;v++)for(let u=0;u<strip.w;u++)if(mask[v*strip.w+u]){
    const gx=Math.max(0,Math.min(cols-1,u/cell-.5)), gy=Math.max(0,Math.min(rows-1,v/cell-.5));
    const x=Math.floor(gx),y=Math.floor(gy), fx=gx-x,fy=gy-y;
    const a=3*(y*cols+x), b=3*(y*cols+Math.min(x+1,cols-1));
    const c=3*(Math.min(y+1,rows-1)*cols+x),d=3*(Math.min(y+1,rows-1)*cols+Math.min(x+1,cols-1));
    const i=4*((strip.y+v)*width+strip.x+u);
    for(let channel=0;channel<3;channel++)candidate[i+channel]=(1-fy)*((1-fx)*grid[a+channel]+fx*grid[b+channel])+
      fy*((1-fx)*grid[c+channel]+fx*grid[d+channel]);
  }
}

function place(candidate,width,strip,box,subject,background,evidence) {
  const scale=Math.min(1,box.w/subject.w,box.h/subject.h);
  const w=Math.max(1,Math.round(subject.w*scale)),h=Math.max(1,Math.round(subject.h*scale));
  const left=box.x+Math.floor((box.w-w)/2),top=box.y+Math.floor((box.h-h)/2);
  const patch=new Uint8ClampedArray(w*h*4);
  const sx=subject.w/w, sy=subject.h/h;
  for (let y=0;y<h;y++) for (let x=0;x<w;x++) {
    const x0=subject.x+x*sx, x1=subject.x+(x+1)*sx, y0=subject.y+y*sy, y1=subject.y+(y+1)*sy;
    const out=4*(y*w+x);
    let red=0,green=0,blue=0,coverage=0;
    for (let v=Math.floor(y0);v<y1;v++) for (let u=Math.floor(x0);u<x1;u++) {
      if (!subject.contains(u,v)) continue;
      const weight=(Math.min(x1,u+1)-Math.max(x0,u))*(Math.min(y1,v+1)-Math.max(y0,v))/(sx*sy);
      const k=4*(v*width+u);
      red+=weight*candidate[k];green+=weight*candidate[k+1];blue+=weight*candidate[k+2];coverage+=weight;
    }
    if (coverage) {
      patch[out]=red/coverage;patch[out+1]=green/coverage;patch[out+2]=blue/coverage;patch[out+3]=255*coverage;
    }
  }
  clearFootprint(candidate,width,strip,box,subject,background,evidence);
  for (let y=0;y<h;y++) for (let x=0;x<w;x++){
    const i=4*(y*w+x),dest=4*((top+y)*width+left+x),alpha=patch[i+3]/255;
    for (let c=0;c<3;c++) candidate[dest+c]=patch[i+c]*alpha+candidate[dest+c]*(1-alpha);
  }
}

export function fitOutpaintSubject(original,candidate,width,height,strip,paths) {
  if (!strip || paths?.length!==1 || width*height>4000000 || original.length!==candidate.length ||
      original.length!==4*width*height) return false;
  const {x,y,w,h}=strip;
  if (![x,y,w,h].every(Number.isInteger) || x<0 || y<0 || w<=0 || h<=0 || x+w>width || y+h>height ||
      !((w===width && h<height && (y===0 || y+h===height)) ||
        (h===height && w<width && (x===0 || x+w===width)))) return false;
  const box=outpaintShapeBox(paths[0],width,height);
  const margin=Math.max(4,Math.min(w,h)*.04);
  if (!box || box.x<x+margin || box.y<y+margin || box.x+box.w>x+w-margin || box.y+box.h>y+h-margin) return false;
  const background=posterBackground(original,width,height,strip);
  if (!background) return false;
  for (let i=3;i<original.length;i+=4) if (original[i]!==255 || candidate[i]!==255) return false;
  const color=targetColor(candidate,width,box,background);
  if (!color) return false;
  const subject=component(candidate,width,height,box,color);
  const evidence=subject && isolated(original,candidate,width,strip,box,subject,background,color);
  if (!evidence) return false;
  const shape=includeEdges(original,candidate,width,height,subject,box,background,evidence.paper);
  place(candidate,width,strip,box,shape,background,evidence);
  return true;
}
