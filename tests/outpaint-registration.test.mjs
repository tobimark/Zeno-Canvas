import assert from 'node:assert/strict';
import test from 'node:test';
import {estimateOutpaintRegistration} from '../src/outpaint-registration.js';

const size=96;
function scene(u,v) {
  const stripe=Math.sin(9*u+15*v+3*Math.sin(5*u))*22;
  const shadow=u>.28 && u<.81 && v>.28 && v<.53 ? -45 : 0;
  return 120+31*Math.cos(8*v-3*u)+26*Math.sin(3*u+5*v)+stripe+shadow+
    (u>.09+.15*v && u<.15+.15*v?34:0)+(v>.53?15*Math.cos(15*u+28*v):0);
}
function fixture(side,n,extent) {
  const horizontal=['top','bottom'].includes(side), reversed=['left','top'].includes(side);
  const strip=horizontal ? {x:0,y:reversed?0:80,w:100,h:20} : {x:reversed?0:80,y:0,w:20,h:100};
  const fit={x:horizontal?0:7,y:horizontal?7:0,width:horizontal?96:82,height:horizontal?82:96,
    canvasWidth:96,canvasHeight:96};
  const source=new Uint8ClampedArray(size*size*4), raw=source.slice();
  for (let y=0;y<size;y++) for (let x=0;x<size;x++) {
    const u=((horizontal?x:y)+.5)/size;
    const pos=((horizontal?y:x)+.5)/size;
    const v=reversed?1-pos:pos;
    const a=scene(u,Math.min(v,.8)), b=scene(u,(v-n)/extent);
    const i=4*(y*size+x);
    for (let c=0;c<3;c++) {source[i+c]=a+c; raw[i+c]=b+c;}
    source[i+3]=255; raw[i+3]=255;
  }
  return {source,raw,run:()=>estimateOutpaintRegistration(source,raw,100,100,strip,fit)};
}

test('a shifted provider image is registered using only retained pixels in all four directions', () => {
  for (const side of ['top','bottom','left','right']) {
    const result=fixture(side,.175,.94).run();
    assert.ok(result,side);
    assert.equal(result.reverse,['left','top'].includes(side));
    assert.equal(result.horizontal,['top','bottom'].includes(side));
    assert.ok(Math.abs(result.edge-(.175+.94*.8))<.022,JSON.stringify(result));
    assert.ok(result.start>=0 && result.edge<result.end && result.end<=1);
  }
});

test('retained padding, missing evidence, and transparent returns keep the original mapping', () => {
  const matched=fixture('bottom',7/96,82/96);
  assert.equal(matched.run(),undefined);
  const uniform=fixture('right',.175,.94);
  for(let i=0;i<uniform.raw.length;i+=4) uniform.raw.fill(128,i,i+3);
  assert.equal(uniform.run(),undefined);
  const transparent=fixture('top',.175,.94);
  transparent.raw[3]=0;
  assert.equal(transparent.run(),undefined);
  const noExtension=fixture('left',.20,.995);
  assert.equal(noExtension.run(),undefined);
});
