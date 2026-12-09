import {assetByKey, hashAsset, projectImages, registerAsset, localizeProject, validateProjectImages} from './assets.js';
import {exceedsProjectLimits, uid, validateProject} from './model.js';
import {mediaDocument} from './media-store.js';
import {entry,download,upload,workspaceRequest} from './workspace-client.js';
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

function detachDraft() {
  try {sessionStorage.removeItem('zeno:draft');} catch {/* The copy remains in IndexedDB. */}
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
    const store = db?.transaction('assets','readonly').objectStore('assets');
    const blobs = await Promise.all([...needed].map(async key=>[key,store?await valueOf(store.get(key)):await download(key.split(':')[1],key.split(':')[0])]));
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


async function uploadAssets(assets,force=false){
 for(const [key,asset] of assets)await upload(asset.blob,key.split(':')[1],force);
}

async function migrateLegacy(){
 const db=await openDB();
 let media;
 try{
  const request=indexedDB.open('zeno-media',1);
  request.onupgradeneeded=()=>request.result.createObjectStore('sequences');
  media=await valueOf(request);
  const keys=await valueOf(db.transaction('projects').objectStore('projects').getAllKeys());
  const mediaKeys=await valueOf(media.transaction('sequences').objectStore('sequences').getAllKeys());
  const active=await valueOf(db.transaction('meta').objectStore('meta').get('active'));
  const ids=new Set([...keys.filter(k=>typeof k==='string'&&k.includes(':')).map(k=>k.slice(k.indexOf(':')+1)),...mediaKeys]);
  const read=k=>valueOf(db.transaction('projects').objectStore('projects').get(k));
  async function send(id,rows,sequence,isActive){
   const records=[];
   for(const row of rows.filter(Boolean)){
    const loaded=await unpack(db,row);
    const {project,assets}=prepareProject({...loaded,id},true);
    await uploadAssets(assets);
    records.push({kind:'project',revision:row.revision??1,document:project});
   }
   if(sequence)records.push({kind:'media',revision:sequence.revision||1,document:await mediaDocument(sequence)});
   const saved=await workspaceRequest('migrate',{id,records,active:isActive});
   if(isActive && !sessionGet(openProjectKey))sessionSet(openProjectKey,saved.id);
  }
  if(keys.includes('current')){
   const old=await read('current');
   const id=old.project?.id||old.id||'legacy-current';
   const hasHead=keys.includes(projectKey(id));
   const sequence=!hasHead && await valueOf(media.transaction('sequences').objectStore('sequences').get(id));
   await send(id,[old],sequence,!active);
   if(!hasHead)ids.delete(id);
  }
  for(const id of ids){
   const sequence=await valueOf(media.transaction('sequences').objectStore('sequences').get(id));
   await send(id,[await read(checkpointKey(id)),await read(projectKey(id))],sequence,active===id);
  }
 }finally{db.close();media?.close();}
}
let migration;
function ready(){return migration??=migrateLegacy().catch(e=>{migration=null;throw e;});}

async function draftDB(){
 const req=indexedDB.open('zeno-recovery',1);
 req.onupgradeneeded=()=>req.result.createObjectStore('drafts');
 return valueOf(req);
}
async function draft(action,value){
 const db=await draftDB();
 try{
  let key=sessionGet('zeno:draft');
  if(!key&&action!=='put')return;
  if(!key){key=uid('draft');sessionSet('zeno:draft',key);}
  const tx=db.transaction('drafts',action==='get'?'readonly':'readwrite');
  const store=tx.objectStore('drafts');
  if(action==='get')return await valueOf(store.get(key));
  const done=completed(tx);
  if(action==='put')store.put(value,key);else store.delete(key);
  await done;
 }finally{db.close();}
}
export async function listDrafts(){
 const db=await draftDB();
 try{
  const store=db.transaction('drafts').objectStore('drafts');
  const rows=[];
  await new Promise((resolve,reject)=>{
   const request=store.openCursor();
   request.onerror=()=>reject(request.error);
   request.onsuccess=()=>{const cursor=request.result;if(!cursor){resolve();return;}
    rows.push({key:cursor.key,name:cursor.value.project.name});cursor.continue();};
  });
  return rows;
 }finally{db.close();}
}
export async function recoverDraft(key){
 const db=await draftDB();
 let saved;
 try{const id=key||sessionGet('zeno:draft');if(id)saved=await valueOf(db.transaction('drafts').objectStore('drafts').get(id));}
 finally{db.close();}
 if(!saved)return null;
 for(const [key,{blob}] of saved.assets)registerAsset(key,blob);
 const project=saved.project;
 for(const image of projectImages(project)){
  if(image.assetKey){image.src=assetByKey(image.assetKey).src;delete image.assetKey;}
 }
 return {project:await validateProjectImages(project),revision:saved.revision,recovery:'上次写入中断。可从项目管理另存此草稿或打开最新保存稿。'};
}
export async function loadProjectEntry(id,{previous=false,strict=false}={}){
 await ready();
 const implicit=id==null;
 id??=sessionGet(openProjectKey)||(await workspaceRequest('projects')).active;
 if(!id)return null;
 async function read(previous){
  const row=await entry('project',id,previous);
  if(!row)return null;
  const project=await unpack(null,row.document);
  return {project,revision:row.revision,recovery:previous?'正在浏览上一次保存的检查点。另存副本可以继续编辑。':
   exceedsProjectLimits(project)?'该旧项目超出当前编辑上限，已打开只读副本。':null};
 }
 try{
  let result=await read(previous);
  if(!result&&implicit){
   id=(await workspaceRequest('projects')).active;
   if(id)result=await read(previous);
  }
  if(result && !previous && implicit)sessionSet(openProjectKey,id);
  return result;
 }
 catch(error){
  if(!strict&&!previous){const saved=await read(true);if(saved)return saved;}
  error.projectId=id;throw error;
 }
}
export async function loadProject(id){return (await loadProjectEntry(id))?.project??null;}
export async function listProjects(){await ready();return (await workspaceRequest('projects')).projects;}
export async function activateProject(id){
 await workspaceRequest('active',{id});
 sessionSet(openProjectKey,id);
 // Opening a different document ends automatic recovery. The draft stays in the project menu.
 detachDraft();
}
export async function saveProject(snapshot,{autosave=false,expectedRevision=0,activate=false,restoreAssets=false,media}={}){
 await ready();
 if(restoreAssets)await validateProjectImages(snapshot);
 const {project,assets}=prepareProject(snapshot);
 try{
  await uploadAssets(assets,restoreAssets);
  const result=await workspaceRequest('save',{kind:'project',id:project.id,document:project,expectedRevision,activate,media:media && await mediaDocument(media)});
  if(activate||result.conflict)sessionSet(openProjectKey,result.id);
  if(autosave)await draft('delete').catch(()=>{});
  return result;
 }catch(error){
  if(autosave)await draft('put',{project,assets,revision:expectedRevision}).catch(()=>{});
  throw error;
 }
}
