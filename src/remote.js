import {imageSize} from './registry.js';
import {composeSelection, pixelCanvas, selectionMask} from './precision.js';
import {loadImage, selectionBounds} from './visual.js';

async function api(path, options) {
  const response = await fetch('/api/' + path, options);
  if (!response.ok) {
    const error = await response.json().catch(() => ({}));
    throw Error(error.error || '本地模型网关暂不可用');
  }
  return response;
}
const post = (path, data, signal) => api(path, {method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(data),signal});

export async function refreshModels(models) {
  const available = await (await api('models')).json();
  for (const model of models) Object.assign(model, available.find(item => item.id === model.id));
}

function pngBlob(canvas) {
  return new Promise((resolve, reject) => canvas.toBlob(blob => blob ? resolve(blob) : reject(Error('无法编码 PNG')), 'image/png'));
}

async function upload(canvas, signal) {
  const bytes = await pngBlob(canvas);
  const response = await api('assets',{method:'POST',headers:{'content-type':'image/png'},body:bytes,signal});
  return (await response.json()).id;
}

export function fitTransport(width, height, canvasWidth, canvasHeight) {
  const scale = Math.min(canvasWidth / width, canvasHeight / height);
  const fitWidth = Math.max(1, Math.round(width * scale));
  const fitHeight = Math.max(1, Math.round(height * scale));
  return {x:Math.floor((canvasWidth - fitWidth) / 2),y:Math.floor((canvasHeight - fitHeight) / 2),
    width:fitWidth,height:fitHeight,canvasWidth,canvasHeight};
}

function transportAsset(image, fit) {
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

export async function executeRemote(request, {objects, signal, onEvent, onSubmitted}, model) {
  const input = objects.find(o => o.id === request.sourceId && o.kind === 'image');
  const body = {...request, approved:true, imageAssets:[]};
  let fit;
  onEvent?.('准备上传已确认的素材');
  if (request.operation === 'image.edit') {
    const image = await loadImage(input.src);
    const mask = selectionMask(request.annotations,image.naturalWidth,image.naturalHeight);
    const alpha = mask.getContext('2d').getImageData(0,0,mask.width,mask.height).data;
    if (!alpha.some((value, index) => index % 4 === 3 && value)) throw Error('编辑区已被完全保护');
    body.transportSize = imageSize(model.id,request.output.ratio,image.naturalWidth,image.naturalHeight);
    fit = fitTransport(image.naturalWidth,image.naturalHeight,...body.transportSize);
    body.imageAssets.push(await upload(transportAsset(image,fit),signal));
    if (model.mask === 'native') body.maskAsset = await upload(providerMask(mask,fit),signal);
    body.bindings = bindingsFor(request.annotations.map(annotation => ({
      ...annotation,
      referenceIds:annotation.referenceIds?.map(id => request.referenceIds.indexOf(id) + 2).filter(number => number > 1),
    })), fit, request.prompt);
  }
  for (const id of request.referenceIds) {
    const object = objects.find(item => item.id === id);
    if (object?.kind !== 'image') throw Error('引用素材已失效');
    const image = await loadImage(object.src);
    const scale = Math.min(1,1536 / Math.max(image.naturalWidth,image.naturalHeight));
    const canvas = pixelCanvas(Math.max(1,Math.round(image.naturalWidth * scale)),Math.max(1,Math.round(image.naturalHeight * scale)));
    canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
    body.imageAssets.push(await upload(canvas,signal));
  }
  signal.throwIfAborted();
  // Persist the mapping before a paid request can be sent so refresh can resume without a second call.
  await onSubmitted?.({fit});
  signal.throwIfAborted();
  let job = await (await post('jobs',body)).json();
  onEvent?.('等待供应商返回');
  if (signal.aborted) {
    await post('jobs/' + request.id + '/cancel',{}).catch(() => {});
    signal.throwIfAborted();
  }
  return recoverRemote(request,{objects,fit,signal,onEvent,job});
}

export async function recoverRemote(request,{objects,fit,signal,onEvent,job}) {
  const cancel = () => void post('jobs/' + request.id + '/cancel',{}).catch(() => {});
  signal.addEventListener('abort',cancel,{once:true});
  try {
    let current = job;
    while (!current || current.status === 'running') {
      signal.throwIfAborted();
      current = await (await api('jobs/' + request.id,{signal})).json();
      if (current.status === 'running') await wait(650);
    }
    if (current.status !== 'success') {
      const error = Error(current.error || '模型任务失败');
      if (current.status === 'cancelled') error.name = 'AbortError';
      error.billing = current.billing;
      throw error;
    }
    if (current.result.type === 'nodes') return {...current.result,billing:current.billing,providerRequestId:current.providerRequestId};
    onEvent?.('检查输出与像素保护');
    const blob = await (await api('jobs/' + request.id + '/result',{signal})).blob();
    const url = URL.createObjectURL(blob);
    try {
      let imageResult;
      const source = objects.find(o => o.id === request.sourceId);
      if (request.operation === 'image.edit') {
        if (!source || !fit) throw Error('缺少原始编辑坐标，无法回写结果');
        imageResult = await composeSelection(source,url,request.annotations,fit);
      } else {
        const image = await loadImage(url);
        const canvas = pixelCanvas(image.naturalWidth,image.naturalHeight);
        canvas.getContext('2d').drawImage(image,0,0);
        imageResult = {src:canvas.toDataURL('image/png'),width:canvas.width,height:canvas.height};
      }
      return {type:'image',...imageResult,sourceId:request.sourceId,billing:current.billing,providerRequestId:current.providerRequestId};
    } catch (error) {
      error.billing = current.billing;
      throw error;
    } finally {URL.revokeObjectURL(url);}
  } finally {signal.removeEventListener('abort',cancel);}
}
