import {blobHash,download,entry,upload,workspaceRequest} from './workspace-client.js';
const MAX_BYTES = 192*1024*1024;
const MAX_MANIFEST = 256*1024;
const allowed = new Set(['image/png','image/jpeg','image/webp','image/gif','video/mp4','video/webm']);
const invalid = () => Error('媒体文件或备份无效，未修改当前序列');
export function checkSequence({frames,videos,fps}) {
  if (!Number.isInteger(fps) || fps<1 || fps>30 || !Array.isArray(frames) || !Array.isArray(videos)) throw invalid();
  if (frames.length>240 || videos.length>24) throw Error('每个项目最多保留 240 帧和 24 段视频');
  let bytes=0;
  for (const [items,category] of [[frames,'image/'],[videos,'video/']]) {
    for (const item of items) {
      if (!(item instanceof Blob) || !allowed.has(item.type) || !item.type.startsWith(category) || !item.size) throw invalid();
      bytes+=item.size;
    }
  }
  if (bytes>MAX_BYTES) throw Error('媒体总量不能超过 192 MiB');
}

export async function mediaDocument(state){
  checkSequence(state);
  async function files(items){
    const records=[];
    for(const file of items){
      const hash=await blobHash(file);
      await upload(file,hash);
      records.push({name:file.name||'media',type:file.type,hash});
    }
    return records;
  }
  return {fps:state.fps,frames:await files(state.frames),videos:await files(state.videos)};
}

export async function mediaStore(id){
  let revision=0;
  async function files(items){
    const result=[];
    for(const f of items)result.push(new File([await download(f.hash,f.type)],f.name,{type:f.type}));
    return result;
  }
  return {close(){},async load(){
    const row=await entry('media',id);
    revision=row?.revision||0;
    if(!row)return {fps:10,frames:[],videos:[]};
    return {revision,fps:row.document.fps,frames:await files(row.document.frames),videos:await files(row.document.videos)};
  },async save(state){
    const saved=await workspaceRequest('save',{kind:'media',id,expectedRevision:revision,document:await mediaDocument(state)});
    revision=saved.revision;
  }};
}

async function hash(blob) {
  return blobHash(blob);
}
export async function packSequence(state) {
  checkSequence(state);
  const items = [...state.frames,...state.videos];
  const files=[];
  for (const file of items) {
    files.push({name:file.name.slice(0,160),type:file.type,size:file.size,hash:await hash(file)});
  }
  const bytes=new TextEncoder().encode(JSON.stringify({version:1,fps:state.fps,count:state.frames.length,files}));
  const header = new DataView(new ArrayBuffer(8));
  header.setUint32(0,0x5a4d4544);
  header.setUint32(4,bytes.length);
  return new Blob([header,bytes,...items],{type:'application/octet-stream'});
}

export async function unpackSequence(blob) {
  if (blob.size<8 || blob.size>MAX_BYTES+MAX_MANIFEST+8) throw invalid();
  const header=new DataView(await blob.slice(0,8).arrayBuffer());
  let offset=8+header.getUint32(4);
  if (header.getUint32(0)!==0x5a4d4544 || offset>blob.size || offset>8+MAX_MANIFEST) throw invalid();
  let meta;
  try { meta=JSON.parse(await blob.slice(8,offset).text()); } catch {throw invalid();}
  if (meta?.version!==1 || !Array.isArray(meta.files) || meta.files.length>264 ||
      !Number.isInteger(meta.count) || meta.count<0 || meta.count>meta.files.length) throw invalid();
  const all=[];
  for (const file of meta.files) {
    if (!file || !allowed.has(file.type) || typeof file.name!=='string' || file.name.length>160 ||
        !Number.isSafeInteger(file.size) || file.size<1 || offset+file.size>blob.size) throw invalid();
    const item = new File([blob.slice(offset,offset+file.size)],file.name,{type:file.type});
    if (await hash(item)!==file.hash) throw Error('素材校验失败，未修改当前序列');
    all.push(item);
    offset+=file.size;
  }
  if (offset!==blob.size) throw invalid();
  const state={fps:meta.fps,frames:all.slice(0,meta.count),videos:all.slice(meta.count)};
  checkSequence(state);
  return state;
}
