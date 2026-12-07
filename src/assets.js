const assets = new Map();
const urls = new Map();
const IMAGE_TYPES = new Set(['image/png', 'image/jpeg', 'image/webp', 'image/gif']);

export const assetKeyPattern = /^image\/(?:png|jpeg|webp|gif):[a-f0-9]{64}$/;
export const isAssetURL = src => urls.has(src);
export const assetForURL = src => assets.get(urls.get(src));
export const assetByKey = key => assets.get(key);

export function projectImages(project) {
  return [...project.objects, ...Object.values(project.versions || {})].filter(object => object.kind === 'image');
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
    urls.delete(url);
    assets.delete(key);
  }
}
