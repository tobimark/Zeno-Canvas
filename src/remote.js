import {imageSize} from './registry.js';
import {composeSelection, editGuideImage, pixelCanvas, pngBlob, selectionMask} from './precision.js';
import {addAsset} from './assets.js';
import {loadImage, selectionBounds} from './visual.js';
import {fitTransport,providerAnnotations} from './operation.js';
import {guidedImage} from './outpaint.js';
export {fitTransport};

class GatewayError extends Error {
  constructor(message,status) {
    super(message);
    this.status=status;
  }
}

export class AdmissionUnknown extends Error {
  constructor(message='提交或查询结果未知，请先查询原任务。') {
    super(message);
    this.name='AdmissionUnknown';
  }
}

async function api(path, options) {
  const response = await fetch('/api/' + path, options);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    const failure = new GatewayError(error.error || '本地模型网关暂不可用',response.status);
    failure.code = error.code;
    throw failure;
  }
  return response;
}
export async function savedModelImage(id) {
  if (!/^req_[a-z0-9-]{8,64}$/i.test(id)) throw Error('此任务没有可读取的模型原图');
  const response=await api('jobs/'+encodeURIComponent(id)+'/result');
  const blob=await response.blob();
  if (!['image/png','image/jpeg','image/webp'].includes(blob.type) || !blob.size) throw Error('模型原图已不可用');
  return blob;
}
let providerSession;
let refreshSequence = 0;
export let localDefaultModel = 'mock';
export let gatewayEvidence;
export const vaultUnlocked = () => !!providerSession;
export function setProviderSession(value) {
  providerSession = value;
  refreshSequence++;
  if (!value) localDefaultModel = 'mock';
}
const sessionHeader = () => providerSession ? {'x-zeno-session':providerSession} : {};
export async function adminApi(path, {method='GET', value, revision, signal} = {}) {
  try {
    const headers = {...sessionHeader(), ...(revision !== undefined && {'if-match':String(revision)})};
    if (value !== undefined) headers['content-type'] = 'application/json';
    const response = await api('admin/'+path, {method,headers,signal,body:value === undefined ? undefined : JSON.stringify(value)});
    return response.json();
  } catch (error) {
    if (['invalid_session','vault_locked'].includes(error.code)) setProviderSession();
    throw error;
  }
}
const post = (path, data, signal, managed = false) => api(path, {method:'POST',
  headers:{'content-type':'application/json', ...(managed && sessionHeader())},body:JSON.stringify(data),signal});

export async function refreshModels(models) {
  const sequence = ++refreshSequence;
  const session = providerSession;
  let response;
  try { response = await api('models',{headers:sessionHeader()}); }
  catch (error) {
    if (sequence !== refreshSequence) return;
    if (!['invalid_session','vault_locked'].includes(error.code)) throw error;
    setProviderSession();
    return refreshModels(models);
  }
  const available = (await response.json()).filter(descriptor =>
    /^[a-z0-9][a-z0-9-]{0,62}$/.test(descriptor.id) && Array.isArray(descriptor.operations));
  if (session !== providerSession) return;
  if (sequence === refreshSequence) {
    localDefaultModel = response.headers.get('x-zeno-default') || 'mock';
    gatewayEvidence = response.headers.get('x-zeno-evidence');
    models.splice(0,models.length,...available);
  }
  return available;
}

async function upload(canvas, signal, managed) {
  const bytes = await pngBlob(canvas);
  const response = await api('assets',{method:'POST',headers:{'content-type':'image/png',...(managed && sessionHeader())},body:bytes,signal});
  return (await response.json()).id;
}

export function transportAsset(image, fit) {
  const canvas = pixelCanvas(fit.canvasWidth, fit.canvasHeight);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#808080';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.drawImage(image,fit.x,fit.y,fit.width,fit.height);
  return canvas;
}

export function providerMask(mask, fit) {
  const canvas = pixelCanvas(fit.canvasWidth, fit.canvasHeight);
  const ctx = canvas.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0,0,canvas.width,canvas.height);
  ctx.globalCompositeOperation = 'destination-out';
  ctx.drawImage(mask,fit.x,fit.y,fit.width,fit.height);
  return canvas;
}

