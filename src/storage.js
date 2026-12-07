import {validateProject} from './model.js';

let legacySourceId;
const assetCache = new Map();
const assetCacheLimit = 64 * 1024 * 1024;
let cachedAssetBytes = 0;

// Keep the original database name so existing projects migrate in place.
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

function projectImages(project) {
  return [...project.objects, ...Object.values(project.versions || {})].filter(object => object.kind === 'image');
}

function asDataURL(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(reader.result);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

async function encodeAsset(src) {
  const cached = assetCache.get(src);
  if (cached) {
    assetCache.delete(src);
    assetCache.set(src, cached);
    return cached;
  }
  const blob = await (await fetch(src)).blob();
  const hash = await crypto.subtle.digest('SHA-256', await blob.arrayBuffer());
  const key = blob.type + ':' + [...new Uint8Array(hash)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  const size = blob.size + src.length * 2;
  const encoded = {key, blob, size};
  if (assetCache.has(src)) return assetCache.get(src);
  if (size <= assetCacheLimit) {
    while (cachedAssetBytes + size > assetCacheLimit) {
      const oldestSource = assetCache.keys().next().value;
      cachedAssetBytes -= assetCache.get(oldestSource).size;
      assetCache.delete(oldestSource);
    }
    assetCache.set(src, encoded);
    cachedAssetBytes += size;
  }
  return encoded;
}

export async function loadProject(id) {
  const db = await openDB();
  try {
    const tx = db.transaction(['projects', 'meta'], 'readonly');
    const active = id ?? await valueOf(tx.objectStore('meta').get('active'));
    const record = await valueOf(tx.objectStore('projects').get(active ? 'project:' + active : 'current'));
    if (!record) return null;
    const project = record.project ?? record;
    if (record.project) {
      const assets = db.transaction('assets', 'readonly').objectStore('assets');
      const images = projectImages(project).filter(object => object.assetKey);
      const blobs = new Map([...new Set(images.map(object => object.assetKey))]
        .map(key => [key, valueOf(assets.get(key))]));
      const urls = new Map([...blobs].map(([key, blob]) => [key, blob.then(data => {
        if (!data) throw Error('项目图片资产缺失');
        return asDataURL(data);
      })]));
      await Promise.all(images.map(async object => {
        object.src = await urls.get(object.assetKey);
        delete object.assetKey;
      }));
    }
    const validated = validateProject(project);
    if (!active && !record.project) legacySourceId = validated.id;
    return validated;
  } finally {
    db.close();
  }
}

export async function listProjects() {
  const db = await openDB();
  try {
    const keys = await valueOf(db.transaction('meta', 'readonly').objectStore('meta').getAll());
    return keys.filter(item => item && typeof item === 'object')
      .sort((a, b) => b.updatedAt - a.updatedAt);
  } finally {
    db.close();
  }
}

export async function saveProject(snapshot) {
  const project = structuredClone(snapshot);
  const assets = new Map();
  const bySource = new Map();
  for (const object of projectImages(project)) {
    if (!object.src?.startsWith('data:')) continue;
    if (!bySource.has(object.src)) {
      const {key,blob} = await encodeAsset(object.src);
      bySource.set(object.src, key);
      assets.set(key, blob);
    }
    object.assetKey = bySource.get(object.src);
    delete object.src;
  }
  const db = await openDB();
  try {
    const tx = db.transaction(['projects', 'assets', 'meta'], 'readwrite');
    const saved = completed(tx);
    tx.objectStore('projects').put({project}, 'project:' + project.id);
    // Retire the v1 snapshot in the same transaction that installs its replacement.
    if (legacySourceId === project.id) tx.objectStore('projects').delete('current');
    const store = tx.objectStore('assets');
    for (const [key, blob] of assets) store.getKey(key).onsuccess = event => {
      if (event.target.result === undefined) store.put(blob, key);
    };
    const meta = tx.objectStore('meta');
    meta.put(project.id, 'active');
    meta.put({id: project.id, name: project.name, updatedAt: project.updatedAt}, 'project:' + project.id);
    await saved;
    if (legacySourceId === project.id) legacySourceId = undefined;
  } finally {
    db.close();
  }
}
