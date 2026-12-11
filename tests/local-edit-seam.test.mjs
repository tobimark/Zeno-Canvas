import test from 'node:test';
import assert from 'node:assert/strict';
import {clippedEditBoundary,featherEditBoundary,preserveEditLighting} from '../src/local-edit-seam.js';
import {compositePixels,inspectPixels} from '../src/precision.js';
import {buildOperationPlan} from '../src/operation.js';
import {beginRevision} from '../src/edit-session.js';
import {MODELS} from '../src/registry.js';

const w=120,h=120;
function image(color){
  return Uint8ClampedArray.from({length:w*h*4},(_,i)=>(i%4===3?255:color(i>>2)));
}
const mask=image(()=>255);
for(let y=0;y<h;y++)for(let x=0;x<w;x++){
  if(x<15||x>=105||y<8||y>=61)mask[(y*w+x)*4+3]=0;
}

test('a dark subject crossing a straight edit boundary is caught on every side',()=>{
  const source=image(()=>205);
  for(const subject of [
    (x,y)=>x>20&&x<100&&y>20&&y<75,
    (x,y)=>x>20&&x<100&&y<40,
    (x,y)=>x<48&&y>16&&y<58,
    (x,y)=>x>75&&y>16&&y<58,
  ]){
    const candidate=image(i=>subject(i%w,Math.floor(i/w))?28:203);
    assert.equal(clippedEditBoundary(source,candidate,mask,w,h),true);
  }
  const contained=image(i=>i%w>28&&i%w<90&&i>w*16&&i<w*55?28:205);
  assert.equal(clippedEditBoundary(source,contained,mask,w,h),false);
  const realEdge=image(i=>i%w>28&&i%w<90&&i>w*16&&i<w*61?28:205);
  assert.equal(clippedEditBoundary(source,realEdge,mask,w,h),false);
});

test('a visible lighting seam is softened on its editable side and pixels outside stay exact',()=>{
  const source=image(()=>205),candidate=image(()=>166);
  assert.equal(clippedEditBoundary(source,candidate,mask,w,h),false);
  const blended=compositePixels(source,candidate,featherEditBoundary(source,candidate,mask,w,h));
  const value=y=>blended[(y*w+60)*4];
  assert.equal(value(61),205);
  assert.ok(value(60)>value(59)&&value(59)>value(58));
  assert.equal(value(58),166);
  assert.equal(inspectPixels(source,blended,mask).protectedChanges,0);
});

test('a substantial local addition keeps its shape and discards a global exposure shift',()=>{
  const source=image(()=>205);
  const candidate=image(i=>i%w>28&&i%w<90&&i>w*16&&i<w*55&&Math.floor(i/w)!==37?25:192);
  const coverage=featherEditBoundary(source,candidate,mask,w,h);
  preserveEditLighting(source,candidate,mask,coverage,w,h);
  const output=compositePixels(source,candidate,coverage);
  assert.equal(output[(25*w+20)*4],205);
  assert.equal(output[(25*w+60)*4],25);
  assert.equal(coverage[(37*w+60)*4+3],255);
  assert.equal(inspectPixels(source,output,mask).protectedChanges,0);
});

test('ordinary Seedream edits append guidance; previous files and explicit references retain their meaning',()=>{
  const source={id:'portrait',kind:'image',title:'原图',pixelWidth:2048,pixelHeight:2048};
  const model=MODELS.find(item=>item.id==='seedream-4');
  const request={id:'req_mask',version:1,model:model.id,operation:'image.edit',sourceId:source.id,
    prompt:'保留五官，戴上帽子',output:{ratio:'auto',count:1},referenceIds:['style'],
    context:[source,{...source,id:'style'}],
    annotations:[{type:'rect',x:.15,y:.08,w:.7,h:.26,role:'edit',referenceIds:['style']},
      {type:'ellipse',x:.11,y:.30,w:.8,h:.67,role:'protect'}]};
  const planned=buildOperationPlan(request,model,source,{guideSelection:true});
  assert.equal(planned.error,null);
  assert.deepEqual(planned.request.plan.bindings[0].referenceSlots,[2]);
  assert.deepEqual(planned.request.referenceIds,['style','selection-guide']);
  assert.match(planned.providerPrompt,/图3和图1完全等大对齐/);
  assert.equal(buildOperationPlan(request,model,source).request.selectionGuidance,undefined);
  assert.equal(buildOperationPlan(request,model,{...source,outpaintAreaId:'outpaint'},{guideSelection:true}).request.selectionGuidance,undefined);
  const full=buildOperationPlan(request,{...model,references:1},source,{guideSelection:true});
  assert.deepEqual(full.request.referenceIds,['style']);
  assert.deepEqual(full.request.selectionGuidance,{version:1});
  const revived=beginRevision({id:'doc',objects:[source]},planned.request,{});
  assert.deepEqual(revived.request.referenceIds,['style']);
  assert.equal(revived.request.context.length,2);
  assert.equal(revived.request.selectionGuidance,undefined);
});
