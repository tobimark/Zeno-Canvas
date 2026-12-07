import {clone} from './model.js';

export function canvasVersion(project, id) {
  return project.objects.find(object => object.id === id && object.kind === 'image') ||
    (id && Object.hasOwn(project.versions || {},id) ? project.versions[id] : undefined);
}

export function rememberVersion(project, object) {
  if (object?.kind !== 'image') return;
  project.versions ??= {};
  if (!Object.hasOwn(project.versions,object.id)) {
    Object.defineProperty(project.versions,object.id,{value:clone(object),writable:true,configurable:true,enumerable:true});
  }
}

function rootOf(project, object) {
  const visited = new Set();
  while (object) {
    if (visited.has(object.id)) return null;
    visited.add(object.id);
    const parent = object.restoredFrom || object.sourceId;
    if (!parent) return object.id;
    object = canvasVersion(project,parent);
  }
  return null;
}

export function availableVersions(project) {
  return [...new Map([...Object.values(project.versions || {}),...project.objects.filter(o => o.kind === 'image')]
    .map(object => [object.id,object])).values()];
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
