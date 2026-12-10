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

export function outpaintSketch(canvas, undo) {
  const strokes = [];
  let layout, active;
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
    return {x: (event.clientX - box.left) / box.width, y: (event.clientY - box.top) / box.height};
  };
  canvas.onpointerdown = event => {
    if (event.button !== 0 || active != null || canvas.closest('fieldset:disabled')) return;
    active = event.pointerId;
    canvas.setPointerCapture(active);
    strokes.push([point(event)]);
    redraw();
  };
  const move = event => {
    if (event.pointerId !== active) return;
    const p = point(event), stroke = strokes.at(-1), last = stroke.at(-1);
    if (p.x === last.x && p.y === last.y) return;
    stroke.push(p);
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
