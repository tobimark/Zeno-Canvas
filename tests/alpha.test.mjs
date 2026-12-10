import test from 'node:test';
import assert from 'node:assert/strict';
import {mkdir, mkdtemp, rm} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {Readable} from 'node:stream';
import {demoProject, validateProject} from '../src/model.js';
import {mergeOptions, rememberVersion} from '../src/edit-stack.js';
import {compositePixels, inspectPixels} from '../src/precision.js';
import {fitTransport} from '../src/remote.js';
import {mapUpstream, paidProviders, validateNodes} from '../backend/adapters.mjs';
import {createGateway} from '../backend/gateway.mjs';
import {buildOperationPlan,providerAnnotations,providerPrompt,resolveOperation} from '../src/operation.js';
import {sketchEditAreas} from '../src/outpaint.js';

const env = {ARK_API_KEY:'fixture-placeholder',OPENAI_API_KEY:'fixture-placeholder',ZENO_MAX_PAID_CALLS:'3',
  ZENO_OPENAI_RESERVE_USD:'.25', ZENO_TEXT_RESERVE_USD:'.02'};
const providers = paidProviders(env);
const base = {version:1,id:'req_alpha-test',model:'seedream',operation:'image.generate',prompt:'An empty chair',
  context:[],output:{count:1,ratio:'auto'},imageAssets:[],approved:true};
const png = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+a0yQAAAAASUVORK5CYII=', 'base64');

test('strict composite preserves decoded protected RGBA and respects soft selected edges', () => {
  const before = Uint8ClampedArray.of(48,50,52,255,1,2,3,200,40,40,40,255);
  const remote = Uint8ClampedArray.of(200,20,10,20,8,7,6,255,80,80,80,255);
  const mask = Uint8ClampedArray.of(0,0,0,0,255,255,255,255,255,255,255,128);
  const result = compositePixels(before,remote,mask);
  assert.deepEqual([...result],[48,50,52,255,8,7,6,255,60,60,60,255]);
  assert.deepEqual(inspectPixels(before,result,mask),{changed:2,protectedPixels:1,protectedChanges:0,editablePixels:2});
});

test('transport fitting preserves original aspect and centers the padded axes', () => {
  assert.deepEqual(fitTransport(960,660,2560,1440),
    {x:232,y:0,width:2095,height:1440,canvasWidth:2560,canvasHeight:1440});
});

test('archived versions remain available after canvas deletion, with safe size-compatible merge set', () => {
  const project = demoProject();
  const base = project.objects.find(o => o.id === 'source');
  const donor = project.objects.find(o => o.id === 'sample_output');
  rememberVersion(project, donor);
  project.objects = project.objects.filter(o => o.id !== donor.id);
  const imported = validateProject(JSON.parse(JSON.stringify(project)));
  assert.deepEqual(mergeOptions(imported,base).map(o=>o.id),['sample_output']);
  imported.versions[donor.id].pixelWidth = 100;
  assert.deepEqual(mergeOptions(imported,base),[]);
  project.versions[donor.id].src = 'https://other.invalid/image.png';
  assert.throws(() => validateProject(project), /无效图片/);
});

test('outpaint source links never align opposite expansions for pixel merges', () => {
  const project = demoProject();
  const original = project.objects.find(object => object.id === 'source');
  const left = {...original,id:'expanded-left',sourceId:original.id,outpaintInputId:'input-left',pixelWidth:1200};
  const right = {...left,id:'expanded-right',outpaintInputId:'input-right'};
  const edit = {...left,id:'expanded-left-edit',sourceId:left.id};
  delete edit.outpaintInputId;
  const draft = {...left,id:'prepared-draft',outpaintAreaId:'strip'};
  delete draft.outpaintInputId;
  rememberVersion(project,{...draft,id:'input-left',outpaintInput:true});
  rememberVersion(project,{...draft,id:'input-right',outpaintInput:true});
  project.objects.push(left,right,edit,draft);
  assert.deepEqual(mergeOptions(project,left).map(object=>object.id),['expanded-left-edit']);
  assert.deepEqual(mergeOptions(project,right),[]);
  assert.deepEqual(mergeOptions(project,draft),[]);
});

