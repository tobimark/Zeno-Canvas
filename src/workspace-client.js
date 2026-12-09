const base='/api/workspace/';
let epoch;
async function response(path,options={}){
 const reply=await fetch(base+path,{cache:'no-store',...options,headers:{...(epoch&&{'X-Zeno-Workspace':epoch}),...options.headers}});
 if(!reply.ok)throw Error((await reply.json().catch(()=>({}))).error||'工作空间存储失败');
 epoch??=reply.headers.get('x-zeno-workspace');
 return reply;
}
export async function workspaceRequest(path,data){
 return (await response(path,data===undefined?{}:{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify(data)})).json();
}
export async function blobHash(blob){
 const bytes=new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()));
 return [...bytes].map(b=>b.toString(16).padStart(2,'0')).join('');
}
const uploaded=new WeakMap();
export async function upload(blob,hash,force=false){
 if(!force&&uploaded.get(blob)===hash)return;
 await (await response('asset/'+hash,{method:'PUT',headers:{'Content-Type':'application/octet-stream'},body:blob})).json();
 uploaded.set(blob,hash);
}
export async function download(hash,type){
 const blob=new Blob([await (await response('asset/'+hash)).blob()],{type});
 if(await blobHash(blob)!==hash)throw Error('素材校验失败');
 return blob;
}
export const entry=(kind,id,previous=false)=>workspaceRequest('entry?'+new URLSearchParams({kind,id,previous:previous?'1':'0'}));
