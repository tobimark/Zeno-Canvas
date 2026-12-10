import {pixelCanvas, pngBlob} from './precision.js';

export function expansion(width, height, side, fraction) {
  const horizontal = side === 'left' || side === 'right';
  const pixels = Math.max(1, Math.round((horizontal ? width : height) * fraction));
  const imageX = side === 'left' ? pixels : 0;
  const imageY = side === 'top' ? pixels : 0;
  const strip = {
    x: side === 'right' ? width : 0,
    y: side === 'bottom' ? height : 0,
    w: horizontal ? pixels : width,
    h: horizontal ? height : pixels,
  };
  return {
    width: width + (horizontal ? pixels : 0),
    height: height + (horizontal ? 0 : pixels),
    imageX, imageY, strip,
  };
}

function paintStroke(ctx, points, w, h, lineWidth) {
  const first = points[0];
  ctx.lineWidth = lineWidth;
  ctx.lineJoin = ctx.lineCap = 'round';
  ctx.strokeStyle = ctx.fillStyle = '#202020';
  ctx.beginPath();
  if (points.length === 1) {
    ctx.arc(first.x * w, first.y * h, lineWidth / 2, 0, Math.PI * 2);
    ctx.fill();
    return;
  }
  ctx.moveTo(first.x * w, first.y * h);
  for (let i = 1; i < points.length; i++) ctx.lineTo(points[i].x * w, points[i].y * h);
  ctx.stroke();
}

const brushWidth = layout => Math.max(2, Math.min(layout.width, layout.height) * 0.008);

export const sketchIntent = '按新增区域草图的位置、比例和轮廓绘制物体，并消除草稿线。';

function shapeOutline(kind, a, b) {
  if (kind === 'rect') return [a, {x:b.x,y:a.y}, b, {x:a.x,y:b.y}, a];
  const rx = (b.x-a.x)/2, ry = (b.y-a.y)/2;
  const points = Array.from({length:128}, (_,i) => {
    const angle = i*Math.PI/64;
    return {x:a.x+rx+rx*Math.cos(angle), y:a.y+ry+ry*Math.sin(angle)};
  });
  return [...points, points[0]];
}

// Keep only the part of a segment inside the strip, including strokes that
// enter and exit without a sampled point landing inside.
function clipSegment(a, b) {
  let start = 0, end = 1;
  for (const axis of ['x', 'y']) {
    const delta = b[axis] - a[axis];
    if (!delta) {
      if (a[axis] < 0 || a[axis] > 1) return;
      continue;
    }
    const first = -a[axis] / delta, last = (1 - a[axis]) / delta;
    start = Math.max(start, Math.min(first, last));
    end = Math.min(end, Math.max(first, last));
    if (start > end) return;
  }
  return [start, end].map(t => ({
    x: +(a.x + t * (b.x - a.x)).toFixed(6), y: +(a.y + t * (b.y - a.y)).toFixed(6),
  }));
}

export function canvasOutpaintGuide(image, objects) {
  if (!image) return;
  const index = objects.findIndex(object => object.id === image.id);
  if (index < 0) return;
  const region = image.annotations?.find(a => a.type === 'rect' && a.role === 'edit' &&
    (image.outpaintAreaId ? a.id === image.outpaintAreaId :
      image.title?.endsWith(' · 扩画底图') && !a.inherited &&
      ((a.h === 1 && a.y === 0 && a.w < 1 && (a.x === 0 || Math.abs(a.x+a.w-1)<1e-6)) ||
       (a.w === 1 && a.x === 0 && a.h < 1 && (a.y === 0 || Math.abs(a.y+a.h-1)<1e-6)))));
  if (!region || !region.w || !region.h) return;
  const x = image.x + region.x*image.w, y = image.y + region.y*image.h;
  const w = region.w*image.w, h = region.h*image.h;
  const paths = [];
  let count = 0;
  for (const mark of objects.slice(index + 1)) {
    if (mark.x > x+w || mark.y > y+h || mark.x+mark.w < x || mark.y+mark.h < y) continue;
    const position = (u,v) => ({x:(mark.x+u*mark.w-x)/w, y:(mark.y+v*mark.h-y)/h});
    let points;
    if (mark.kind === 'stroke' && mark.points?.length) points = mark.points.map(([u,v]) => position(u,v));
    else if (mark.kind === 'ellipse' || mark.kind === 'rect') points = shapeOutline(mark.kind, position(0,0), position(1,1));
    else continue;
    const before = paths.length;
    let path;
    for (let i=0; i<points.length; i++) {
      const segment = clipSegment(points[Math.max(0,i-1)], points[i]);
      if (!segment) { path = null; continue; }
      const [a,b] = segment;
      const previous = path?.at(-1);
      if (!previous || previous.x !== a.x || previous.y !== a.y) { path = [a]; paths.push(path); }
      if (a.x !== b.x || a.y !== b.y) path.push(b);
    }
    if (paths.length > before) count++;
  }
  if (count) return {regionId:region.id, paths, count, ...(!image.outpaintAreaId && {legacyFill:true})};
}

