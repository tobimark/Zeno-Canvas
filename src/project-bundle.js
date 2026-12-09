import {exportProjectFile,importProjectFile} from './project-file.js';
import {mediaStore,packSequence,unpackSequence} from './media-store.js';
import {inspectFiles} from './media-render.js';

// Keep ordinary v1 files byte-compatible. A bundle contains one v1 project and one ZMED file.
const magic='ZENO-BUNDLE/1\n';
const prefix=new TextEncoder().encode(magic);
const maxCanvas=1024**3;
export function bundle(canvas,media){
  const length=new DataView(new ArrayBuffer(4));
  length.setUint32(0,canvas.size);
  return new Blob([prefix,length,canvas,media],{type:'application/octet-stream'});
}
export async function exportBundle(project){
  const canvas=await exportProjectFile(project);
  const store=await mediaStore(project.id);
  try{
    const state=await store.load();
    if(!state.revision)return canvas;
    return {blob:bundle(canvas.blob,await packSequence(state)),suffix:'.zeno',hasMedia:true};
  }catch(cause){
    // Let the user decide whether to save the complete canvas without the unavailable timeline.
    throw Object.assign(new Error('无法读取或打包动画与视频。',{cause}),{canvasFile:canvas});
  }finally{store.close();}
}
export async function unpackBundle(file){
  if(await file.slice(0,prefix.length).text()!==magic)return {canvas:file};
  const start=prefix.length+4;
  if(file.size<=start)throw Error('项目包文件头不完整');
  const length=new DataView(await file.slice(prefix.length,start).arrayBuffer()).getUint32(0);
  if(!length||length>maxCanvas||start+length>=file.size)throw Error('项目包长度无效');
  const media=await unpackSequence(file.slice(start+length));
  return {canvas:file.slice(start,start+length),media};
}
export async function importBundle(file){
  const {canvas,media}=await unpackBundle(file);
  if(media)await inspectFiles([...media.frames,...media.videos]);
  return {document:await importProjectFile(canvas),media};
}
