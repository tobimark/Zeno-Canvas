// Link geometry stays in world coordinates, including while either image is being dragged.
export function planLineageRoute(source, result, images){
 const ax=source.x+source.w/2, ay=source.y+source.h/2;
 const bx=result.x+result.w/2, by=result.y+result.h/2;
 const gapX=Math.abs(bx-ax)-(source.w+result.w)/2;
 const gapY=Math.abs(by-ay)-(source.h+result.h)/2;
 // Work along the axis with the largest free gap. The same routing rule handles rows and columns.
 const row=gapX>=gapY;
 const [along,across,length,depth]=row?['x','y','w','h']:['y','x','h','w'];
 const point=(u,v)=>row?`${u} ${v}`:`${v} ${u}`;
 const [fromAlong,toAlong,fromAcross,toAcross]=row?[ax,bx,ay,by]:[ay,by,ax,bx];
 const sign=toAlong>=fromAlong?1:-1;
 const start=fromAlong+sign*source[length]/2, end=toAlong-sign*result[length]/2;
 const left=Math.min(start,end), right=Math.max(start,end);
 const low=Math.min(fromAcross,toAcross), high=Math.max(fromAcross,toAcross);
 let top=Math.min(source[across],result[across]);
 let bottom=Math.max(source[across]+source[depth],result[across]+result[depth]);
 const gap=Math.max(gapX,gapY);
 let blocked=false;
 if(gap>0){
  for(const image of images){
   if(image===source||image===result||image[along]>=right||image[along]+image[length]<=left)continue;
   top=Math.min(top,image[across]);
   bottom=Math.max(bottom,image[across]+image[depth]);
   if(image[across]<=high&&image[across]+image[depth]>=low)blocked=true;
  }
 }
 const mid=(start+end)/2;
 const direct={
  path:`M ${point(start,fromAcross)} C ${point(mid,fromAcross)} ${point(mid,toAcross)} ${point(end,toAcross)}`,
  x:row?end:toAcross,y:row?toAcross:end,angle:row?(sign>0?0:180):sign*90
 };
 // Measure the gap on screen so a short connection still has a visible shaft beside its arrow.
 return zoom=>{
  if(!blocked&&gap*zoom>=34)return direct;
  // Use the shorter outside lane. Leave room for frame titles and image captions.
  const above=fromAcross+toAcross-2*top<=2*bottom-fromAcross-toAcross;
  const clearance=Math.max(48,26/zoom);
  const side=above?-1:1, lane=above?top-clearance:bottom+clearance;
  const from=above?source[across]:source[across]+source[depth];
  const to=above?result[across]:result[across]+result[depth];
  const radius=Math.min(Math.max(18,4/zoom),Math.abs(toAlong-fromAlong)/2);
  const corner=lane-side*radius;
  const path=`M ${point(fromAlong,from)} L ${point(fromAlong,corner)} Q ${point(fromAlong,lane)} ${point(fromAlong+sign*radius,lane)} L ${point(toAlong-sign*radius,lane)} Q ${point(toAlong,lane)} ${point(toAlong,corner)} L ${point(toAlong,to)}`;
  return {path,x:row?toAlong:to,y:row?to:toAlong,angle:row?-side*90:above?0:180};
 };
}
