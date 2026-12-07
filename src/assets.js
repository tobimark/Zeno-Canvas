const assets = new Map();
const urls = new Map();
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export const assetKeyPattern = /^image\/(?:png|jpeg|webp|gif):[a-f0-9]{64}$/;
export const isAssetURL = src => urls.has(src);
export const assetForURL = src => assets.get(urls.get(src));
export const assetByKey = key => assets.get(key);

export function projectImages(project) {
  return [...project.objects, ...Object.values(project.versions || {}),
    ...(Array.isArray(project.jobs) ? project.jobs.map(job=>job?.output?.image).filter(Boolean) : [])
  ].filter(object => object?.kind === 'image');
}

const decoded = new Map();

// Inspect the browser's real decoder once per unique source per tab.
export async function validateImageDimensions({src,pixelWidth,pixelHeight,title,id}) {
  if (!decoded.has(src)) {
    const reading=new Promise((resolve,reject)=>{
      const image=new Image();
      image.onload=()=>resolve([image.naturalWidth,image.naturalHeight]);
      image.onerror=()=>reject(Error('无法解码'));
      image.src=src;
    }).then(([width,height])=>{
      if(width<1||height<1||width*height>40e6)throw Error('实际尺寸超出限制');
      return [width,height];
    });
    decoded.set(src,reading);
    reading.catch(()=>decoded.delete(src));
  }
  try{
    const [width,height]=await decoded.get(src);
    if(width!==pixelWidth||height!==pixelHeight) throw Error(`实际尺寸 ${width}×${height} 与项目记录不符`);
  }catch(error){throw Error(`图片「${title||id||'未命名'}」${error.message}`);}
}

export class ProjectImagesError extends Error {
  constructor(project, failures, canRescue) {
    super(failures[0].message);
    this.failures=failures.map(failure=>failure.message);
    if(canRescue){
      const damaged=new Set(failures.map(failure=>failure.image));
      const jobs=project.jobs.map(job=>damaged.has(job.output?.image)
        ?{...job,status:'error',output:undefined,error:'备份中的待放置素材损坏，保留任务记录。'}:job);
      this.rescue={...project,name:project.name+' · 可读素材副本',
        objects:project.objects.filter(object=>!damaged.has(object)),
        versions:Object.fromEntries(Object.entries(project.versions).filter(([,image])=>!damaged.has(image))),jobs};
    }
  }
}

export async function validateProjectImages(project,{canRescue=false}={}) {
  const failures=[];
  for(const image of projectImages(project)){
    try {await validateImageDimensions(image);}
    catch(error){failures.push({image,message:error.message});}
  }
  if(failures.length)throw new ProjectImagesError(project,failures,canRescue);
  return project;
}

export function knownCanvasImage(image) {
  decoded.set(image.src,Promise.resolve([image.pixelWidth,image.pixelHeight]));
}

export async function hashAsset(blob) {
  if (!IMAGE_TYPES.has(blob.type) || !blob.size) throw Error('无效图片素材');
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await blob.arrayBuffer()));
  return blob.type + ':' + [...digest].map(byte => byte.toString(16).padStart(2, '0')).join('');
}

export function registerAsset(key, blob) {
  const type = key.slice(0, key.indexOf(':'));
  if (!assetKeyPattern.test(key) || !(blob instanceof Blob) || !blob.size || blob.type !== type) {
    throw Error('项目图片素材缺失或损坏');
  }
  if (assets.has(key)) return assets.get(key);
  const src = URL.createObjectURL(blob);
  const entry = {key, blob, src};
  assets.set(key, entry);
  urls.set(src, key);
  return entry;
}

export async function addAsset(blob) {
  return registerAsset(await hashAsset(blob), blob);
}

export async function readInlineAsset(src) {
  const separator = src.indexOf(',');
  const type = src.slice(5, separator).split(';')[0];
  const bytes = Uint8Array.fromBase64
    ? Uint8Array.fromBase64(src.slice(separator + 1))
    : Uint8Array.from(atob(src.slice(separator + 1)), char => char.charCodeAt(0));
  return addAsset(new Blob([bytes], {type}));
}

export function asDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

export async function localizeProject(project) {
  const sources = new Map();
  for (const image of projectImages(project)) {
    if (!image.src.startsWith('data:')) continue;
    if (!sources.has(image.src)) sources.set(image.src, await readInlineAsset(image.src));
    image.src = sources.get(image.src).src;
  }
  return project;
}

// Object URLs are scoped to this page. Drop those outside the active history after project switches.
export function retainAssetURLs(project) {
  const keep = new Set(projectImages(project).map(image => image.src));
  for (const [url, key] of urls) {
    if (keep.has(url)) continue;
    URL.revokeObjectURL(url);
    decoded.delete(url);
    urls.delete(url);
    assets.delete(key);
  }
}
