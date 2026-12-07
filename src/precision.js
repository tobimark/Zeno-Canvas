import {loadImage, rasterizeAnnotations} from './visual.js';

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

// An edge pixel touched by a protection region is fully protected.
export function selectionMask(annotations, width, height) {
  const regions = editableAreas(annotations);
  if (!regions.length) throw Error('请添加矩形、椭圆、涂抹或自由圈选作为编辑区');
  const mask = rasterizeAnnotations(regions, width, height);
  const protect = areaAnnotations(annotations).filter(a => a.role === 'protect');
  if (protect.length) {
    const ctx = mask.getContext('2d');
    const editable = ctx.getImageData(0, 0, width, height);
    const locked = rasterizeAnnotations(protect, width, height).getContext('2d').getImageData(0, 0, width, height);
    for (let i = 3; i < editable.data.length; i += 4) {
      if (locked.data[i]) editable.data[i] = 0;
    }
    ctx.putImageData(editable, 0, 0);
  }
  return mask;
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
  const output = new Uint8ClampedArray(before);
  for (let i = 0; i < output.length; i += 4) {
    const coverage = mask[i + 3] / 255;
    if (!coverage) continue;
    // Interpolate premultiplied color, then return to straight RGBA.
    const a = before[i + 3] * (1 - coverage);
    const b = candidate[i + 3] * coverage;
    output[i + 3] = a + b;
    for (let channel = 0; channel < 3; channel++) {
      output[i + channel] = a + b ? (before[i + channel] * a + candidate[i + channel] * b) / (a + b) : 0;
    }
  }
  return output;
}

async function pair(source, resultSrc, mapping) {
  const [before, after] = await Promise.all([loadImage(source.src), loadImage(resultSrc)]);
  const width = before.naturalWidth;
  const height = before.naturalHeight;
  const base = pixelCanvas(width, height).getContext('2d', {willReadFrequently: true});
  const candidate = pixelCanvas(width, height).getContext('2d', {willReadFrequently: true});
  base.drawImage(before, 0, 0);
  if (mapping) {
    if (after.naturalWidth !== mapping.canvasWidth || after.naturalHeight !== mapping.canvasHeight) {
      throw Error('返回尺寸偏离编辑坐标，无法可靠合成');
    }
    candidate.drawImage(after, mapping.x, mapping.y, mapping.width, mapping.height, 0, 0, width, height);
  } else {
    if (after.naturalWidth !== width || after.naturalHeight !== height) throw Error('两张图片的像素尺寸不同');
    candidate.drawImage(after, 0, 0);
  }
  return {base, candidate, width, height};
}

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

export async function composeSelection(source, resultSrc, annotations, mapping) {
  const {base, candidate, width, height} = await pair(source, resultSrc, mapping);
  const original = base.getImageData(0, 0, width, height);
  const proposed = candidate.getImageData(0, 0, width, height);
  const mask = selectionMask(annotations, width, height).getContext('2d').getImageData(0, 0, width, height).data;
  proposed.data.set(compositePixels(original.data, proposed.data, mask));
  const maskMetrics = inspectPixels(original.data, proposed.data, mask);
  if (!maskMetrics.editablePixels) throw Error('编辑区已被完全保护');
  base.putImageData(proposed, 0, 0);
  const src = base.canvas.toDataURL('image/png');
  // Verify the exact decoded result that will be persisted and used by later edits.
  const finalImage = await loadImage(src);
  candidate.clearRect(0, 0, width, height);
  candidate.drawImage(finalImage, 0, 0);
  const precision = inspectPixels(original.data, candidate.getImageData(0, 0, width, height).data, mask);
  if (precision.protectedChanges) throw Error('像素保护验证失败，已保留原图');
  return {src, width, height, precision};
}
