import test from 'node:test';
import assert from 'node:assert/strict';
import {fitOutpaintSubject} from '../src/outpaint-placement.js';

const width=200,height=160,strip={x:0,y:0,w:200,h:72};
const blue=[17,46,211],yellow=[220,234,38],dark=[40,32,28],red=[230,60,35];
const pixel=(data,x,y)=>[...data.subarray((y*width+x)*4,(y*width+x)*4+3)];
const rect=[[60,15],[140,15],[140,51],[60,51],[60,15]].map(([x,y])=>({x:x/width,y:y/height}));
function paint(data,x,y,w,h,rgb) {
  for(let v=y;v<y+h;v++)for(let u=x;u<x+w;u++)data.set([...rgb,255],4*(v*width+u));
}
function scene() {
  const original=new Uint8ClampedArray(width*height*4);
  paint(original,0,0,width,height,blue);
  paint(original,8,105,24,10,[245,245,245]);
  const candidate=original.slice();
  paint(candidate,39,25,120,56,dark);
  paint(candidate,41,27,116,52,yellow);
  paint(candidate,71,41,14,15,red);
  paint(candidate,134,40,9,16,[240,240,240]);
  return {original,candidate};
}
function run({original,candidate},paths=[rect]) {
  return fitOutpaintSubject(original,candidate,width,height,strip,paths);
}
function rejected(scene,paths) {
  const before=scene.candidate.slice();
  assert.equal(run(scene,paths),false);
  assert.deepEqual(scene.candidate,before);
}

test('a complete subject keeps its original outline, interior secondary color and light lettering',()=>{
  const sample=scene(),protectedRaw=sample.candidate.slice(4*strip.h*width);
  assert.equal(run(sample),true);
  assert.deepEqual(sample.candidate.slice(4*strip.h*width),protectedRaw);
  assert.deepEqual(pixel(sample.candidate,45,38),blue);
  assert.deepEqual(pixel(sample.candidate,83,29),red);
  assert.deepEqual(pixel(sample.candidate,124,31),[240,240,240]);
  assert.deepEqual(pixel(sample.candidate,100,15),dark);
  assert.deepEqual(pixel(sample.candidate,100,50),dark);
});

test('all four directions of ellipse drags use the same normalized box',()=>{
  for(const rx of [-40,40])for(const ry of [-18,18]){
    const ellipse=Array.from({length:128},(_,i)=>({x:(100+rx*Math.cos(i*Math.PI/64))/width,y:(33+ry*Math.sin(i*Math.PI/64))/height}));
    ellipse.push(ellipse[0]);
    assert.equal(run(scene(),[ellipse]),true);
  }
});

test('moving an oversized subject preserves the generated gradient outside its footprints',()=>{
  const sample=scene(), expected=[];
  for(let y=0;y<strip.h;y++)for(let x=0;x<width;x++){
    const i=4*(y*width+x);
    if(sample.candidate[i]!==blue[0])continue;
    sample.candidate[i]+=Math.floor(y/5);
    sample.candidate[i+1]+=Math.floor(x/20);
    if(x<30 || x>165)expected.push([x,y,pixel(sample.candidate,x,y)]);
  }
  assert.equal(run(sample),true);
  for(const [x,y,rgb] of expected)assert.deepEqual(pixel(sample.candidate,x,y),rgb);
  assert.notDeepEqual(pixel(sample.candidate,48,38),blue);
});

test('additional subjects, complex backgrounds, ambiguous neutral marks and transparent pixels keep the original proposal',()=>{
  for(const extra of [red,yellow,[120,120,120]]){
    const sample=scene();
    paint(sample.candidate,9,7,18,14,extra);
    rejected(sample);
  }
  const ambiguous=scene();
  paint(ambiguous.candidate,71,16,30,7,[121,121,121]);
  rejected(ambiguous);
  const complex=scene();
  for(let y=0;y<height;y++)for(let x=0;x<width;x++)complex.original[4*(y*width+x)]=(x*7+y*11)%255;
  rejected(complex);
  const novelBackground=scene();
  paint(novelBackground.candidate,0,0,width,12,[125,190,115]);
  rejected(novelBackground);
  for(const layer of ['original','candidate']){
    const sample=scene();
    sample[layer][7]=0;
    rejected(sample);
  }
});

test('unsketched, multiple, freehand, cross-seam, flush-edge and correctly placed inputs stay untouched',()=>{
  for(const paths of [[],[rect,rect],[[rect[0],rect[1],rect[3]]],
    [rect.map(p=>({...p,y:p.y+.25}))],[rect.map(p=>({...p,y:p.y-15/height}))]]){
    rejected(scene(),paths);
  }
  const correct=scene();
  correct.candidate.set(correct.original);
  paint(correct.candidate,62,18,75,31,yellow);
  rejected(correct);
});
