import test from 'node:test';
import assert from 'node:assert/strict';
import {harmonizeOutpaintSeam} from '../src/outpaint-seam.js';

function fixture(side,render) {
  const width=128,height=96,added=32;
  const horizontal=['top','bottom'].includes(side);
  const strip=horizontal ? {x:0,y:side==='top'?0:height-added,w:width,h:added}
    : {x:side==='left'?0:width-added,y:0,w:added,h:height};
  const source=new Uint8ClampedArray(width*height*4), model=source.slice();
  const depths=new Int16Array(width*height);
  for (let y=0;y<height;y++) for (let x=0;x<width;x++) {
    const u=horizontal?x:y, pos=horizontal?y:x;
    const d=['left','top'].includes(side)?added-1-pos:pos-(horizontal?height:width)+added;
    const i=y*width+x;
    depths[i]=d;
    const [a,b]=render(u,d);
    for (let c=0;c<3;c++) {
      source[4*i+c]=a+c;
      model[4*i+c]=b+c;
    }
    source[4*i+3]=model[4*i+3]=255;
  }
  return {source,model,depths,apply:()=>harmonizeOutpaintSeam(source,model,width,height,strip)};
}

const fiber=(u,d)=>Math.round(100+22*Math.sin((u-.6*d)*.49)+9*Math.cos((u+d)*.81));
const shifted=(u,d)=>[fiber(u,d),fiber(u,d)+47];

test('all four directions reconcile a textured join and write only the first 24 added pixels', () => {
  for (const side of ['left','right','top','bottom']) {
    const {source,model,depths,apply}=fixture(side,shifted);
    const original=source.slice(), before=model.slice();
    apply();
    assert.deepEqual(source,original);
    let oldError=0,newError=0,changed=0;
    for (let i=0;i<depths.length;i++) {
      const d=depths[i], k=4*i;
      if (d===0) {
        oldError+=Math.abs(before[k]-source[k]); newError+=Math.abs(model[k]-source[k]);
      }
      if (d<0 || d>=24) assert.deepEqual(model.subarray(k,k+4),before.subarray(k,k+4));
      if (model[k]!==before[k]) changed++;
      assert.equal(model[k+3],255);
    }
    assert.ok(changed>0 && newError<oldError*.55,side);
  }
});

test('real structural edges, flat graphics, already matching joins and transparency are left intact', () => {
  for (const draw of [
    (u,d)=>[fiber(u,d),fiber(u,d)+(d>=0?-55:50)],
    (u,d)=>[(u+d)%18<5?40:140,210],
    (u,d)=>[fiber(u,d),166],
    (u,d)=>[fiber(u,d),d>=0?166:fiber(u,d)],
    (u,d)=>[fiber(u,d),215-fiber(u,d)],
    (u,d)=>d< -21?[30,75]:shifted(u,d),
    u=>[fiber(u,0),fiber(u,0)],
  ]) {
    const {model,apply}=fixture('right',draw), before=model.slice();
    apply();
    assert.deepEqual(model,before);
  }
  for (const alphaSource of ['source','model']) {
    const sample=fixture('bottom',shifted);
    sample[alphaSource][3]=0; // Even transparency outside the band suppresses the correction.
    const before=sample.model.slice();
    sample.apply();
    assert.deepEqual(sample.model,before);
  }
});
