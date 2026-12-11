import {canvasVersion} from './edit-stack.js';
import {MAX_ANNOTATIONS, uid} from './model.js';
import {outpaintGuideRegion} from './outpaint.js';

export function reviseAreas(areas, {operation, id, area}) {
  const regions = structuredClone(areas || []);
  switch(operation) {
    case 'append': regions.push(structuredClone(area)); break;
    case 'replace-inherited':
      return reviseAreas(regions.filter(region=>!region.inherited || region.role==='protect'),{operation:'append',area});
    case 'update': {
      const index=regions.findIndex(region=>region.id===id);
      if(index<0) throw Error('选区已经改变，请重新打开');
      regions[index]={...structuredClone(area),id};
      delete regions[index].inherited;
      break;
    }
    case 'remove': return regions.filter(region=>region.id!==id);
    case 'clear': return [];
    default: throw Error('未知选区操作');
  }
  if(regions.length>MAX_ANNOTATIONS) throw Error('单张图像最多保存 500 条标注');
  return regions;
}

export function inheritedAreas(annotations) {
  return structuredClone(annotations).map(region=>({...region,inherited:true}));
}

export function currentAreas(image) {
  const areas=image?.annotations||[];
  // Alpha.3 marked the whole result. Interpret once, leaving the saved project unchanged.
  const legacy=image?.inheritedEdit&&!areas.some(region=>region.inherited!==undefined);
  return areas.map((region,index)=>({
    ...region,id:region.id||`legacy-region-${index}`,...(legacy&&{inherited:true})
  }));
}

export function hasInheritedEdit(image) {
  return currentAreas(image).some(region=>region.inherited&&region.role!=='protect'&&
    !['arrow','point'].includes(region.type));
}

export function applyAreas(image, operation) {
  image.annotations=reviseAreas(currentAreas(image),operation);
  delete image.inheritedEdit;
}

function restoreOutpaintSketch(image, guide) {
  const region=outpaintGuideRegion(guide,image.annotations);
  image.outpaintAreaId=guide.regionId;
  const clipCount=guide.coordinateSpace===undefined?guide.paths.length:guide.clipCount;
  image.outpaintGuideHistory={
    region:{id:guide.regionId,type:'rect',x:region.x,y:region.y,w:region.w,h:region.h},
    count:Number.isInteger(guide.count)&&guide.count>0&&guide.count<=guide.paths.length?guide.count:guide.paths.length,
    separate:guide.separate===true,legacyFill:guide.legacyFill===true,
    ...(clipCount&&{clipCount})
  };
  // The recorded paths already include every contributing canvas object. Carry
  // that snapshot onto the branch, independent of where those objects are now.
  image.outpaintSketchPaths=structuredClone(guide.paths);
  if(guide.coordinateSpace===undefined){
    const {pixelWidth:w,pixelHeight:h}=image;
    for(const path of image.outpaintSketchPaths)for(const p of path){
      p.x=Math.min(1,(Math.round(region.x*w)+p.x*Math.round(region.w*w))/w);
      p.y=Math.min(1,(Math.round(region.y*h)+p.y*Math.round(region.h*h))/h);
    }
  }
}

export function beginRevision(project, request, session) {
  const source=canvasVersion(project,request.sourceId);
  if(request.sourceId&&!source) throw Error('历史源图已不可用');
  const annotations=structuredClone(request.annotations||[]).map((region,index)=>({
    ...region,id:region.id||`history-region-${index}`,inherited:false
  }));
  const image=source?{...structuredClone(source),annotations,inheritedEdit:false}:null;
  if(image && request.canvasGuide)restoreOutpaintSketch(image,request.canvasGuide);
  const restored=structuredClone(request);
  const virtual=restored.outpaintGuideReference || restored.selectionGuidance?.guideId;
  if(virtual){
    restored.context=(restored.context||[]).filter(object=>object.id!==virtual&&object.id!==virtual+'-note');
    restored.referenceIds=(restored.referenceIds||[]).filter(id=>id!==virtual);
    delete restored.outpaintGuideReference;
  }
  delete restored.selectionGuidance;
  return {
    projectId:project.id,
    source:image,
    request:restored,session:structuredClone(session),useHistoricalContext:false
  };
}

export function branchFromRevision(draft, position) {
  if(!draft.source) return null;
  const {source}=draft;
  const branch={
    ...structuredClone(source),...position,id:uid('img'),parent:undefined,
    restoredFrom:source.id,title:(source.title||'图像')+' · 修订分支'
  };
  delete branch.outpaintInput;
  if(draft.useHistoricalContext) branch.revisionContext=draft.request.creativeContext??'';
  else delete branch.revisionContext;
  return branch;
}
