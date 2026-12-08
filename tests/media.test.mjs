import {test} from 'node:test';
import assert from 'node:assert/strict';
import {File as BufferFile} from 'node:buffer';
import {webcrypto} from 'node:crypto';
import {checkSequence,packSequence,unpackSequence} from '../src/media-store.js';
import {gifEncoder,pngArchive} from '../src/media-codec.js';

globalThis.File ??= BufferFile;
globalThis.crypto ??= webcrypto;

const frame=new File(['picture'],'1.png',{type:'image/png'});
const clip=new File(['clip'],'1.mp4',{type:'video/mp4'});
const state={frames:[frame,frame],videos:[clip],fps:12};

test('Media backup round trips checked frames, videos and frame rate only',async()=>{
  const backup=await packSequence({...state,revision:9,privateNote:'excluded'});
  const restored=await unpackSequence(backup);
  assert.equal(restored.fps,12);
  assert.deepEqual(restored.frames.map(f=>f.name),['1.png','1.png']);
  assert.equal(await restored.videos[0].text(),'clip');
  assert.equal(restored.revision,undefined);
  assert.ok(!(await backup.text()).includes('excluded'));
  const damaged=new Uint8Array(await backup.arrayBuffer());
  damaged[damaged.length-1]^=1;
  await assert.rejects(unpackSequence(new Blob([damaged])),/校验/);
  await assert.rejects(unpackSequence(backup.slice(0,-1)));
  await assert.rejects(unpackSequence(new Blob([backup,'extra'])));
  await assert.rejects(unpackSequence(new Blob(['bad'])));
});

test('Media limits reject wrong categories, hostile MIME and invalid timing',()=>{
  for (const patch of [{videos:[frame]},{frames:[clip]},{fps:0},{fps:1.2},{fps:31},
    {frames:Array(241).fill(frame)},{videos:Array(25).fill(clip)},
    {frames:[new File(['x'],'x.svg',{type:'image/svg+xml'})]}]) {
    assert.throws(()=>checkSequence({...state,...patch}));
  }
});

test('GIF and frame archive have proper image blocks, sizes and central directory',async()=>{
  const gif=gifEncoder(1,1,10);
  gif.add(Uint8Array.of(255,60,10,255));
  gif.add(Uint8Array.of(30,40,50,255));
  const result=Buffer.from(await gif.finish().arrayBuffer());
  assert.equal(result.subarray(0,6).toString(),'GIF89a');
  assert.equal(result.at(-1),59);
  assert.ok(result.includes('NETSCAPE2.0'));
  assert.throws(()=>gif.add(Uint8Array.of(1,2)));
  const archive=pngArchive();
  await archive.add(frame);
  await archive.add(frame);
  const bytes=Buffer.from(await archive.finish().arrayBuffer());
  assert.equal(bytes.readUInt32LE(0),0x04034b50);
  assert.equal(bytes.readUInt32LE(bytes.length-22),0x06054b50);
  assert.equal(bytes.readUInt16LE(bytes.length-12),2);
  assert.ok(bytes.includes('frame-0002.png'));
});
