// Coordinates run along the join and out into the new strip. Depth 0 is its
// first editable pixel and depth -1 is the last pixel of the retained image.
function joinGeometry(width,height,strip) {
  if (!strip) return;
  const {x,y,w,h}=strip;
  if (![x,y,w,h].every(Number.isInteger) || x<0 || y<0 || w<1 || h<1 ||
      x+w>width || y+h>height) return;
  if (y===0 && h===height && w<width && (x===0 || x+w===width)) {
    return {start:4*(x===0?w-1:x),along:4*width,out:x===0?-4:4,
      length:height,sourceDepth:width-w,added:w};
  }
  if (x===0 && w===width && h<height && (y===0 || y+h===height)) {
    return {start:4*width*(y===0?h-1:y),along:4,out:y===0?-4*width:4*width,
      length:width,sourceDepth:height-h,added:h};
  }
}

const clamp=(v,lo,hi)=>Math.max(lo,Math.min(v,hi));
const luma=(pixels,k)=>(pixels[k]*.299+pixels[k+1]*.587+pixels[k+2]*.114);
const difference=(a,i,b,j)=>(Math.abs(a[i]-b[j])+Math.abs(a[i+1]-b[j+1])+Math.abs(a[i+2]-b[j+2]))/3;
const spacing=12;
const colorBin=(pixels,i)=>((pixels[i]>>2)<<12)|((pixels[i+1]>>2)<<6)|(pixels[i+2]>>2);

function flatArtwork(source,g) {
  const counts=new Map();
  for (let row=0;row<20;row++) for (let col=0;col<24;col++) {
    const u=Math.floor((col+.5)*g.length/24), d=Math.floor((row+.5)*g.sourceDepth/20)+1;
    const color=colorBin(source,g.start+u*g.along-d*g.out);
    counts.set(color,(counts.get(color)||0)+1);
  }
  const common=[...counts.values()].sort((a,b)=>b-a).slice(0,3);
  return common.reduce((sum,n)=>sum+n,0)>20*24*.7;
}

function matchingOverlap(source,model,g) {
  let sa=0,sb=0,aa=0,bb=0,ab=0,n=0;
  const columns=Math.min(96,Math.floor(g.length/2));
  for (let col=0;col<columns;col++) {
    const u=clamp(Math.floor((col+.5)*g.length/columns),4,g.length-5);
    for (let d=-19;d<=-5;d+=7) {
      let a=0,b=0;
      for (let du=-4;du<=4;du+=4) for (let dd=-2;dd<=2;dd+=2) {
        const k=g.start+(u+du)*g.along+(d+dd)*g.out;
        a+=luma(source,k); b+=luma(model,k);
      }
      a/=9; b/=9;
      n++; sa+=a; sb+=b; aa+=a*a; bb+=b*b; ab+=a*b;
    }
  }
  const va=aa-sa*sa/n, vb=bb-sb*sb/n;
  return va>n && vb>n && ab-sa*sb/n>.25*Math.sqrt(va*vb);
}

function measure(source,model,g,center) {
  const {start,along,out,length}=g;
  const low=Math.max(1,center-spacing), high=Math.min(length-2,center+spacing);
  const levels=new Float32Array(25);
  const palette=new Set(), addedColors=new Set();
  let xx=0, xy=0, textured=0, samples=0, mismatch=0, columns=0;
  for (let u=low;u<=high;u+=2) {
    const edge=start+u*along;
    mismatch+=difference(source,edge-out,model,edge);
    for (let d=-12;d<=12;d++) {
      const i=edge+d*out;
      levels[d+12]+=difference(model,i,model,i-out);
      if (d>=2 && d%2===0) addedColors.add(colorBin(model,i));
    }
    for (let d=-20;d<=-2;d+=2) {
      const i=edge+d*out;
      const dx=luma(source,i+along)-luma(source,i-along);
      const dy=luma(source,i+out)-luma(source,i-out);
      xx+=dx*dx;
      xy+=dx*dy;
      if (Math.abs(dx)+Math.abs(dy)>4) textured++;
      palette.add(colorBin(source,i));
      samples++;
    }
    columns++;
  }
  let peak=0, total=0;
  for (let i=0;i<levels.length;i++) {
    const gradient=levels[i]/columns;
    if (Math.abs(i-12)<=3) peak=Math.max(peak,gradient);
    if (Math.abs(i-12)>=5) total+=gradient;
  }
  const typical=total/16;
  // Keep the edge when the model also drew an abrupt change at the join,
  // e.g. a plaster wall ending in front of a dark passage.
  const hardEdge=peak>Math.max(9,2.7*typical);
  const flat=palette.size<12 || addedColors.size<8 || textured<.27*samples;
  return {slope:clamp(-xy/(xx+.001),-3,3)*.75,
    weight:hardEdge||flat?0:clamp((mismatch/columns-typical-1)/7,0,1),hardEdge};
}

// Use the full registered provider result (before protected pixels are restored)
// for edge detection. Only the added pixels receive any writes.
export function harmonizeOutpaintSeam(originalRGBA,candidateRGBA,width,height,strip) {
  const g=joinGeometry(width,height,strip);
  if (!g || g.length<16 || g.sourceDepth<24 || g.added<13 ||
      originalRGBA.length!==width*height*4 || candidateRGBA.length!==originalRGBA.length) return;
  if (flatArtwork(originalRGBA,g) || !matchingOverlap(originalRGBA,candidateRGBA,g)) return;
  const {start,along,out,length}=g;
  const profiles=[];
  for (let u=0;u<length+spacing;u+=spacing) {
    profiles.push(measure(originalRGBA,candidateRGBA,g,Math.min(u,length-1)));
  }
  // Give detected structural edges a small guard on either end.
  for (let i=0;i<profiles.length;i++) {
    if (profiles[i-1]?.hardEdge || profiles[i+1]?.hardEdge) profiles[i].weight=0;
  }
  if (!profiles.some(profile=>profile.weight>0)) return;
  // Mixing color across transparent coverage would introduce colored fringes.
  for (let i=3;i<originalRGBA.length;i+=4) {
    if (originalRGBA[i]!==255 || candidateRGBA[i]!==255) return;
  }
  const depth=Math.min(24,g.added);
  for (let u=0;u<length;u++) {
    const tile=Math.floor(u/spacing);
    const a=profiles[tile], b=profiles[tile+1], t=u/spacing-tile;
    const weight=a.weight+(b.weight-a.weight)*t;
    if (!weight) continue;
    const slope=a.slope+(b.slope-a.slope)*t;
    for (let d=0;d<depth;d++) {
      const fade=1-d/depth, mix=weight*fade*fade*(3-2*fade);
      // Follow the measured orientation of the source texture into the strip.
      // A direct mirror would kink diagonal fibers into a row of chevrons.
      const pos=clamp(u-(2*d+1)*slope,0,length-1);
      const left=Math.floor(pos), fraction=pos-left;
      const i=start+along*left-out*(d+1);
      const j=left===length-1?i:i+along;
      const dst=start+along*u+out*d;
      for (let c=0;c<3;c++) {
        const donor=originalRGBA[i+c]+(originalRGBA[j+c]-originalRGBA[i+c])*fraction;
        candidateRGBA[dst+c]=Math.round(candidateRGBA[dst+c]+(donor-candidateRGBA[dst+c])*mix);
      }
    }
  }
}