test('OpenAI contract uses source first and multipart alpha mask, Seedream uses single-output reference JSON', () => {
  const edit = {...base,operation:'image.edit',transportSize:[1024,1024],bindings:[{region:[.1,.2,.3,.4],intent:'Warm the chair'}]};
  const mapped = mapUpstream({...edit,model:'openai'},providers.openai,[png,png],png);
  assert.match(mapped.url,/\/v1\/images\/edits$/);
  assert.equal(mapped.body.getAll('image[]').length,2);
  assert.equal(mapped.body.get('image[]').name,'input-0.png');
  assert.equal(mapped.body.get('mask').type,'image/png');
  assert.equal(mapped.body.get('quality'),'low');
  assert.match(mapped.body.get('prompt'),/Warm the chair/);
  const ark = mapUpstream({...edit,transportSize:[2048,2048]},providers.seedream,[png,png]);
  assert.match(ark.url,/ark\.cn-beijing\.volces\.com\/api\/v3/);
  assert.equal(ark.body.image.length,2);
  assert.equal(ark.body.size,'2048x2048');
  assert.equal(ark.body.response_format,'b64_json');
  assert.equal(ark.body.sequential_image_generation,undefined);
  assert.match(ark.body.prompt,/\x3cbbox\x3e100 200 400 599\x3c\/bbox\x3e/);
  assert.equal(ark.body.mask,undefined);
});

test('Seedream 4.0 uses the activated revision and one output with prompt-guided image editing', () => {
  const request = {...base,model:'seedream-4',output:{count:1,ratio:'16:9'}};
  const provider = providers['seedream-4'];
  const generated = mapUpstream(request,provider,[]);
  assert.equal(generated.body.model,'doubao-seedream-4-0-20260415');
  assert.equal(generated.body.size,'2048x1152');
  assert.equal(generated.body.sequential_image_generation,'disabled');
  assert.equal(generated.body.image,undefined);
  const edited = mapUpstream({...request,operation:'image.edit',transportSize:[2048,1152],
    bindings:[{region:[.1,.2,.3,.4],intent:'Warm the chair'}]},provider,[png]);
  assert.match(edited.body.image,/^data:image\/png;base64,/);
  assert.match(edited.body.prompt,/相对边界.*Warm the chair/);
  assert.doesNotMatch(edited.body.prompt,/<bbox>|<point>/);
  assert.equal(edited.body.mask,undefined);
});

const poster={id:'poster',kind:'image',title:'海报',pixelWidth:1600,pixelHeight:720};
const guideModel={id:'m-test-seedream',profileId:'seedream-4',references:3,operations:['image.edit']};
const sketchRequest={...base,model:guideModel.id,sourceId:poster.id,operation:'image.edit',prompt:'一艘白色的帆船',
  annotations:[{id:'strip',type:'rect',role:'edit',x:.8,y:0,w:.2,h:1,intent:'延续背景'}],context:[poster],referenceIds:[],
  canvasGuide:{regionId:'strip',coordinateSpace:'image',separate:true,paths:[[{x:.58,y:.25},{x:.94,y:.75}]],count:1}};

test('separate outpaint guide is the last ordinary v1 image and retains every user reference slot', () => {
  const refs=['material','outpaint-guide-'+base.id];
  const request={...sketchRequest,referenceIds:refs,
    annotations:[{...sketchRequest.annotations[0],referenceIds:refs}],
    context:[poster,...refs.map(id=>({id,kind:'image',title:id}))]};
  for (const profileId of ['seedream-4','seedream']) {
    const model={...guideModel,profileId};
    const plan=buildOperationPlan(request,model,poster);
    assert.equal(plan.error,null);
    const {canvasGuide,outpaintGuideReference,...wire}=plan.request;
    assert.equal(canvasGuide,request.canvasGuide);
    assert.ok(outpaintGuideReference && !refs.includes(outpaintGuideReference));
    assert.deepEqual(wire.referenceIds,[...refs,outpaintGuideReference]);
    assert.deepEqual(wire.plan.bindings[0].referenceSlots,[2,3]);
    assert.equal(wire.context.find(item=>item.id===outpaintGuideReference).kind,'image');
    assert.equal(wire.prompt,request.prompt);
    assert.deepEqual(buildOperationPlan(plan.request,model,poster),plan);
    // The existing v1 gateway sees the ordinary references and note, without any UI-only fields.
    const gatewayPlan=buildOperationPlan(wire,model,poster);
    assert.equal(gatewayPlan.error,null);
    assert.equal(gatewayPlan.providerPrompt,plan.providerPrompt);
    const inputs=[Buffer.from('source'),Buffer.from('material'),Buffer.from('reference'),Buffer.from('guide')];
    const mapped=mapUpstream({...wire,bindings:wire.plan.bindings}, {...providers[profileId],profileId},inputs);
    assert.deepEqual(mapped.body.image,inputs.map(bytes=>'data:image/png;base64,'+bytes.toString('base64')));
    assert.equal(mapped.body.prompt,plan.providerPrompt);
    assert.match(mapped.body.prompt,/图4与图1同尺寸/);
    assert.match(mapped.body.prompt,/从左往右位于画幅的58%至94%，从上往下位于30%至70%/);
    assert.match(mapped.body.prompt,/完整剪影.*颜色或材质/);
    assert.match(mapped.body.prompt,/参考图 2、3/);
  }
});

