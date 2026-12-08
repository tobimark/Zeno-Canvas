import {test} from 'node:test';
import assert from 'node:assert/strict';
import {bundle,unpackBundle} from '../src/project-bundle.js';
import {packSequence} from '../src/media-store.js';

test('combined v1 backup keeps canvas bytes and an intentionally empty timeline',async()=>{
  const canvas=new Blob(['{"version":1}']);
  const media=await packSequence({fps:7,frames:[],videos:[]});
  const file=bundle(canvas,media);
  const result=await unpackBundle(file);
  assert.equal(await result.canvas.text(),await canvas.text());
  assert.deepEqual(result.media,{fps:7,frames:[],videos:[]});
  assert.equal((await unpackBundle(canvas)).canvas,canvas);
  await assert.rejects(unpackBundle(file.slice(0,file.size-1)));
  await assert.rejects(unpackBundle(new Blob(['ZENO-BUNDLE/1\n'])));
  await assert.rejects(unpackBundle(new Blob([file,'x'])));
});
