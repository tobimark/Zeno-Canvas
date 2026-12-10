const text = (value,max) => typeof value==='string' && value.length<=max;
const kinds = ['image','text','nodes','diagram','layout'];

export function upsertJob(project, record) {
  const index=project.jobs.findIndex(job=>job.id===record.id);
  if(index<0)project.jobs.push(structuredClone(record));
  else project.jobs[index]=structuredClone(record);
}

export function pendingResult(result, request) {
  if(!kinds.includes(result.type)) throw Error('未知任务结果类型');
  if(result.type==='image') return {
    type:'image',
    image:{id:'pending-'+request.id,kind:'image',title:'待放置的图像',x:0,y:0,w:1,h:1,annotations:[],
      src:result.src,pixelWidth:result.width,pixelHeight:result.height},
    sourceId:request.outpaintSourceId??result.sourceId??request.sourceId
  };
  const {type,title,text,nodes,labels,ids}=result;
  return structuredClone({type,title,text,nodes,labels,ids});
}

export function materializeResult(output) {
  if(output.type!=='image')return structuredClone(output);
  const {image}=output;
  return {type:'image',src:image.src,width:image.pixelWidth,height:image.pixelHeight,sourceId:output.sourceId};
}

export function requiredObjectSlots(output) {
  switch(output.type){
    case 'layout':return 0;
    case 'nodes':return 1+output.nodes.length;
    case 'diagram':return 2*output.labels.length;
    default:return 1;
  }
}

export function validPendingResult(output) {
  if(!output||!kinds.includes(output.type))return false;
  switch(output.type){
    case 'image':return output.image?.kind==='image';
    case 'text':return text(output.title,200)&&text(output.text,10000);
    case 'nodes':return text(output.title,120)&&Array.isArray(output.nodes)&&output.nodes.length>=1&&output.nodes.length<=12&&
      output.nodes.every(node=>node&&['text','rect','ellipse'].includes(node.kind)&&text(node.text,800));
    case 'diagram':return Array.isArray(output.labels)&&output.labels.length>=1&&output.labels.length<=12&&output.labels.every(label=>text(label,120));
    case 'layout':return Array.isArray(output.ids)&&output.ids.length<=2000&&output.ids.every(id=>text(id,120));
  }
}