test('the single-image sketch path remains available for old requests and constrained providers', () => {
  const notes=Array.from({length:28},(_,i)=>({id:'note-'+i,kind:'note',title:'笔记'}));
  const longNotes=[2000,2000,2000,1250].map((n,i)=>({...notes[i],text:'画'.repeat(n)}));
  const crowded={...sketchRequest,context:[poster,...longNotes]};
  for (const [request,model] of [
    [{...sketchRequest,canvasGuide:{...sketchRequest.canvasGuide,separate:undefined}},guideModel],
    [{...sketchRequest,referenceIds:['one','two','three']},guideModel],
    [{...sketchRequest,context:[poster,...notes]},guideModel],
    [crowded,guideModel],
    [sketchRequest,{...guideModel,profileId:'compatible-edit'}],
  ]) {
    const plan=buildOperationPlan(request,model,poster);
    assert.equal(plan.error,null);
    assert.equal(plan.request.outpaintGuideReference,undefined);
    assert.deepEqual(plan.request.referenceIds,request.referenceIds);
    assert.deepEqual(plan.request.context,request.context);
    assert.doesNotMatch(plan.providerPrompt,/扩画草图说明/);
  }
  const single=buildOperationPlan(sketchRequest,guideModel,poster);
  assert.equal(single.request.referenceIds.length,1);
  assert.match(single.providerPrompt,/图2与图1同尺寸/);
});

test('structured canvas output rejects unexpected operations and accepts editable nodes', () => {
  const {body} = mapUpstream({...base,model:'openai-text',operation:'diagram'},providers['openai-text'],[]);
  assert.equal(body.text.format.strict,true);
  assert.equal(body.store,false);
  assert.equal(validateNodes({title:'草案',nodes:[{kind:'rect',text:'入口'}]}).type,'nodes');
  assert.throws(() => validateNodes({title:'草案',nodes:[{kind:'script',text:'x'}]}), /无效/);
});

async function request(gateway, method, path, value, overrides={}) {
  const bytes = Buffer.isBuffer(value) ? value : value === undefined ? undefined : Buffer.from(JSON.stringify(value));
  const req = Readable.from(bytes ? [bytes] : []);
  req.method = method;
  req.socket = {localPort:4173};
  req.headers = {host:'127.0.0.1:4173', ...(bytes && {
    'content-type':Buffer.isBuffer(value)?'image/png':'application/json','content-length':String(bytes.length),
  }),...overrides};
  const res = {
    setHeader(name,value) {this.headers={...this.headers,[name]:value};},
    writeHead(status, headers) {this.status=status;this.headers={...this.headers,...headers};this.headersSent=true;},
    end(body) {this.body = this.headers['content-type'].startsWith('application/json') ? JSON.parse(body) : body;},
  };
  await gateway(req,res,path);
  return res;
}
async function waitJob(gateway,id) {
  for (let i=0;i<100;i++) {
    const {body} = await request(gateway,'GET','/api/jobs/'+id);
    if (body.status !== 'running') return body;
    await new Promise(resolve=>setTimeout(resolve,10));
  }
  assert.fail('Job did not reach a terminal state');
}

