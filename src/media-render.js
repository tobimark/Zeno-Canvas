import {videoWriter} from './media-webm.js';
import { gifEncoder, pngArchive } from './media-codec.js';

export function png(canvas) {
  return new Promise((resolve,reject)=>canvas.toBlob(blob=>blob?resolve(blob):reject(Error('PNG 编码失败'))));
}
export function checkSize(w,h) {
  if (!w || !h || w*h>16000000 || Math.max(w,h)>8192) throw Error('媒体单帧不得超过 1600 万像素或 8192 像素边长');
}

export async function inspectFiles(items) {
  for (const file of items) {
    if (file.type.startsWith('image/')) {
      const bitmap=await createImageBitmap(file).catch(()=>{throw Error('无法解码图片，请检查文件内容');});
      try {checkSize(bitmap.width,bitmap.height);} finally {bitmap.close();}
    } else {
      const video=document.createElement('video');
      const url=URL.createObjectURL(file);
      try {
        await new Promise((resolve,reject)=>{
          const timeout=setTimeout(()=>reject(Error('视频读取超时')),15000);
          video.onloadeddata=()=>{clearTimeout(timeout);resolve();};
          video.onerror=()=>{clearTimeout(timeout);reject(Error('当前浏览器无法播放此视频'));};
          video.src=url;
        });
        checkSize(video.videoWidth,video.videoHeight);
      } finally {
        video.removeAttribute('src');
        video.load();
        URL.revokeObjectURL(url);
      }
    }
  }
}

export async function splitGif(file,room,progress) {
  if (!globalThis.ImageDecoder) throw Error('当前浏览器不支持 GIF 拆帧，请使用新版 Chrome');
  const decoder=new ImageDecoder({data:await file.arrayBuffer(),type:'image/gif',preferAnimation:true});
  const frames=[];
  let duration=0, bytes=0;
  try {
    await decoder.tracks.ready;
    await decoder.completed;
    const count=decoder.tracks.selectedTrack.frameCount;
    if (count<2 || count>room) throw Error('请选择动图，拆分后总帧数须在 240 帧以内');
    const canvas=document.createElement('canvas');
    const ctx=canvas.getContext('2d');
    for (let i=0;i<count;i++) {
      progress(i+1,count);
      const {image}=await decoder.decode({frameIndex:i});
      try {
        if (!i) {
          checkSize(image.displayWidth,image.displayHeight);
          canvas.width=image.displayWidth;
          canvas.height=image.displayHeight;
        }
        ctx.clearRect(0,0,canvas.width,canvas.height);
        ctx.drawImage(image,0,0);
        duration+=image.duration||100000;
      } finally {image.close();}
      const blob=await png(canvas);
      bytes+=blob.size;
      if (bytes>192*1024*1024) throw Error('拆帧后素材超出 192 MiB');
      frames.push(new File([blob],'GIF-'+(i+1)+'.png',{type:'image/png'}));
    }
    return {frames,fps:Math.min(30,Math.max(1,Math.round(count*1e6/duration)))};
  } finally { decoder.close(); }
}

export async function renderSequence({frames,fps},format,maxEdge,progress) {
  const canvas=document.createElement('canvas');
  const ctx=canvas.getContext('2d',{willReadFrequently:format==='gif'});
  let writer;
  try {
    for (let i=0;i<frames.length;i++) {
      progress(i+1,frames.length);
      const bitmap=await createImageBitmap(frames[i]);
      try {
        if (!i) {
          const scale=Math.min(1,maxEdge/Math.max(bitmap.width,bitmap.height));
          canvas.width=Math.max(1,Math.round(bitmap.width*scale));
          canvas.height=Math.max(1,Math.round(bitmap.height*scale));
          if (canvas.width*canvas.height*frames.length>160e6) throw Error('序列像素过多，请降低输出尺寸或减少帧数');
          writer=format==='gif'?gifEncoder(canvas.width,canvas.height,fps):format==='zip'?pngArchive():videoWriter(canvas,fps);
        }
        ctx.fillStyle='#000';
        ctx.fillRect(0,0,canvas.width,canvas.height);
        const scale=Math.min(canvas.width/bitmap.width,canvas.height/bitmap.height);
        const w=bitmap.width*scale,h=bitmap.height*scale;
        ctx.drawImage(bitmap,(canvas.width-w)/2,(canvas.height-h)/2,w,h);
      } finally {bitmap.close();}
      if (format==='gif') writer.add(ctx.getImageData(0,0,canvas.width,canvas.height).data);
      else if (format==='zip') await writer.add(await png(canvas));
      else await writer.add();
    }
    progress(frames.length,frames.length);
    return await writer.finish();
  } finally {writer?.stop?.();}
}
