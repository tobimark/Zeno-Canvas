import {pixelCanvas, pngBlob} from './precision.js';
import {uid} from './model.js';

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

// The added strip is already editable. Include the ink and the inside of closed
// outlines that reach onto the source, without unlocking the rest of the photo.
export function sketchEditAreas(paths, strip, width, height) {
  const areas = [];
  const ink = brushWidth({width,height});
  const diameter = Math.max(4, ink*2 + 2);
  const padX = diameter/(2*width), padY = diameter/(2*height);
  for (const path of paths) {
    if (!path.length) continue;
    const insideStrip = path.every(({x,y}) =>
      Math.max(0,x-padX) >= strip.x && Math.min(1,x+padX) <= strip.x+strip.w+1e-8 &&
      Math.max(0,y-padY) >= strip.y && Math.min(1,y+padY) <= strip.y+strip.h+1e-8);
    if (insideStrip) continue;
    const points = path.map(p => [p.x,p.y]);
    const first = path[0], last = path.at(-1);
    if (points.length === 1) points.push([...points[0]]);
    areas.push({id:uid('anno'),type:'brush',role:'edit',points,width:Math.min(1,diameter/width),outpaintSketchMask:true});
    if (points.length > 3 && Math.hypot((last.x-first.x)*width,(last.y-first.y)*height) <= ink) {
      areas.push({id:uid('anno'),type:'lasso',role:'edit',points,outpaintSketchMask:true});
    }
  }
  return areas;
}

export const sketchIntent = '按整幅草图的位置、比例和轮廓绘制物体，并消除草稿线。';

function shapeOutline(kind, a, b) {
  if (kind === 'rect') return [a, {x:b.x,y:a.y}, b, {x:a.x,y:b.y}, a];
  const rx = (b.x-a.x)/2, ry = (b.y-a.y)/2;
  const points = Array.from({length:128}, (_,i) => {
    const angle = i*Math.PI/64;
    return {x:a.x+rx+rx*Math.cos(angle), y:a.y+ry+ry*Math.sin(angle)};
  });
  return [...points, points[0]];
}

// Keep only the part of a segment inside the full frame, including strokes that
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

function appendClippedPath(paths, points) {
  if (!points.length) return;
  if (points.every(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)) {
    paths.push(points);
    return;
  }
  let path;
  for (let i=0; i<points.length; i++) {
    const segment = clipSegment(points[Math.max(0,i-1)], points[i]);
    if (!segment) { path = null; continue; }
    const [a,b] = segment;
    const previous = path?.at(-1);
    if (!previous || previous.x !== a.x || previous.y !== a.y) { path = [a]; paths.push(path); }
    if (a.x !== b.x || a.y !== b.y) path.push(b);
  }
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
  const {x,y,w,h} = image;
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
    appendClippedPath(paths,points);
    if (paths.length > before) count++;
  }
  if (count) return {regionId:region.id, coordinateSpace:'image', paths, count, ...(!image.outpaintAreaId && {legacyFill:true})};
}

export function guidedImage(image, request) {
  const guide = request.canvasGuide;
  if (!guide) return image;
  const area = request.annotations?.find(a => a.id === guide.regionId);
  const unit = n => Number.isFinite(n) && n >= 0 && n <= 1;
  if ((guide.coordinateSpace !== undefined && guide.coordinateSpace !== 'image') ||
      area?.type !== 'rect' || ![area.x,area.y,area.w,area.h].every(unit) ||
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
  const stripRelative = guide.coordinateSpace === undefined;
  if (stripRelative) {
    ctx.translate(x,y);
    ctx.beginPath();
    ctx.rect(0,0,w,h);
    ctx.clip();
  }
  for (const path of guide.paths) paintStroke(ctx,path,stripRelative?w:width,stripRelative?h:height,brushWidth({width,height}));
  return canvas;
}

export function outpaintSketch(canvas, undo, tools) {
  // Store points relative to the source image so changing the extension keeps
  // the guide attached to the same features, including across the seam.
  const strokes = [];
  const strip = canvas.parentElement.querySelector('.expand-strip');
  let visiblePaths = [];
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
    const {width,height,imageX,imageY} = layout;
    ctx.scale(canvas.width / width, canvas.height / height);
    visiblePaths = [];
    for (const stroke of strokes) {
      const points = stroke.map(p => ({x:(p.x+imageX)/width, y:(p.y+imageY)/height}));
      appendClippedPath(visiblePaths, points);
    }
    for (const path of visiblePaths) paintStroke(ctx, path, width, height, brushWidth(layout));
    ctx.restore();
    undo.disabled = !strokes.length;
  };
  const point = event => {
    const box = canvas.getBoundingClientRect();
    let x = (event.clientX - box.left) / box.width * layout.width;
    let y = (event.clientY - box.top) / box.height * layout.height;
    if (tool !== 'stroke') {
      const radius = brushWidth(layout)/2;
      const insetX = Math.min(radius,layout.width/2), insetY = Math.min(radius,layout.height/2);
      x = Math.max(insetX,Math.min(layout.width-insetX,x));
      y = Math.max(insetY,Math.min(layout.height-insetY,y));
    }
    return {x:x-layout.imageX, y:y-layout.imageY};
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
  return {get strokes() { return visiblePaths; }, update(next) {
    layout = next;
    const {x, y, w, h} = layout.strip;
    Object.assign(strip.style, {
      left: 100*x/layout.width+'%', top: 100*y/layout.height+'%',
      width: 100*w/layout.width+'%', height: 100*h/layout.height+'%',
    });
    const scale = Math.min(1, 1200 / Math.max(layout.width, layout.height));
    canvas.width = Math.max(1, Math.round(layout.width * scale));
    canvas.height = Math.max(1, Math.round(layout.height * scale));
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
    for (const stroke of strokes) paintStroke(ctx, stroke, width, height, brushWidth(layout));
    return await pngBlob(canvas);
  } finally {
    canvas.width = 0;
  }
}
