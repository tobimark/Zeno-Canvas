import {loadImage, rasterizeAnnotations} from './visual.js';
import {addAsset} from './assets.js';
import {harmonizeOutpaintSeam} from './outpaint-seam.js';
import {fitOutpaintSubject} from './outpaint-placement.js';
import {drawRegisteredOutpaint} from './outpaint-registration.js';
import {clippedEditBoundary, featherEditBoundary, preserveEditLighting} from './local-edit-seam.js';

export function pngBlob(canvas) {
  return new Promise((resolve,reject)=>canvas.toBlob(
    blob=>blob?resolve(blob):reject(Error('无法编码 PNG')),'image/png'));
}

export const areaAnnotations = annotations => annotations.filter(a => a.type !== 'point' && a.type !== 'arrow');
export const editableAreas = annotations => areaAnnotations(annotations).filter(a => a.role !== 'protect');

export function pixelCanvas(width, height) {
  if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width * height > 40e6) {
    throw Error('图片超过像素处理上限');
  }
  const canvas = document.createElement('canvas');
  canvas.width = width;
  canvas.height = height;
  return canvas;
}

export function selectionMask(annotations, width, height) {
  return renderSelection(annotations, width, height).canvas;
}

// Exact editable coverage, overlaid on a second copy so the model keeps a clean first input.
export function editGuideImage(image, annotations, mask=selectionMask(annotations,image.naturalWidth,image.naturalHeight)) {
  const canvas=pixelCanvas(mask.width,mask.height);
  const context=canvas.getContext('2d');
  context.drawImage(image,0,0);
  context.fillStyle='rgba(10,14,20,.48)';
  context.fillRect(0,0,canvas.width,canvas.height);
  const highlight=pixelCanvas(canvas.width,canvas.height);
  const green=highlight.getContext('2d');
  green.drawImage(image,0,0);
  green.fillStyle='rgba(74,255,36,.37)';
  green.fillRect(0,0,canvas.width,canvas.height);
  green.globalCompositeOperation='destination-in';
  green.drawImage(mask,0,0);
  context.drawImage(highlight,0,0);
  highlight.width=0;
  return canvas;
}

export function selectionPreview(annotations, width, height) {
  const {canvas, editablePixels, overlappingPixels} = renderSelection(annotations, width, height, true);
  return {src: canvas.toDataURL('image/png'), editablePixels, overlappingPixels};
}

