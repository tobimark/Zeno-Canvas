function colorDifference(a,b,from,to=from) {
  const i=from*4,j=to*4;
  return (Math.abs(a[i]-b[j])+Math.abs(a[i+1]-b[j+1])+Math.abs(a[i+2]-b[j+2]))/3;
}

// Require a long, coherent cut. A real edge already visible in either input
// is evidence against an artificial seam. Isolated pixels and slight color drift fall through.
export function clippedEditBoundary(original,candidate,mask,width,height) {
  const depth=Math.max(2,Math.min(7,Math.round(Math.min(width,height)/500)));
  function crosses(inner,outer){
    return mask[inner*4+3]===255&&mask[outer*4+3]===0&&
      original[inner*4+3]===255&&original[outer*4+3]===255&&
      candidate[inner*4+3]===255&&candidate[outer*4+3]===255&&
      colorDifference(original,candidate,inner)>68&&colorDifference(original,candidate,outer)>68&&
      colorDifference(original,original,inner,outer)<24&&colorDifference(candidate,candidate,inner,outer)<24;
  }
  function scan(lines,length,lineStride,step){
    const minRun=Math.max(16,Math.ceil(length*.035));
    for(let line=depth;line<lines-depth;line++){
      let entering=0,leaving=0;
      const start=line*lineStride;
      for(let offset=0;offset<length;offset++){
        const index=start+offset*step;
        const ahead=index+depth*lineStride,behind=index-depth*lineStride;
        const before=mask[(index-lineStride)*4+3]>=128,after=mask[index*4+3]>=128;
        entering=!before&&after&&crosses(ahead,behind)?entering+1:0;
        leaving=before&&!after&&crosses(behind,ahead)?leaving+1:0;
        if(entering>=minRun||leaving>=minRun)return true;
      }
    }
    return false;
  }
  return scan(height,width,width,1)||scan(width,height,1,width);
}

// Softens modest lighting and color discontinuities on the editable side only.
// The original mask still defines which pixels must survive verification byte for byte.
export function featherEditBoundary(original,candidate,mask,width,height) {
  const radius=Math.min(20,Math.max(3,Math.round(Math.min(width,height)*.009)));
  const distance=new Uint8Array(width*height);
  for(let i=0;i<distance.length;i++)if(mask[i*4+3])distance[i]=radius;
  for(let y=0;y<height;y++)for(let x=0;x<width;x++){
    const i=y*width+x;
    if(x&&distance[i]>distance[i-1]+1)distance[i]=distance[i-1]+1;
    if(y&&distance[i]>distance[i-width]+1)distance[i]=distance[i-width]+1;
  }
  const softened=new Uint8ClampedArray(mask);
  for(let y=height-1;y>=0;y--)for(let x=width-1;x>=0;x--){
    const i=y*width+x;
    if(x+1<width&&distance[i]>distance[i+1]+1)distance[i]=distance[i+1]+1;
    if(y+1<height&&distance[i]>distance[i+width]+1)distance[i]=distance[i+width]+1;
    if(!distance[i]||distance[i]>=radius||colorDifference(original,candidate,i)>52)continue;
    const blend=distance[i]/radius;
    softened[i*4+3]*=blend*blend*(3-2*blend);
  }
  return softened;
}

function median(values) {
  values.sort((a,b)=>a-b);
  return values[Math.floor(values.length/2)];
}

function closeShortGaps(matte,mask,width,height,limit) {
  function scan(lines,length,lineStride,step){
    for(let line=0;line<lines;line++){
      const start=line*lineStride;
      let previous=-Infinity;
      for(let offset=0;offset<length;offset++){
        const index=start+offset*step;
        if(!mask[index*4+3])previous=-Infinity;
        if(matte[index]!==255)continue;
        if(offset-previous<=limit){
          for(let gap=previous+1;gap<offset;gap++)matte[start+gap*step]=255;
        }
        previous=offset;
      }
    }
  }
  scan(height,width,width,1);
  scan(width,height,1,width);
}

// Remove global exposure drift around a local, substantial change. Use retained
// pixels as a lighting reference, then keep the original wherever the two images
// agree after that correction. Bridge narrow holes within the changed subject.
export function preserveEditLighting(original,candidate,mask,coverage,width,height) {
  const stride=Math.max(2,Math.floor(Math.min(width,height)/280));
  const samples=[];
  let retained=0;
  for(let y=0;y<height;y+=stride)for(let x=0;x<width;x+=stride){
    const index=y*width+x,i=index*4;
    if(mask[i+3]||original[i+3]!==255||candidate[i+3]!==255)continue;
    retained++;
    if(colorDifference(original,candidate,index)>42)continue;
    samples.push([candidate[i]-original[i],candidate[i+1]-original[i+1],candidate[i+2]-original[i+2]]);
  }
  if(samples.length<80||samples.length<retained*.65)return;
  const bias=[0,1,2].map(channel=>median(samples.map(sample=>sample[channel])));
  if(bias.reduce((sum,value)=>sum+Math.abs(value),0)<15)return;
  const distance=(r,g,b)=>(Math.abs(r-bias[0])+Math.abs(g-bias[1])+Math.abs(b-bias[2]))/3;
  const spread=samples.map(value=>distance(...value)).sort((a,b)=>a-b);
  const variance=spread[Math.floor(spread.length*.75)];
  if(variance>12)return;
  const fadeStart=Math.max(10,Math.min(16,variance*1.8));
  const fadeEnd=fadeStart+19;
  const residual=i=>distance(candidate[i]-original[i],candidate[i+1]-original[i+1],candidate[i+2]-original[i+2]);
  let low=0,high=0,editable=0;
  for(let y=0;y<height;y+=stride)for(let x=0;x<width;x+=stride){
    const i=(y*width+x)*4;
    if(mask[i+3]!==255||original[i+3]!==255||candidate[i+3]!==255)continue;
    const change=residual(i);
    editable++;
    if(change<=fadeStart)low++;
    if(change>=56)high++;
  }
  if(low<editable*.24||high<Math.max(14,editable*.05))return;
  const matte=new Uint8ClampedArray(width*height);
  for(let index=0;index<matte.length;index++){
    const i=index*4;
    if(!mask[i+3])continue;
    if(original[i+3]!==255||candidate[i+3]!==255){matte[index]=255;continue;}
    const weight=Math.max(0,Math.min(1,(residual(i)-fadeStart)/(fadeEnd-fadeStart)));
    matte[index]=255*weight*weight*(3-2*weight);
  }
  closeShortGaps(matte,mask,width,height,Math.max(4,Math.round(Math.min(width,height)*.024)));
  for(let index=0;index<matte.length;index++){
    const i=index*4;
    if(!coverage[i+3])continue;
    coverage[i+3]*=matte[index]/255;
    // Match the source exposure in more neutral midtones and highlights.
    // Dark foreground materials retain their rendered tones.
    if(!coverage[i+3]||original[i+3]!==255||candidate[i+3]!==255)continue;
    const min=Math.min(candidate[i],candidate[i+1],candidate[i+2]);
    const max=Math.max(candidate[i],candidate[i+1],candidate[i+2]);
    const light=Math.max(0,Math.min(1,(min-82)/54));
    const neutral=Math.max(0,Math.min(1,(52-(max-min))/28));
    for(let c=0;c<3;c++)candidate[i+c]-=bias[c]*light*neutral;
  }
}
