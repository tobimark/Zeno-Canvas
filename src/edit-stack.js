import {clone} from './model.js';

export function canvasVersion(project, id) {
  return project.objects.find(object => object.id === id && object.kind === 'image') ||
    (id && Object.hasOwn(project.versions || {},id) ? project.versions[id] : undefined);
}

export function rememberVersion(project, object,{updateDraft=false}={}) {
  if (object?.kind !== 'image') return;
  project.versions ??= {};
  const saved=Object.hasOwn(project.versions,object.id)?project.versions[object.id]:undefined;
  if (!saved) {
    Object.defineProperty(project.versions,object.id,{value:clone(object),writable:true,configurable:true,enumerable:true});
  } else if (updateDraft) {
    saved.title=object.title;
    saved.annotations=clone(object.annotations||[]);
    saved.inheritedEdit=!!object.inheritedEdit;
    Object.assign(saved,{x:object.x,y:object.y,w:object.w,h:object.h});
  }
}

function rootOf(project, object) {
  const visited = new Set();
  while (object) {
    if (visited.has(object.id)) return null;
    visited.add(object.id);
    // Equal-sized expansions on opposite sides have different pixel origins.
    if (!object.restoredFrom && (object.outpaintInputId || object.outpaintAreaId)) {
      return object.outpaintInputId || object.id;
    }
    const parent = object.restoredFrom || object.sourceId;
    if (!parent) return object.id;
    object = canvasVersion(project,parent);
  }
  return null;
}

export function availableVersions(project) {
  return [...new Map([...Object.values(project.versions || {}),...project.objects.filter(o => o.kind === 'image')]
    .map(object => [object.id,object])).values()].filter(object=>!object.outpaintInput);
}

export function orderedVersions(project) {
  const numbers=new Map(project.jobs.filter(job=>job.status==='success'&&job.resultId)
    .map((job,index)=>[job.resultId,{number:index+1,record:job}]));
  return availableVersions(project).map(object=>({object,...numbers.get(object.id)}))
    .sort((a,b)=>(b.number||0)-(a.number||0));
}

export function mergeOptions(project, base) {
  const root = rootOf(project,base);
  if (!root) return [];
  return availableVersions(project).filter(donor => donor.id !== base.id &&
    donor.pixelWidth === base.pixelWidth && donor.pixelHeight === base.pixelHeight && rootOf(project,donor) === root);
}

export function findEdit(project, object) {
  const visited = new Set();
  while (object && !visited.has(object.id)) {
    visited.add(object.id);
    const job=project.jobs.find(job => job.resultId === object.id && job.status === 'success');
    if (job) return job;
    object = canvasVersion(project,object.restoredFrom);
  }
  return undefined;
}