test('gateway enforces same origin, authorization, idempotency, durable budget, cancellation and timeout', async t => {
  const root = fileURLToPath(new URL('../test-results/', import.meta.url));
  await mkdir(root,{recursive:true});
  const directory = await mkdtemp(join(root,'zeno-gateway-'));
  t.after(() => rm(directory,{force:true,recursive:true}));
  let calls = 0;
  const upstream = async (_url, options) => {
    calls++;
    if (calls > 1) {
      return new Promise((resolve,reject) => options.signal.addEventListener('abort',()=>reject(Error('aborted')),{once:true}));
    }
    return Response.json({data:[{b64_json:png.toString('base64')}]},{headers:{'x-tt-logid':'fixture-id'}});
  };
  const gateway = createGateway({directory,env,upstream,timeoutMs:100});
  assert.equal((await request(gateway,'GET','/api/models',undefined,{origin:'https://external.invalid'})).status,403);
  const registry = (await request(gateway,'GET','/api/models')).body;
  assert.equal(registry.find(m=>m.id==='seedream').remaining,3);
  assert.equal(JSON.stringify(registry).includes(env.ARK_API_KEY),false);
  assert.equal((await request(gateway,'POST','/api/jobs',{...base,approved:false})).status,403);
  assert.equal((await request(gateway,'POST','/api/assets',png)).status,201);
  const submitted = await Promise.all([request(gateway,'POST','/api/jobs',base),request(gateway,'POST','/api/jobs',base)]);
  assert.deepEqual(submitted.map(r=>r.status),[202,202]);
  assert.equal((await request(gateway,'POST','/api/jobs',{...base,prompt:'Different'})).status,409);
  const done = await waitJob(gateway,base.id);
  assert.equal(done.status,'success');
  assert.equal(done.providerRequestId,'fixture-id');
  assert.equal(done.billing.actual,null);
  assert.equal(done.billing.estimated,.12);
  assert.equal(calls,1);
  assert.deepEqual((await request(gateway,'GET','/api/jobs/'+base.id+'/result')).body,png);
  const cancel = {...base,id:'req_cancel-job'};
  await request(gateway,'POST','/api/jobs',cancel);
  await request(gateway,'POST','/api/jobs/'+cancel.id+'/cancel',{});
  assert.equal((await waitJob(gateway,cancel.id)).status,'cancelled');
  const timeout = {...base,id:'req_timeout-job'};
  await request(gateway,'POST','/api/jobs',timeout);
  assert.match((await waitJob(gateway,timeout.id)).error,/超时/);
  await gateway.close();
  const reopened = createGateway({directory,env,upstream});
  assert.equal((await request(reopened,'POST','/api/jobs',{...base,id:'req_budget-job'})).status,429);
  assert.equal((await request(reopened,'GET','/api/jobs/'+base.id)).body.status,'success');
  assert.equal(calls,3);
});

test('single-model acceptance mode blocks other externally configured models', async t => {
  const root = fileURLToPath(new URL('../test-results/', import.meta.url));
  await mkdir(root,{recursive:true});
  const directory = await mkdtemp(join(root,'zeno-model-gate-'));
  t.after(() => rm(directory,{force:true,recursive:true}));
  const gateway = createGateway({directory,env:{...env,ZENO_MAX_PAID_CALLS:'2',ZENO_ONLY_MODEL:'seedream-4'},
    upstream:async () => assert.fail('Out-of-scope request reached upstream')});
  const registry = (await request(gateway,'GET','/api/models')).body;
  assert.deepEqual(registry.filter(m=>m.ready).map(m=>m.id),['mock','seedream-4']);
  assert.equal(registry.find(m=>m.id==='seedream-4').remaining,2);
  assert.equal((await request(gateway,'POST','/api/jobs',base)).status,503);
});

test('model ceilings independently reserve and recover authorized calls', async t => {
  const root = fileURLToPath(new URL('../test-results/', import.meta.url));
  await mkdir(root,{recursive:true});
  const directory = await mkdtemp(join(root,'zeno-model-limits-'));
  t.after(() => rm(directory,{force:true,recursive:true}));
  const limitedEnv = {...env,ZENO_MODEL_CALL_LIMITS:'{"seedream":1,"seedream-4":2}'};
  const upstream = async () => Response.json({data:[{b64_json:png.toString('base64')}]});
  const gateway = createGateway({directory,env:limitedEnv,upstream});
  assert.throws(() => createGateway({directory,env:{...env,ZENO_MODEL_CALL_LIMITS:'{"missing":1}'}}),
    /ZENO_MODEL_CALL_LIMITS/);
  const registry = (await request(gateway,'GET','/api/models')).body;
  assert.deepEqual(registry.filter(m=>m.ready&&m.id!=='mock').map(m=>[m.id,m.remaining]).sort(),
    [['seedream',1],['seedream-4',2]]);
  const concurrent = await Promise.all([
    request(gateway,'POST','/api/jobs',base),
    request(gateway,'POST','/api/jobs',{...base,id:'req_other-flash'}),
  ]);
  assert.deepEqual(concurrent.map(r=>r.status).sort(),[202,429]);
  const flash = concurrent.find(r=>r.status===202).body;
  assert.equal((await waitJob(gateway,flash.id)).status,'success');
  await gateway.close();
  const reopened = createGateway({directory,env:limitedEnv,upstream});
  assert.equal((await request(reopened,'POST','/api/jobs',{...base,id:'req_reopened-flash'})).status,429);
  for (const id of ['req_seedream-four-one','req_seedream-four-two']) {
    assert.equal((await request(reopened,'POST','/api/jobs',{...base,id,model:'seedream-4'})).status,202);
    assert.equal((await waitJob(reopened,id)).status,'success');
  }
  const finalRegistry = (await request(reopened,'GET','/api/models')).body;
  assert.ok(finalRegistry.filter(m=>m.ready&&m.id!=='mock').every(m=>m.remaining===0));
});