function bindingsFor(annotations, fit, prompt) {
  return annotations.filter(annotation => annotation.role !== 'protect').slice(0,20).map(annotation => {
    const isPoint = ['point','arrow'].includes(annotation.type);
    const point = annotation.type === 'arrow' ? annotation.points.at(-1) : [annotation.x,annotation.y];
    const b = isPoint ? {x:point[0],y:point[1],w:0,h:0} : selectionBounds(annotation);
    let intent = annotation.intent || prompt.slice(0,120);
    if (['point','arrow'].includes(annotation.type)) intent = '区域定位提示：' + intent;
    if (annotation.referenceIds?.length) intent = (intent + '，参考图 ' + annotation.referenceIds.join('、')).slice(0,160);
    return {kind:isPoint?'point':'bbox',region:[(fit.x + b.x * fit.width) / fit.canvasWidth, (fit.y + b.y * fit.height) / fit.canvasHeight,
      b.w * fit.width / fit.canvasWidth, b.h * fit.height / fit.canvasHeight].map(number => Math.min(1, +number.toFixed(5))),intent};
  });
}

function wait(ms) {
  return new Promise(resolve => setTimeout(resolve,ms));
}

export async function executeRemote(request, {objects, signal, onEvent, onSubmitted, assetOutput=false}, model) {
  const input = objects.find(o => o.id === request.sourceId && o.kind === 'image');
  const {target, canvasGuide, outpaintGuideReference, outpaintSourceId, outpaintSettings, selectionGuidance, ...canonical} = request;
  const body = {...canonical, imageAssets:[], ...(model.managed
    ? {routeRevision:model.routeRevision,grantId:model.grantId,canvasAccess:model.canvasAccess}
    : {approved:true})};
  let fit, guideSource, selectionGuide;
  const selectionGuideId=selectionGuidance?.guideId;
  if (outpaintGuideReference && (canvasGuide?.separate!==true || request.operation!=='image.edit' ||
      outpaintGuideReference!==request.referenceIds.at(-1))) throw Error('扩画位置草图记录无效');
  if(selectionGuideId&&(selectionGuidance.version!==1||request.operation!=='image.edit'||
      outpaintGuideReference||selectionGuideId!==request.referenceIds.at(-1)))throw Error('有效选区引导记录无效');
  onEvent?.('准备上传已确认的素材');
  if (request.operation === 'image.edit') {
    const image = await loadImage(input.src);
    if (request.planVersion===1 && (image.naturalWidth!==input.pixelWidth||image.naturalHeight!==input.pixelHeight)) {
      throw Error('编辑目标的像素尺寸已变更，请重新导入');
    }
    const mask = selectionMask(request.annotations,image.naturalWidth,image.naturalHeight);
    const alpha = mask.getContext('2d').getImageData(0,0,mask.width,mask.height).data;
    if (!alpha.some((value, index) => index % 4 === 3 && value)) throw Error('编辑区已被完全保护');
    body.transportSize = request.plan?.transportSize || imageSize(model,request.output.ratio,image.naturalWidth,image.naturalHeight);
    fit = request.plan?.fit || fitTransport(image.naturalWidth,image.naturalHeight,...body.transportSize);
    body.annotations=providerAnnotations(request.annotations,image.naturalWidth,image.naturalHeight);
    if (outpaintGuideReference) guideSource=image;
    const first=guideSource || guidedImage(image,request);
    body.imageAssets.push(await upload(transportAsset(first,fit),signal,model.managed));
    if (model.mask === 'native') body.maskAsset = await upload(providerMask(mask,fit),signal,model.managed);
    if(selectionGuideId)selectionGuide=editGuideImage(image,request.annotations,mask);
    body.bindings = request.plan?.bindings || bindingsFor(body.annotations.map(annotation => ({
      ...annotation,
      referenceIds:annotation.referenceIds?.map(id => request.referenceIds.indexOf(id) + 2).filter(number => number > 1),
    })), fit, request.prompt);
  }
  for (const id of request.referenceIds) {
    if(id===selectionGuideId){
      body.imageAssets.push(await upload(transportAsset(selectionGuide,fit),signal,model.managed));
      selectionGuide.width=0;
      continue;
    }
    if (id===outpaintGuideReference) {
      body.imageAssets.push(await upload(transportAsset(guidedImage(guideSource,request),fit),signal,model.managed));
      continue;
    }
    const object = objects.find(item => item.id === id);
    if (object?.kind !== 'image') throw Error('引用素材已失效');
    const image = await loadImage(object.src);
    const scale = Math.min(1,1536 / Math.max(image.naturalWidth,image.naturalHeight));
    const canvas = pixelCanvas(Math.max(1,Math.round(image.naturalWidth * scale)),Math.max(1,Math.round(image.naturalHeight * scale)));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    body.imageAssets.push(await upload(canvas,signal,model.managed));
  }
  signal.throwIfAborted();
  // Persist the mapping before a paid request can be sent so refresh can resume without a second call.
  await onSubmitted?.({fit});
  signal.throwIfAborted();
  let job;
  try {job = await (await post('jobs',body,undefined,model.managed)).json();}
  catch(error) {
    if (request.planVersion!==1 || (error.status>=400&&error.status<500)) throw error;
    throw new AdmissionUnknown();
  }
  onEvent?.('等待供应商返回');
  if (signal.aborted) {
    await post('jobs/' + request.id + '/cancel',{}).catch(() => {});
    signal.throwIfAborted();
  }
  return recoverRemote(request,{objects,fit,signal,onEvent,job,assetOutput});
}