export function guidedImage(image, request) {
  const guide = request.canvasGuide;
  if (!guide) return image;
  const area = request.annotations?.find(a => a.id === guide.regionId);
  const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
  if (area?.type !== 'rect' || ![area.x,area.y,area.w,area.h].every(unit) ||
      area.x+area.w > 1.000001 || area.y+area.h > 1.000001 ||
      !Array.isArray(guide.paths) || !guide.paths.every(path => Array.isArray(path) &&
        path.length && path.every(p => p && unit(p.x) && unit(p.y)))) throw Error('扩画草图记录无效');
  const width = image.naturalWidth, height = image.naturalHeight;
  const canvas = pixelCanvas(width,height);
  const ctx = canvas.getContext('2d');
  ctx.drawImage(image,0,0);
  const w = Math.round(area.w*width), h = Math.round(area.h*height);
  const x = Math.round(area.x*width), y = Math.round(area.y*height);
  if (guide.legacyFill && w && h) {
    // Early drafts used opaque #d7d7d7. Only replace that exact empty strip.
    const data = ctx.getImageData(x,y,w,h).data;
    if (data.every((value,i) => value === (i%4 === 3 ? 255 : 215))) {
      ctx.imageSmoothingEnabled=false;
      if (h === height && w < width) ctx.drawImage(image,x ? x-1 : w,0,1,h,x,y,w,h);
      else if (w === width && h < height) ctx.drawImage(image,0,y ? y-1 : h,w,1,x,y,w,h);
    }
  }
  ctx.translate(x,y);
  ctx.beginPath();
  ctx.rect(0,0,w,h);
  ctx.clip();
  for (const path of guide.paths) paintStroke(ctx,path,w,h,brushWidth({width,height}));
  return canvas;
}

export function outpaintSketch(canvas, undo, tools) {
  const strokes = [];
  let layout, active, anchor, last, tool='stroke';
  tools.onclick = event => {
    const button = event.target.closest('[data-sketch-tool]');
    if (!button || active != null) return;
    tool = button.dataset.sketchTool;
    for (const item of tools.querySelectorAll('button')) item.setAttribute('aria-pressed',String(item===button));
  };
  const redraw = () => {
    const ctx = canvas.getContext('2d');
    ctx.clearRect(0, 0, canvas.width, canvas.height);
    ctx.save();
    const {w, h} = layout.strip;
    ctx.scale(canvas.width / w, canvas.height / h);
    for (const stroke of strokes) paintStroke(ctx, stroke, w, h, brushWidth(layout));
    ctx.restore();
    undo.disabled = !strokes.length;
  };
  const point = event => {
    const box = canvas.getBoundingClientRect();
    const x = (event.clientX - box.left) / box.width, y = (event.clientY - box.top) / box.height;
    if (tool === 'stroke') return {x,y};
    // Keep the entire shape outline inside the strip when the captured pointer leaves it.
    const radius = brushWidth(layout)/2;
    const insetX = Math.min(.5,radius/layout.strip.w), insetY = Math.min(.5,radius/layout.strip.h);
    return {x:Math.max(insetX,Math.min(1-insetX,x)), y:Math.max(insetY,Math.min(1-insetY,y))};
  };
  canvas.onpointerdown = event => {
    if (event.button !== 0 || active != null || canvas.closest('fieldset:disabled')) return;
    active = event.pointerId;
    canvas.setPointerCapture(active);
    anchor = last = point(event);
    strokes.push([anchor]);
    redraw();
  };
  const move = event => {
    if (event.pointerId !== active) return;
    const p = point(event);
    if (p.x === last.x && p.y === last.y) return;
    last = p;
    if (tool === 'stroke') strokes.at(-1).push(p);
    else strokes[strokes.length-1] = shapeOutline(tool,anchor,p);
    redraw();
  };
  canvas.onpointermove = move;
  canvas.onpointerup = event => {
    if (event.pointerId === active) { move(event); active = null; }
  };
  canvas.onlostpointercapture = () => {
    if (active != null) { strokes.pop(); active = null; redraw(); }
  };
  undo.onclick = () => { if (active == null) { strokes.pop(); redraw(); } };
  return {strokes, update(next) {
    layout = next;
    const {x, y, w, h} = layout.strip;
    Object.assign(canvas.style, {
      left: 100*x/layout.width+'%', top: 100*y/layout.height+'%',
      width: 100*w/layout.width+'%', height: 100*h/layout.height+'%',
    });
    const scale = Math.min(1, 1200 / Math.max(w, h));
    canvas.width = Math.max(1, Math.round(w * scale));
    canvas.height = Math.max(1, Math.round(h * scale));
    redraw();
  }};
}

export async function expandedImage(image, layout, strokes = []) {
  const {width, height, imageX, imageY, strip} = layout;
  const canvas = pixelCanvas(width, height);
  try {
    // Match the pixel inspector's software canvas for consistent JPEG color rounding.
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    // Continue the touching scanline into the editable area as a color guide.
    const horizontal = width !== image.naturalWidth;
    const edgeX = strip.x > 0 ? image.naturalWidth - 1 : 0;
    const edgeY = strip.y > 0 ? image.naturalHeight - 1 : 0;
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(image, edgeX, edgeY,
      horizontal ? 1 : image.naturalWidth, horizontal ? image.naturalHeight : 1,
      strip.x, strip.y, strip.w, strip.h);
    ctx.drawImage(image, imageX, imageY);
    ctx.translate(strip.x, strip.y);
    ctx.beginPath();
    ctx.rect(0, 0, strip.w, strip.h);
    ctx.clip();
    for (const stroke of strokes) paintStroke(ctx, stroke, strip.w, strip.h, brushWidth(layout));
    return await pngBlob(canvas);
  } finally {
    canvas.width = 0;
  }
}