function renderSelection(annotations, width, height, preview = false) {
  const regions = editableAreas(annotations);
  if (!regions.length) throw Error('请添加矩形、椭圆、涂抹或自由圈选作为编辑区');
  const canvas = rasterizeAnnotations(regions, width, height);
  const protections = areaAnnotations(annotations).filter(a => a.role === 'protect');
  if (!preview && !protections.length) return {canvas};
  const ctx = canvas.getContext('2d');
  const pixels = ctx.getImageData(0, 0, width, height);
  const locks = protections.length
    ? rasterizeAnnotations(protections, width, height).getContext('2d').getImageData(0, 0, width, height).data
    : null;
  const rgba = pixels.data;
  let editablePixels = 0;
  let overlappingPixels = 0;
  for (let i = 0; i < rgba.length; i += 4) {
    const coverage = rgba[i + 3];
    if (!coverage) continue;
    // Any coverage by a protection shape locks the entire pixel.
    const locked = !!locks?.[i + 3];
    if (preview) {
      rgba[i] = locked ? 157 : 183;
      rgba[i + 1] = locked ? 174 : 250;
      rgba[i + 2] = locked ? 254 : 82;
      rgba[i + 3] = locked ? 175 : Math.max(70, Math.round(coverage * .55));
      if (locked) overlappingPixels++;
      else editablePixels++;
    } else if (locked) {
      rgba[i + 3] = 0;
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return {canvas, editablePixels, overlappingPixels};
}

export function inspectPixels(before, after, mask, diff) {
  if (before.length !== after.length || (mask && mask.length !== before.length) || before.length % 4) {
    throw Error('像素数据尺寸不匹配');
  }
  let changed = 0;
  let protectedPixels = 0;
  let protectedChanges = 0;
  let editablePixels = 0;
  for (let i = 0; i < before.length; i += 4) {
    const isProtected = mask && mask[i + 3] === 0;
    if (isProtected) protectedPixels++;
    else if (mask) editablePixels++;
    const different = before[i] !== after[i] || before[i + 1] !== after[i + 1] ||
      before[i + 2] !== after[i + 2] || before[i + 3] !== after[i + 3];
    if (different) {
      changed++;
      if (isProtected) protectedChanges++;
    }
    if (diff && (different || isProtected)) {
      diff[i] = different ? 235 : 92;
      diff[i + 1] = different ? 152 : 111;
      diff[i + 2] = isProtected ? 197 : 57;
      diff[i + 3] = different ? 255 : 125;
    }
  }
  return {changed, protectedPixels, protectedChanges, editablePixels};
}

export function compositePixels(before, candidate, mask) {
  if (before.length !== candidate.length || before.length !== mask.length || before.length % 4) {
    throw Error('像素数据尺寸不匹配');
  }
  const output = new Uint8ClampedArray(candidate);
  compositeInto(before,output,mask);
  return output;
}

function compositeInto(before, output, mask) {
  for (let i = 0; i < output.length; i += 4) {
    const coverage = mask[i + 3] / 255;
    if (!coverage) {
      for (let channel = 0; channel < 4; channel++) output[i + channel]=before[i + channel];
      continue;
    }
    // Interpolate premultiplied color, then return to straight RGBA.
    const a = before[i + 3] * (1 - coverage);
    const b = output[i + 3] * coverage;
    output[i + 3] = a + b;
    for (let channel = 0; channel < 3; channel++) {
      output[i + channel] = a + b ? (before[i + channel] * a + output[i + channel] * b) / (a + b) : 0;
    }
  }
}

async function pair(source, resultSrc, mapping, request, annotations) {
  const [before, after] = await Promise.all([loadImage(source.src), loadImage(resultSrc)]);
  const width = before.naturalWidth;
  const height = before.naturalHeight;
  const base = pixelCanvas(width, height).getContext('2d', {willReadFrequently: true});
  const candidate = pixelCanvas(width, height).getContext('2d', {willReadFrequently: true});
  base.drawImage(before, 0, 0);
  const outpaint=outpaintRegion(source,request,annotations,width,height);
  if (mapping) {
    if (after.naturalWidth !== mapping.canvasWidth || after.naturalHeight !== mapping.canvasHeight) {
      throw Error('返回尺寸偏离编辑坐标，无法可靠合成');
    }
    if (!outpaint?.plain || !drawRegisteredOutpaint(candidate,base.canvas,after,outpaint.strip,mapping)) {
      candidate.drawImage(after, mapping.x, mapping.y, mapping.width, mapping.height, 0, 0, width, height);
    }
  } else {
    if (after.naturalWidth !== width || after.naturalHeight !== height) throw Error('两张图片的像素尺寸不同');
    candidate.drawImage(after, 0, 0);
  }
  return {base, candidate, width, height, outpaint};
}
export {pair as editImagePair};

export async function inspectImages(source, resultSrc, annotations) {
  const {base, candidate, width, height} = await pair(source, resultSrc);
  const mask = editableAreas(annotations).length
    ? selectionMask(annotations, width, height).getContext('2d').getImageData(0, 0, width, height).data
    : null;
  const diff = base.createImageData(width, height);
  const metrics = inspectPixels(base.getImageData(0, 0, width, height).data,
    candidate.getImageData(0, 0, width, height).data, mask, diff.data);
  const overlay = pixelCanvas(width, height);
  overlay.getContext('2d').putImageData(diff, 0, 0);
  return {...metrics, diffSrc: overlay.toDataURL('image/png')};
}

function outpaintRegion(source,request,annotations,width,height) {
  if ((request?.target?.profileId || request?.model)!=='seedream-4' || !source.outpaintAreaId ||
      !Array.isArray(source.outpaintSketchPaths) || source.outpaintGuideHistory || annotations.length!==1) return;
  const [area]=annotations;
  if (area.id!==source.outpaintAreaId || area.role!=='edit' || area.type!=='rect') return;
  const strip={x:Math.round(area.x*width),y:Math.round(area.y*height),
    w:Math.round(area.w*width),h:Math.round(area.h*height)};
  const {canvasGuide,outpaintGuideReference,referenceIds}=request;
  if (!canvasGuide && !referenceIds.length && !source.outpaintSketchPaths.length) {
    return {strip,plain:true};
  } else if (canvasGuide?.separate && outpaintGuideReference && referenceIds.length===1 &&
      referenceIds[0]===outpaintGuideReference && canvasGuide.regionId===area.id) {
    return {strip,paths:canvasGuide.paths};
  }
}

export async function composeSelection(source, resultSrc, annotations, mapping, {assetOutput=false,request}={}) {
  const {base, candidate, width, height, outpaint} = await pair(source, resultSrc, mapping, request, annotations);
  let temporary,maskCanvas;
  try{
    const original = base.getImageData(0, 0, width, height);
    maskCanvas=selectionMask(annotations,width,height);
    const mask = maskCanvas.getContext('2d').getImageData(0,0,width,height).data;
    maskCanvas.width=0;
    if(!mask.some((value,index)=>index%4===3&&value))throw Error('编辑区已被完全保护');
    let proposed = candidate.getImageData(0, 0, width, height);
    if (outpaint?.plain) harmonizeOutpaintSeam(original.data,proposed.data,width,height,outpaint.strip);
    else if (outpaint?.paths) fitOutpaintSubject(original.data,proposed.data,width,height,outpaint.strip,outpaint.paths);
    if(request?.selectionGuidance?.version===1&&clippedEditBoundary(original.data,proposed.data,mask,width,height)){
      const error=Error('模型结果在选区边缘会被截断。可查看模型原图，或修订选区后再生成。');
      error.code='edit_boundary_conflict';
      throw error;
    }
    let coverage=mask;
    if(request?.selectionGuidance?.version===1){
      coverage=featherEditBoundary(original.data,proposed.data,mask,width,height);
      preserveEditLighting(original.data,proposed.data,mask,coverage,width,height);
    }
    compositeInto(original.data,proposed.data,coverage);
    base.putImageData(proposed,0,0);
    proposed=null;
    const blob=assetOutput?await pngBlob(base.canvas):null;
    const src=blob?(temporary=URL.createObjectURL(blob)):base.canvas.toDataURL('image/png');
    // Verify the exact decoded result that will be persisted and used by later edits.
    const finalImage = await loadImage(src);
    candidate.clearRect(0,0,width,height);
    candidate.drawImage(finalImage,0,0);
    const precision=inspectPixels(original.data,candidate.getImageData(0,0,width,height).data,mask);
    if (precision.protectedChanges) throw Error('像素保护验证失败，已保留原图');
    return {src:blob?(await addAsset(blob)).src:src,width,height,precision};
  }finally{
    if(temporary)URL.revokeObjectURL(temporary);
    if(maskCanvas)maskCanvas.width=0;
    base.canvas.width=0;
    candidate.canvas.width=0;
  }
}
