/** Canonical project model. Coordinates are in world units; image annotations are normalized [0,1]. */
import {isAssetURL} from './assets.js';
import {validPendingResult} from './job-state.js';

export const VERSION = 1;
export const MAX_OBJECTS = 2000;
export const MAX_VERSIONS = 4000;
export const MAX_ANNOTATIONS = 500;
export const uid = (prefix='obj') => `${prefix}_${globalThis.crypto?.randomUUID?.() || Date.now().toString(36)+Math.random().toString(36).slice(2)}`;
export const clone = structuredClone;
export const clamp = (n,min,max) => Math.min(max,Math.max(min,n));
export const safeImage = (src, runtime = true) => typeof src==='string' && (
  (runtime && isAssetURL(src)) || /^assets\/[a-z\d._-]+\.(svg|png|jpe?g|webp)$/i.test(src) ||
  /^data:image\/(png|jpeg|webp|gif);base64,[A-Za-z0-9+/=\s]+$/i.test(src));
const unit=n=>Number.isFinite(n)&&n>=0&&n<=1;
export const validOutpaintPaths=paths=>Array.isArray(paths)&&paths.every(path=>Array.isArray(path)&&
  path.length>0&&path.length<=100000&&path.every(p=>p&&unit(p.x)&&unit(p.y)));
export const validOutpaintRegion=region=>region?.type==='rect'&&[region.x,region.y,region.w,region.h].every(unit)&&
  region.w>0&&region.h>0&&region.x+region.w<=1.000001&&region.y+region.h<=1.000001;