export async function recoverRemote(request,{objects,fit,signal,onEvent,job,assetOutput=false}) {
  const cancel = () => void post('jobs/' + request.id + '/cancel',{}).catch(() => {});
  signal.addEventListener('abort',cancel,{once:true});
  try {
    let current = job;
    while (!current || current.status === 'running') {
      signal.throwIfAborted();
      try {current = await (await api('jobs/' + request.id,{signal})).json();}
      catch(error) {
        if (error.name==='AbortError') throw error;
        throw new AdmissionUnknown();
      }
      if (current.status === 'running') await wait(650);
    }
    if (current.status !== 'success') {
      const error = Error(current.error || '模型任务失败');
      if (current.status === 'cancelled') error.name = 'AbortError';
      error.billing = current.billing;
      throw error;
    }
    if (current.result.type === 'nodes') return {...current.result,billing:current.billing,
      providerRequestId:current.providerRequestId,evidence:current.evidence};
    onEvent?.('检查输出与像素保护');
    let blob;
    try {blob=await (await api('jobs/' + request.id + '/result',{signal})).blob();}
    catch(error) {
      if(error.name==='AbortError')throw error;
      throw new AdmissionUnknown('任务已完成，暂时无法取回结果。请重新查询原任务。');
    }
    if (current.result.type==='video') {
      if (blob.type!=='video/mp4' || !blob.size) throw Error('视频结果无效');
      return {type:'video',blob,billing:current.billing,providerRequestId:current.providerRequestId,evidence:current.evidence};
    }
    const url = URL.createObjectURL(blob);
    try {
      let imageResult;
      const source = objects.find(o => o.id === request.sourceId);
      if (request.operation === 'image.edit') {
        if (!source || !fit) throw Error('缺少原始编辑坐标，无法回写结果');
        imageResult = await composeSelection(source,url,request.annotations,fit,{assetOutput,request});
      } else {
        const image = await loadImage(url);
        const canvas = pixelCanvas(image.naturalWidth,image.naturalHeight);
        canvas.getContext('2d').drawImage(image,0,0);
        const src=assetOutput?(await addAsset(await pngBlob(canvas))).src:canvas.toDataURL('image/png');
        imageResult = {src,width:canvas.width,height:canvas.height};
        canvas.width=0;
      }
      return {type:'image',...imageResult,sourceId:request.sourceId,billing:current.billing,
        providerRequestId:current.providerRequestId,evidence:current.evidence};
    } catch (error) {
      error.billing = current.billing;
      error.providerRequestId = current.providerRequestId;
      error.evidence = current.evidence;
      throw error;
    } finally {URL.revokeObjectURL(url);}
  } finally {signal.removeEventListener('abort',cancel);}
}
