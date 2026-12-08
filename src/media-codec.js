// GIF89a, 8 bit indexed colour. Use an exact local palette for line art.
function indexed(pixels) {
  const palette = new Uint8Array(768);
  const codes = new Uint8Array(pixels.length / 4);
  const entries = new Map();
  for (let i=0, p=0; i<codes.length; i++, p+=4) {
    const key = (pixels[p]<<16) | (pixels[p+1]<<8) | pixels[p+2];
    let index = entries.get(key);
    if (index === undefined) {
      index = entries.size;
      if (index === 256) {
        for (let k=0;k<256;k++) {
          palette[k*3] = Math.round((k>>5)*255/7);
          palette[k*3+1] = Math.round(((k>>2)&7)*255/7);
          palette[k*3+2] = (k&3)*85;
        }
        for (let j=0; j<codes.length; j++) {
          codes[j]=(pixels[j*4]&224) | ((pixels[j*4+1]>>3)&28) | (pixels[j*4+2]>>6);
        }
        break;
      }
      entries.set(key,index);
      palette.set(pixels.subarray(p,p+3),index*3);
    }
    codes[i] = index;
  }
  return {palette,codes};
}

function lzw(pixels) {
  const dictionary = new Map();
  const bytes = new Uint8Array(pixels.length*2 + 32);
  let length=0, pending=0, bits=0, width=9, next=258;
  function emit(code) {
    pending |= code<<bits;
    bits += width;
    while (bits>=8) {
      bytes[length++] = pending & 255;
      pending >>>= 8;
      bits -= 8;
    }
  }
  emit(256);
  let prefix = pixels[0];
  for (let i=1;i<pixels.length;i++) {
    const pair = (prefix<<8) | pixels[i];
    const found = dictionary.get(pair);
    if (found !== undefined) { prefix = found; continue; }
    emit(prefix);
    // The decoder learns a pair one code later than the encoder.
    if (next === 1<<width && width<12) width++;
    if (next<4096) dictionary.set(pair,next++);
    else {
      emit(256);
      dictionary.clear();
      width = 9;
      next = 258;
    }
    prefix = pixels[i];
  }
  emit(prefix);
  if (next === 1<<width && width<12) width++;
  emit(257);
  if (bits) bytes[length++] = pending;
  const blocks = new Uint8Array(length + Math.ceil(length/255) + 1);
  for (let i=0,offset=0;i<length;i+=255) {
    const count=Math.min(length-i,255);
    blocks[offset++] = count;
    blocks.set(bytes.subarray(i,i+count),offset);
    offset+=count;
  }
  return blocks;
}

const ascii = value => new TextEncoder().encode(value);
const le16 = n => [n & 255, (n>>8)&255];
export function gifEncoder(width,height,fps) {
  const size = [...le16(width),...le16(height)];
  const parts = [ascii('GIF89a'),Uint8Array.of(...size,0x70,0,0,33,255,11),ascii('NETSCAPE2.0'),Uint8Array.of(3,1,0,0,0)];
  let frame=0;
  return {
    add(pixels) {
      if (pixels.length !== width*height*4) throw Error('帧尺寸不一致');
      const delay = Math.round((frame+1)*100/fps) - Math.round(frame*100/fps);
      const {palette,codes} = indexed(pixels);
      parts.push(Uint8Array.of(33,249,4,4,...le16(delay),0,0,44,0,0,0,0,...size,135),
        palette,Uint8Array.of(8),lzw(codes));
      frame++;
    },
    finish() {return new Blob([...parts,Uint8Array.of(59)],{type:'image/gif'});}
  };
}

// Small uncompressed ZIP writer. PNG frame data is already compressed.
const crcTable = Uint32Array.from({length:256},(_,n)=>{
  for (let i=0;i<8;i++) n = n&1 ? (n>>>1)^0xedb88320 : n>>>1;
  return n;
});
function header(size,values) {
  const view = new DataView(new ArrayBuffer(size));
  for (const [offset,value,wide] of values) {
    if (wide) view.setUint32(offset,value,true);
    else view.setUint16(offset,value,true);
  }
  return view;
}
export function pngArchive() {
  const parts=[], directory=[];
  let position=0, count=0, centralSize=0;
  return {
    async add(blob) {
      const file = ascii('frame-'+String(++count).padStart(4,'0')+'.png');
      let crc=0xffffffff;
      for (const byte of new Uint8Array(await blob.arrayBuffer())) crc = (crc>>>8)^crcTable[(byte^crc)&255];
      const common = [[4,20],[12,33],[14,~crc,1],[18,blob.size,1],[22,blob.size,1],[26,file.length]];
      parts.push(header(30,[[0,0x04034b50,1],...common]),file,blob);
      directory.push(header(46,[[0,0x02014b50,1],[4,20],...common.map(([i,...v])=>[i+2,...v]),[42,position,1]]),file);
      centralSize+=46+file.length;
      position+=30+file.length+blob.size;
    },
    finish() {
      const end=header(22,[[0,0x06054b50,1],[8,count],[10,count],[12,centralSize,1],[16,position,1]]);
      return new Blob([...parts,...directory,end],{type:'application/zip'});
    }
  };
}
