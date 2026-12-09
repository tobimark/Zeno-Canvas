import {assetForURL, assetByKey, assetKeyPattern, projectImages, localizeProject, asDataURL,
  hashAsset, registerAsset, validateProjectImages} from './assets.js';
import {validateProject} from './model.js';
import {readLargeLegacyProject} from './legacy-project.js';

const magic = 'ZENO-PROJECT/1\n';
const encoder = new TextEncoder();
const decoder = new TextDecoder('utf-8', {fatal:true});
const headerSize = magic.length + 4;
const maxManifest = 16 * 1024 ** 2;
const maxLegacy = 100 * 1024 ** 2;
const maxPackage = 1024 ** 3;
const inlineBudget = 32 * 1024 ** 2;

const privateProviderFields = ['providerCatalog','channels','grants','grantId','canvasAccess','credentialRef','writeOnlyKey','apiKey',
  'providerSession','sessionToken','providerRuns','runId','caseId','approved','secrets','password'];

function stripProviderAuthority(project) {
  for (const record of [project,project.settings,project.settings?.workspace,
    ...(project.jobs || []).flatMap(job => [job,job.request])]) {
    if (!record || typeof record !== 'object') continue;
    for (const key of privateProviderFields) delete record[key];
    if (record.target && typeof record.target === 'object') {
      record.target = Object.fromEntries(['channelLabel','host','upstreamModel','profileId','revision']
        .filter(key => typeof record.target[key] === 'string').map(key => [key,record.target[key].slice(0,128)]));
    }
  }
  return project;
}

export function packProject(project) {
  const packed = stripProviderAuthority(structuredClone(project));
  const assets = new Map();
  for (const image of new Set(projectImages(packed))) {
    const asset = assetForURL(image.src);
    if (!asset) {
      if (!image.src.startsWith('assets/')) throw Error('图片素材未就绪，请重新导入');
      delete image.assetKey;
      continue;
    }
    image.assetKey = asset.key;
    delete image.src;
    assets.set(asset.key, asset);
  }
  return {project:packed, assets};
}

function manifestBytes({project,assets}) {
  const manifest = encoder.encode(JSON.stringify({
    project,
    assets:[...assets.values()].map(({key,blob})=>({key, size:blob.size}))
  }));
  const size = [...assets.values()].reduce((total, entry)=>total+entry.blob.size, headerSize+manifest.length);
  if (manifest.length>maxManifest || size>maxPackage) throw Error('项目容量超过可备份上限（1 GiB）');
  return manifest;
}

export function prepareProject(project, recovery = false) {
  validateProject(project,{runtime:true,recovery,copy:false});
  const packed = packProject(project);
  const manifest = manifestBytes(packed);
  return {...packed,manifest};
}

export async function exportProjectFile(project) {
  const packed = prepareProject(project, true);
  let inlineSize = packed.manifest.length;
  for (const image of projectImages(packed.project)) {
    if (image.assetKey) inlineSize += 128 + 4 * Math.ceil(packed.assets.get(image.assetKey).blob.size / 3);
  }
  if (inlineSize <= inlineBudget) {
    const images = new Map();
    for (const [key,asset] of packed.assets) images.set(key,await asDataURL(asset.blob));
    for (const image of projectImages(packed.project)) {
      if (!image.assetKey)continue;
      image.src = images.get(image.assetKey);
      delete image.assetKey;
    }
    return {blob:new Blob([JSON.stringify(packed.project)],{type:'application/json'}),suffix:'.canvas.json'};
  }

  const size = new ArrayBuffer(4);
  new DataView(size).setUint32(0,packed.manifest.length);
  return {blob:new Blob([encoder.encode(magic),size,packed.manifest,
    ...Array.from(packed.assets.values(),asset=>asset.blob)]),suffix:'.zeno'};
}

export async function importProjectFile(file) {
  if (file.size>maxPackage) throw Error('项目文件超过 1 GiB');
  const signature = await file.slice(0,magic.length).text();
  if (signature!==magic) {
    if (file.size>maxLegacy) return validateProjectImages(stripProviderAuthority(await readLargeLegacyProject(file)),{canRescue:true});
    return validateProjectImages(await localizeProject(stripProviderAuthority(validateProject(JSON.parse(await file.text()),{recovery:true}))),{canRescue:true});
  }
  const header = await file.slice(magic.length,headerSize).arrayBuffer();
  if (header.byteLength!==4) throw Error('项目文件头不完整');
  const length = new DataView(header).getUint32(0);
  if (!length || length>maxManifest || headerSize+length>file.size) throw Error('项目清单不完整');
  const manifest = JSON.parse(decoder.decode(await file.slice(headerSize,headerSize+length).arrayBuffer()));
  if (!Array.isArray(manifest.assets)) throw Error('无效素材清单');
  const entries = new Map();
  let offset = headerSize + length;
  for (const item of manifest.assets) {
    if (!assetKeyPattern.test(item?.key) || entries.has(item.key) || !Number.isSafeInteger(item.size) ||
        item.size<1 || offset+item.size>file.size) throw Error('素材清单损坏');
    const blob = file.slice(offset,offset+item.size,item.key.split(':')[0]);
    offset += item.size;
    if (await hashAsset(blob)!==item.key) throw Error('图片素材校验失败');
    entries.set(item.key,blob);
  }
  if (offset!==file.size) throw Error('项目文件长度校验失败');
  if (!Array.isArray(manifest.project?.objects)) throw Error('缺少画布文档');
  for (const image of projectImages(manifest.project)) {
    if (image.assetKey) {
      const blob = entries.get(image.assetKey);
      if (!blob) throw Error('项目图片素材缺失');
      image.src = (assetByKey(image.assetKey) || registerAsset(image.assetKey,blob)).src;
      delete image.assetKey;
    } else if (typeof image.src!=='string' || !image.src.startsWith('assets/')) {
      throw Error('无效项目图片来源');
    }
  }
  return validateProjectImages(stripProviderAuthority(validateProject(manifest.project,{runtime:true,recovery:true})),{canRescue:true});
}