test('one operation plan preserves binding text and rejects unsupported scope before submission', () => {
  const source={id:'source',kind:'image',title:'Image',pixelWidth:320,pixelHeight:90};
  const model={id:'fixture-image',operations:['image.edit','image.generate'],references:3,mask:'system'};
  const annotation={type:'brush',points:[[.2,.5],[.4,.5]],width:.045,intent:'细'.repeat(160),referenceIds:['reference']};
  const request={...base,model:model.id,operation:'image.edit',sourceId:source.id,context:[source],
    annotations:[annotation],referenceIds:['reference']};
  const plan=buildOperationPlan(request,model,source);
  assert.equal(plan.error,null);
  const bindings=plan.request.plan.bindings;
  assert.equal(bindings[0].intent,annotation.intent);
  assert.deepEqual(bindings[0].referenceSlots,[2]);
  assert.equal(plan.providerPrompt,providerPrompt({...plan.request,bindings}));
  assert.match(plan.providerPrompt,new RegExp(annotation.intent+'，参考图 2'));
  assert.ok(bindings[0].region[3]>0,'brush bounds must include actual coverage');
  assert.match(buildOperationPlan({...request,annotations:Array(21).fill(annotation)},model,source).error,/20 条/);
  assert.match(buildOperationPlan({...request,referenceIds:[]},model,source).error,/引用缺失/);
  assert.match(buildOperationPlan({...request,annotations:[annotation,{...annotation,intent:'冲突'}]},model,source).error,/重叠/);
  const longContext=Array.from({length:4},()=>({kind:'note',title:'Note',text:'写'.repeat(1900)}));
  assert.match(buildOperationPlan({...request,context:longContext},model,source).error,/7,500/);
  assert.equal(resolveOperation('auto',model.id,source),'image.edit');
  assert.equal(resolveOperation('image.generate',model.id,source),'image.generate');
  assert.match(buildOperationPlan({...request,annotations:[]},model,source).error,/明确切换/);
});

test('full-image outpaint keeps precise local masks and a compact recomputable provider plan', () => {
  const source={id:'source',kind:'image',title:'Poster',pixelWidth:1600,pixelHeight:720};
  const model={id:'fixture-image',operations:['image.edit'],references:0};
  const strip={type:'rect',role:'edit',x:.8,y:0,w:.2,h:1,intent:'延续原图'};
  const paths=Array.from({length:24},(_,i)=>[{x:.3,y:.1+i*.02},{x:.85,y:.1+i*.02}]);
  const local=[strip,...sketchEditAreas(paths,strip,1600,720)];
  assert.equal(local.length,25);
  assert.equal(sketchEditAreas([[{x:.9,y:.6}]],strip,1600,720).length,0);
  const request={...base,model:model.id,operation:'image.edit',sourceId:source.id,context:[source],
    annotations:local,referenceIds:[]};
  const plan=buildOperationPlan(request,model,source);
  const wire=providerAnnotations(local,1600,720);
  const gateway=buildOperationPlan({...request,annotations:wire},model,source);
  assert.equal(plan.error,null);
  assert.equal(gateway.error,null);
  assert.equal(wire.length,2);
  assert.equal(plan.request.annotations.length,25);
  assert.deepEqual(plan.request.plan,gateway.request.plan);
  assert.ok(wire[1].x<.3 && wire[1].x+wire[1].w>.85);
});

test('outpaint closes small freehand gaps on the sail and hull while keeping open strokes narrow', () => {
  const width=1600, height=720, strip={x:.8,y:0,w:.2,h:1};
  const masksFor = coords => {
    const path = coords.map(([x,y])=>({x:x/width,y:y/height}));
    return sketchEditAreas([path],strip,width,height);
  };
  const sail=[[1348,130],[1175,360],[1520,308],[1362,140]];
  const hull=[[1366,530],[1120,574],[1200,667],[1560,610],[1541,492],[1339,543]];
  for (const outline of [sail,hull]) {
    const masks=masksFor(outline);
    assert.deepEqual(masks.map(area=>area.type),['brush','lasso']);
    assert.deepEqual(masks[1].points,outline.map(([x,y])=>[x/width,y/height]));
  }
  for (const open of [
    [[1300,200],[1250,220],[1100,300],[1340,240]], // open angle
    [[1300,200],[1200,300],[1100,400],[1308,209]], // retraced line
    [[1300,200],[1100,200],[1100,220],[1300,220]], // narrow U
  ]) assert.deepEqual(masksFor(open).map(area=>area.type),['brush']);
});