export const demoProject = () => ({
  version:VERSION,id:'studio-demo',name:'空间改造实验', updatedAt:Date.now(),
  objects:[
    {id:'frame_ref',kind:'frame',x:0,y:0,w:248,h:438,title:'灵感参考'},
    {id:'ref1',kind:'image',x:0,y:0,w:248,h:170.5,title:'自然材质',src:'assets/sunlit-pine.jpg',pixelWidth:960,pixelHeight:660,parent:'frame_ref',annotations:[],demo:true},
    {id:'brief',kind:'text',x:0,y:225,w:248,h:160,title:'光与质地',text:'取松枝的疏影、陶器的哑光。\n让午后的日光落在粗织布面上，保留空间里的暖调。',parent:'frame_ref'},
    {id:'frame_src',kind:'frame',x:294,y:0,w:544,h:460,title:'局部改造'},
    {id:'source',kind:'image',x:294,y:0,w:544,h:374,title:'原始设计 · V1',src:'assets/sunlit-room.jpg',pixelWidth:960,pixelHeight:660,parent:'frame_src',annotations:[{id:'anno_demo',type:'ellipse',x:0.19,y:0.54,w:0.74,h:0.30,color:'#cb604e'}],demo:true},
    {id:'src_note',kind:'note',x:294,y:417,w:544,h:43,title:'修改目标',text:'仅替换沙发布料，保留木色、光影和家具轮廓。',parent:'frame_src'},
    {id:'frame_out',kind:'frame',x:884,y:0,w:324,h:438,title:'方案对照'},
    {id:'sample_output',kind:'image',x:884,y:0,w:324,h:222.75,title:'示例方案 · V2',src:'assets/sunlit-ivory.jpg',pixelWidth:960,pixelHeight:660,parent:'frame_out',annotations:[],sourceId:'source',demo:true},
    {id:'result_note',kind:'text',x:884,y:277,w:324,h:126,title:'象牙白织物',text:'用浅米色接住窗外的光。对照原图，观察沙发与墙面之间的明暗关系。',parent:'frame_out'},
  ],jobs:[],relations:[],settings:{defaultModel:'mock',theme:'dark'},
});
export const emptyProject = () => ({version:VERSION,id:uid('project'),name:'未命名画布',updatedAt:Date.now(),objects:[],jobs:[],relations:[],settings:{defaultModel:'mock',theme:'dark'}});
export function exceedsProjectLimits(p){
  return p.objects.length>MAX_OBJECTS || Object.keys(p.versions||{}).length>MAX_VERSIONS ||
    [...p.objects,...Object.values(p.versions||{})].some(o=>o?.annotations?.length>MAX_ANNOTATIONS);
}
export function validateProject(p,{runtime=false,recovery=false,copy=true}={}){
  if(!p||p.version!==VERSION||typeof p.name!=='string'||!Array.isArray(p.objects)) throw Error('不支持的项目格式');
  const ids=new Set(), allowed=new Set(['frame','text','note','image','rect','ellipse','stroke','arrow']);
  const archive=p.versions || {};
  if (typeof archive !== 'object' || Array.isArray(archive) ||
    !Object.entries(archive).every(([id,o]) => o?.kind === 'image' && o.id === id)) throw Error('无效版本档案');
  if (!recovery && exceedsProjectLimits(p)) throw Error('达到项目上限（2,000 个对象、4,000 个版本或每图 500 条标注）');
  const pending=[];
  if(p.jobs!==undefined&&!Array.isArray(p.jobs))throw Error('项目任务记录无效');
  if(Array.isArray(p.jobs)){
   const jobIds=new Set();
   for(const job of p.jobs){
    if(typeof job?.id!=='string'||!job.id||!job.request||
       typeof job.request.operation!=='string'||typeof job.request.prompt!=='string')throw Error('项目任务记录无效');
    const {sourceId,outpaintSourceId,outpaintSettings}=job.request;
    if(outpaintSourceId!==undefined||outpaintSettings!==undefined){
     if(job.request.operation!=='image.edit'||typeof sourceId!=='string'||!sourceId||
        typeof outpaintSourceId!=='string'||!outpaintSourceId||outpaintSourceId.length>120||sourceId===outpaintSourceId||
        !['left','right','top','bottom'].includes(outpaintSettings?.side)||![.1,.25,.5,1].includes(outpaintSettings?.amount)||
        typeof outpaintSettings?.instruction!=='string'||outpaintSettings.instruction.length>1600)throw Error('无效扩画任务设置');
    }
    if(jobIds.has(job.id))throw Error('项目包含重复的任务记录');
    jobIds.add(job.id);
    if(job?.status==='ready'||job?.output!==undefined){
     if(job.status!=='ready'||!validPendingResult(job.output))throw Error('待放置的任务结果损坏');
     if(job.output.type==='image')pending.push(job.output.image);
    }
   }
  }
  if(p.relations!==undefined&&(!Array.isArray(p.relations)||!p.relations.every(relation=>
    typeof relation?.from==='string'&&typeof relation.to==='string')))throw Error('项目关系记录无效');
  const objectLists=[p.objects,Object.values(archive),pending];
  const imageSources=new Set();
  for(const objects of objectLists){
   ids.clear();
   for(const o of objects){
    if(!o||typeof o.id!=='string'||!o.id||o.id.length>120||ids.has(o.id)||!allowed.has(o.kind)||![o.x,o.y,o.w,o.h].every(Number.isFinite)||o.w<1||o.h<1||o.w>1e5||o.h>1e5)throw Error('无效画布对象');
    ids.add(o.id); if(o.kind==='image'&&((!imageSources.has(o.src) && !safeImage(o.src,runtime)) || !Number.isInteger(o.pixelWidth) ||
      !Number.isInteger(o.pixelHeight) || o.pixelWidth < 1 || o.pixelHeight < 1 ||
      o.pixelWidth * o.pixelHeight > 40e6)) throw Error('无效图片或不支持的图片来源');
    if(o.kind==='image')imageSources.add(o.src);
    if(o.outpaintSketchPaths!==undefined&&(o.kind!=='image'||!validOutpaintPaths(o.outpaintSketchPaths)))throw Error('无效扩画草图');
    if(o.outpaintGuideHistory!==undefined){
      const history=o.outpaintGuideHistory;
      const count=o.outpaintSketchPaths?.length||0;
      const validCount=n=>Number.isInteger(n)&&n>0&&n<=count;
      if(!history||!validOutpaintRegion(history.region)||typeof o.outpaintAreaId!=='string'||
        !o.outpaintAreaId||o.outpaintAreaId.length>120||history.region.id!==o.outpaintAreaId||
        typeof history.separate!=='boolean'||typeof history.legacyFill!=='boolean'||!validCount(history.count)||
        (history.clipCount!==undefined&&!validCount(history.clipCount)))throw Error('无效历史扩画草图');
    }
    if(o.kind==='image'&&o.annotations){
      if(!Array.isArray(o.annotations))throw Error('无效标注');
      const validTypes=new Set(['rect','ellipse','brush','lasso','point','arrow']);
      const regionIds=new Set();
      for(const a of o.annotations){
        if(!a||!validTypes.has(a.type))throw Error('无效标注类型');
        if(a.id!==undefined){
          if(typeof a.id!=='string'||!a.id||a.id.length>120||regionIds.has(a.id))throw Error('无效或重复的标注 ID');
          regionIds.add(a.id);
        }
        if(['rect','ellipse'].includes(a.type)&&![a.x,a.y,a.w,a.h].every(unit))throw Error('无效标注坐标');
        if(a.type==='point'&&![a.x,a.y].every(unit))throw Error('无效点选坐标');
        if(['brush','lasso','arrow'].includes(a.type)&&(!Array.isArray(a.points)||!a.points.length||a.points.length>100000||!a.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(unit))))throw Error('无效路径坐标');
        if(a.width!==undefined&&!unit(a.width))throw Error('无效画笔宽度');
        if(a.role!==undefined&&!['edit','protect'].includes(a.role)) throw Error('无效选区用途');
        if(a.intent!==undefined&&(typeof a.intent!=='string'||a.intent.length>160)) throw Error('无效区域指令');
        if(a.referenceIds!==undefined&&(!Array.isArray(a.referenceIds)||a.referenceIds.length>20||
          !a.referenceIds.every(id=>typeof id==='string'))) throw Error('无效区域参考');
      }
    }
    if(['arrow','stroke'].includes(o.kind)&&o.points!=null&&(!Array.isArray(o.points)||!o.points.every(p=>Array.isArray(p)&&p.length===2&&p.every(Number.isFinite))))throw Error('无效绘图路径');
  }
  }
  const parents=new Map(p.objects.map(o=>[o.id,o]));
  for(const object of p.objects){
    const lineage=new Set([object.id]);
    let parent=object.parent;
    while(parent){
      const node=parents.get(parent);
      if(lineage.has(parent)||node?.kind!=='frame') throw Error('无效分组关系');
      lineage.add(parent);
      parent=node.parent;
    }
  }
  if(!copy)return p;
  const document=clone(p);
  return {...document,versions:document.versions||{},jobs:document.jobs||[],relations:document.relations||[],settings:{defaultModel:'mock',theme:'dark',...document.settings}};
}
export function bounds(objects){
  if(!objects.length)return {x:0,y:0,w:1,h:1};
  const x=Math.min(...objects.map(o=>o.x)),y=Math.min(...objects.map(o=>o.y));
  return {x,y,w:Math.max(...objects.map(o=>o.x+o.w))-x,h:Math.max(...objects.map(o=>o.y+o.h))-y};
}
export function descendants(objects,ids){
  const set=new Set(ids); let n; do{n=set.size;for(const o of objects) if(o.parent&&set.has(o.parent))set.add(o.id);}while(n!==set.size);return [...set];
}
export function groupObjects(project,ids){
  const roots=project.objects.filter(o=>ids.includes(o.id));
  if(roots.length<2)return null;const b=bounds(roots);const frame={id:uid('frame'),kind:'frame',title:'新分组',x:b.x-18,y:b.y-26,w:b.w+36,h:b.h+44};
  for(const o of roots)if(!roots.some(r=>r.id===o.parent))o.parent=frame.id;
  project.objects.unshift(frame);return frame.id;
}
export function deleteObjects(project,ids){
  const set=new Set(ids);project.objects=project.objects.filter(o=>!set.has(o.id));for(const o of project.objects)if(set.has(o.parent))delete o.parent;
  project.relations=project.relations.filter(r=>!set.has(r.from)&&!set.has(r.to));
}
function shareSnapshot(previous,next){
  if(previous===next || next===null || typeof next!=='object')return next;
  if(!previous || typeof previous!=='object' || Array.isArray(previous)!==Array.isArray(next))return clone(next);
  const keys=Object.keys(next);
  let unchanged=Object.keys(previous).length===keys.length;
  const entries=keys.map(key=>{
    const value=shareSnapshot(Object.hasOwn(previous,key)?previous[key]:undefined,next[key]);
    unchanged=unchanged&&Object.hasOwn(previous,key)&&previous[key]===value;
    return [key,value];
  });
  if(unchanged)return previous;
  return Array.isArray(next)?entries.map(([,value])=>value):Object.fromEntries(entries);
}
export function makeHistory(initial,max=50){
  let past=[],future=[],current=clone(initial);return {
    get current(){return clone(current)},get canUndo(){return past.length>0},get canRedo(){return future.length>0},
    commit(next){const snapshot=shareSnapshot(current,next);if(snapshot===current)return false;past.push(current);if(past.length>max)past.shift();current=snapshot;future=[];return true;},
    undo(prepare=next=>next){if(!past.length)return null;const next=prepare(clone(past.at(-1)));if(!next)return null;future.push(current);current=past.pop();return next;},
    redo(prepare=next=>next){if(!future.length)return null;const next=prepare(clone(future.at(-1)));if(!next)return null;past.push(current);current=future.pop();return next;},
    reset(next){past=[];future=[];current=clone(next);}
  };
}
