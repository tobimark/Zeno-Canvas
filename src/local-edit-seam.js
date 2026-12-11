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
