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

export async function expandedImage(image, {width, height, imageX, imageY, strip}) {
  const canvas = pixelCanvas(width, height);
  try {
    // Match the pixel inspector's software canvas for consistent JPEG color rounding.
    const ctx = canvas.getContext('2d', {willReadFrequently: true});
    ctx.fillStyle = '#d7d7d7';
    ctx.fillRect(strip.x, strip.y, strip.w, strip.h);
    ctx.drawImage(image, imageX, imageY);
    return await pngBlob(canvas);
  } finally {
    canvas.width = 0;
  }
}
