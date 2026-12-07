import {validateProject} from './model.js';
const openDB=()=>new Promise((resolve,reject)=>{
 const req=indexedDB.open('intelligence-canvas',1);
 req.onupgradeneeded=()=>req.result.createObjectStore('projects');req.onsuccess=()=>resolve(req.result);req.onerror=()=>reject(req.error);
});
export async function loadProject(){const db=await openDB();try{return await new Promise((resolve,reject)=>{const tx=db.transaction('projects','readonly'),req=tx.objectStore('projects').get('current');req.onsuccess=()=>{try{resolve(req.result?validateProject(req.result):null);}catch(e){reject(e);}};req.onerror=()=>reject(req.error);});}finally{db.close();}}
export async function saveProject(project){const db=await openDB();try{await new Promise((resolve,reject)=>{const tx=db.transaction('projects','readwrite');tx.objectStore('projects').put(project,'current');tx.oncomplete=resolve;tx.onerror=()=>reject(tx.error);tx.onabort=()=>reject(tx.error||Error('保存失败'));});}finally{db.close();}}
