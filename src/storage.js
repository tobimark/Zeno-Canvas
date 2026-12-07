import {assetByKey, hashAsset, projectImages, registerAsset, localizeProject, validateProjectImages} from './assets.js';
import {exceedsProjectLimits, uid, validateProject} from './model.js';
import {prepareProject} from './project-file.js';

const projectKey = id => 'project:' + id;
const checkpointKey = id => 'checkpoint:' + id;
const openProjectKey = 'zeno:active-project';

function openDB() {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('intelligence-canvas', 2);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains('projects')) db.createObjectStore('projects');
      db.createObjectStore('assets');
      db.createObjectStore('meta');
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function valueOf(request) {
  return new Promise((resolve, reject) => {
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error);
  });
}

function completed(transaction) {
  return new Promise((resolve, reject) => {
    transaction.oncomplete = resolve;
    transaction.onabort = () => reject(transaction.error || Error('保存中断'));
  });
}

function sessionGet(key) {
  try {return sessionStorage.getItem(key);} catch {return null;}
}

function sessionSet(key,value) {
  try {sessionStorage.setItem(key,value);} catch {/* Document saves are independent of session preferences. */}
}

export function readWorkspace(id) {
  try {return JSON.parse(sessionGet('zeno:workspace:' + id));} catch {return null;}
}

export function saveWorkspace(id,workspace) {
  sessionSet('zeno:workspace:' + id,JSON.stringify(workspace));
}

async function unpack(db,record) {
  const project = record.project ?? record;
  if (!Array.isArray(project.objects)) throw Error('项目文档缺失');
  const needed = new Set(projectImages(project).map(image=>image.assetKey).filter(Boolean));
  if (needed.size) {
    const store = db.transaction('assets','readonly').objectStore('assets');
    const blobs = await Promise.all([...needed].map(async key=>[key,await valueOf(store.get(key))]));
    const urls = new Map();
    for (const [key,blob] of blobs) {
      if (!blob) throw Error('项目图片素材缺失');
      const cached=assetByKey(key);
      if (await hashAsset(blob)!==key) throw Error('本地素材校验失败');
      urls.set(key,(cached || registerAsset(key,blob)).src);
    }
    for (const image of projectImages(project)) {
      if (!image.assetKey)continue;
      image.src = urls.get(image.assetKey);
      delete image.assetKey;
    }
  }
  const normalized = validateProject(project,{runtime:true,recovery:true});
  await localizeProject(normalized);
  return validateProjectImages(normalized);
}

export async function loadProjectEntry(id,{previous=false,strict=false}={}) {
  const db = await openDB();
  try {
    const tx = db.transaction(['projects','meta'],'readonly');
    const active = id ?? sessionGet(openProjectKey) ?? await valueOf(tx.objectStore('meta').get('active'));
    const records = tx.objectStore('projects');
    const [head,checkpoint] = await Promise.all([
      valueOf(records.get(active ? projectKey(active) : 'current')),
      active ? valueOf(records.get(checkpointKey(active))) : Promise.resolve(null)
    ]);
    if (previous) return checkpoint?{
      project:await unpack(db,checkpoint),revision:checkpoint.revision??0,
      recovery:'正在浏览上一次保存的检查点。另存副本可以继续编辑。'
    }:null;
    if (!head && !checkpoint) return null;
    const revision = head?.revision ?? 0;
    try {
      if (!head) throw Error('缺少最新项目记录');
      const project = await unpack(db,head);
      return {project,revision,legacy:!active&&!head.project,
        recovery:exceedsProjectLimits(project)?'该旧项目超出当前编辑上限，已打开只读副本。可导出原项目或拆分后继续。':null};
    } catch (error) {
      if (!checkpoint||strict) {
        error.projectName=head?.project?.name||head?.name;
        error.projectId=active;
        throw error;
      }
      const project = await unpack(db,checkpoint);
      return {project,revision,recovery:'最新记录无法读取，已打开上一份有效检查点。另存副本后可以继续编辑。'};
    }
  } finally {db.close();}
}

export async function loadProject(id) {
  return (await loadProjectEntry(id))?.project ?? null;
}

export async function activateProject(id) {
  const db = await openDB();
  try {
    const tx = db.transaction('meta','readwrite');
    const done = completed(tx);
    tx.objectStore('meta').put(id,'active');
    await done;
    sessionSet(openProjectKey,id);
  } finally {db.close();}
}

export async function listProjects() {
  const db = await openDB();
  try {
    const keys = await valueOf(db.transaction('meta','readonly').objectStore('meta').getAll());
    return keys.filter(item => item && typeof item === 'object')
      .sort((a,b)=>b.updatedAt-a.updatedAt);
  } finally {db.close();}
}

export async function saveProject(snapshot,{expectedRevision=0, legacy=false, activate=false, restoreAssets=false}={}) {
  if(restoreAssets)await validateProjectImages(snapshot);
  const {project,assets} = prepareProject(snapshot);
  const db = await openDB();
  let tx,done;
  try {
    tx = db.transaction(['projects','assets','meta'],'readwrite');
    done = completed(tx);
    void done.catch(()=>{});
    const documents = tx.objectStore('projects');
    const meta = tx.objectStore('meta');
    const assetStore = tx.objectStore('assets');
    const head = await valueOf(documents.get(projectKey(project.id)));
    const conflict = (head?.revision ?? 0)!==expectedRevision;
    if (conflict) {
      project.conflictOf = project.id;
      project.id = uid('project');
      project.name += ' · 冲突副本';
    }
    const revision = conflict ? 1 : expectedRevision+1;
    if (head && !conflict) documents.put(head,checkpointKey(project.id));
    documents.put({project,revision},projectKey(project.id));
    if (legacy && !conflict) documents.delete('current');
    for (const [key,asset] of assets) {
     if(restoreAssets){assetStore.put(asset.blob,key);continue;}
     assetStore.getKey(key).onsuccess = event => {
      try {
        if (event.target.result === undefined) assetStore.put(asset.blob,key);
      } catch {
        tx.abort();
      }
     };
    }
    meta.put({id:project.id,name:project.name,updatedAt:project.updatedAt},projectKey(project.id));
    if (activate || conflict) meta.put(project.id,'active');
    await done;
    if (activate || conflict) sessionSet(openProjectKey,project.id);
    return {revision,id:project.id,name:project.name,conflict,conflictOf:project.conflictOf};
  } catch(error) {
    try {tx?.abort();} catch {/* A completed or aborted transaction cannot roll back again. */}
    await done?.catch(()=>{});
    throw error;
  } finally {db.close();}
}
