import {canvasVersion} from './edit-stack.js';
import {MAX_ANNOTATIONS, uid} from './model.js';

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

export function beginRevision(project, request, session) {
  const source=canvasVersion(project,request.sourceId);
  if(request.sourceId&&!source) throw Error('历史源图已不可用');
  const annotations=structuredClone(request.annotations||[]).map((region,index)=>({
    ...region,id:region.id||`history-region-${index}`,inherited:false
  }));
  return {
    projectId:project.id,
    source:source?{...structuredClone(source),annotations,inheritedEdit:false}:null,
    request:structuredClone(request),session:structuredClone(session),useHistoricalContext:false
  };
}

export function branchFromRevision(draft, position) {
  if(!draft.source) return null;
  const {source}=draft;
  const branch={
    ...structuredClone(source),...position,id:uid('img'),parent:undefined,
    restoredFrom:source.id,title:(source.title||'图像')+' · 修订分支'
  };
  if(draft.useHistoricalContext) branch.revisionContext=draft.request.creativeContext??'';
  else delete branch.revisionContext;
  return branch;
}
