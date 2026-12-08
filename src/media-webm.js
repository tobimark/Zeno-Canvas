// A single VP8 video track with millisecond timestamps and no audio.
function bytes(n) {
  const values=[];
  do { values.unshift(n&255); n=Math.floor(n/256); } while (n);
  return new Uint8Array(values);
}
function size(n) {
  let width=1;
  while (n>=2**(7*width)-1) width++;
  return bytes(n+2**(7*width));
}
function element(id,...values) {
  const body=new Blob(values.map(value=>typeof value==='number'?bytes(value):value));
  return new Blob([bytes(id),size(body.size),body]);
}
function mux(chunks,width,height,fps) {
  const header=element(0x1a45dfa3,element(0x4286,1),element(0x42f7,1),element(0x42f2,4),
    element(0x42f3,8),element(0x4282,'webm'),element(0x4287,2),element(0x4285,2));
  const duration=new DataView(new ArrayBuffer(8));
  duration.setFloat64(0,chunks.length*1000/fps);
  const info=element(0x1549a966,element(0x2ad7b1,1000000),element(0x4489,duration),
    element(0x4d80,'Zeno Canvas'),element(0x5741,'Zeno Canvas'));
  const track=element(0x1654ae6b,element(0xae,element(0xd7,1),element(0x73c5,1),element(0x83,1),
    element(0x86,'V_VP8'),element(0x23e383,Math.round(1e9/fps)),
    element(0xe0,element(0xb0,width),element(0xba,height))));
  const clusters=chunks.map(chunk=>{
    const data=new Uint8Array(chunk.byteLength);
    chunk.copyTo(data);
    return element(0x1f43b675,element(0xe7,Math.round(chunk.timestamp/1000)),
      element(0xa3,Uint8Array.of(0x81,0,0,chunk.type==='key'?128:0),data));
  });
  return new Blob([header,element(0x18538067,info,track,...clusters)],{type:'video/webm'});
}

export function videoWriter(canvas,fps) {
  if (!globalThis.VideoEncoder) throw Error('当前浏览器无法编码 WebM，请改用 PNG 序列');
  const chunks=[];
  let frame=0,failed=false;
  const encoder=new VideoEncoder({output:chunk=>chunks.push(chunk),error:()=>{failed=true;}});
  const {width,height}=canvas;
  encoder.configure({codec:'vp8',width,height,framerate:fps,bitrate:8000000,hardwareAcceleration:'prefer-software'});
  return {
    add:async()=>{
      if (failed) throw Error('视频编码失败，请降低输出尺寸');
      const videoFrame=new VideoFrame(canvas,{timestamp:Math.round(frame*1e6/fps),duration:Math.round(1e6/fps)});
      try {encoder.encode(videoFrame,{keyFrame:frame++%(2*fps)===0});}
      finally {videoFrame.close();}
      if (encoder.encodeQueueSize>5) await encoder.flush();
    },
    finish:async()=>{
      await encoder.flush();
      if (failed || chunks.length!==frame) throw Error('视频编码不完整，请降低输出尺寸');
      const result=mux(chunks,width,height,fps);
      return result;
    },
    stop:()=>{ if (encoder.state!=='closed') encoder.close(); }
  };
}
