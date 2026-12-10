import test from 'node:test';
import assert from 'node:assert/strict';
import {demoProject,makeHistory,MAX_OBJECTS,validateProject} from '../src/model.js';
import {applyAreas,beginRevision,branchFromRevision,hasInheritedEdit,inheritedAreas} from '../src/edit-session.js';
import {materializeResult,pendingResult,requiredObjectSlots,upsertJob,validPendingResult} from '../src/job-state.js';
import {proposeDocument} from '../src/document-edits.js';
import {buildRequest,MODELS} from '../src/providers.js';
import {buildOperationPlan} from '../src/operation.js';

const shape=(id,role='edit')=>({id,role,type:'rect',x:.1,y:.1,w:.2,h:.3});
const formal=(document,mutate)=>proposeDocument(document,mutate,candidate=>validateProject(candidate,{copy:false}));

test('rejected proposals never mutate the published document or advance undo',()=>{
 const original=demoProject();
 const previous=structuredClone(original);
 const history=makeHistory(original);
 assert.throws(()=>formal(original,draft=>{
  draft.settings.creativeContext='distinct';
  draft.objects=Array.from({length:MAX_OBJECTS+1},(_,i)=>({id:String(i),kind:'rect',x:0,y:0,w:1,h:1}));
 }),/达到项目上限/);
 assert.deepEqual(original,previous);
 assert.equal(history.canUndo,false);
 const accepted=formal(original,draft=>{draft.name='正式编辑';});
 history.commit(accepted.document);
 assert.throws(()=>history.undo(()=>{throw Error('invalid while publishing');}),/invalid/);
 assert.equal(history.current.name,'正式编辑');
 assert.equal(history.canRedo,false);
 assert.equal(history.undo().name,original.name);
 assert.equal(history.redo().name,'正式编辑');
});

test('revision drafts, optional historical context and region intent have independent lifetimes',()=>{
 const project=demoProject();
 const source=project.objects.find(object=>object.id==='source');
 project.settings.creativeContext='当前约束';
 source.annotations=[{...shape('new'),referenceIds:['ref1']},shape('protect','protect')];
 const baseline=structuredClone(project);
 const request={sourceId:source.id,annotations:[shape('old')],creativeContext:'旧约束'};
 const draft=beginRevision(project,request,{workspace:{prompt:'当前提示'},selection:[source.id]});
 applyAreas(draft.source,{operation:'append',area:shape('draft-only')});
 assert.deepEqual(project,baseline);
 assert.equal(request.annotations.length,1);
 const independent=branchFromRevision(draft,{x:4,y:5});
 assert.equal(independent.revisionContext,undefined);
 draft.useHistoricalContext=true;
 const pinned=branchFromRevision(draft,{x:4,y:5});
 assert.equal(pinned.revisionContext,'旧约束');
 assert.equal(pinned.restoredFrom,source.id);
 assert.notEqual(pinned.id,source.id);
 assert.deepEqual(project,baseline);
});

test('outpaint revisions freeze modal and canvas strokes, preserve edited masks and rebuild virtual references',()=>{
 const project=demoProject();
 const source=project.objects.find(object=>object.id==='source');
 const strip={...shape('strip'),x:.8,y:0,w:.2,h:1};
 const drawn=[{x:.2,y:.2},{x:.85,y:.85}];
 source.outpaintAreaId='strip';
 source.outpaintSketchPaths=[drawn];
 source.annotations=[strip,shape('modal-mask')];
 const mark={id:'canvas-stroke',kind:'stroke',x:source.x+source.w*.5,y:source.y+source.h*.3,
  w:12,h:13,points:[[0,0],[1,1]]};
 project.objects.push(mark);
 const model=MODELS.find(item=>item.id==='seedream-4');
 const requestFor=(image,canvasObjects)=>buildRequest({mode:'image.edit',model:model.id,prompt:'画一艘船',
  objects:[image],canvasObjects,sourceId:image.id,explicit:true});
 const history=buildOperationPlan(requestFor(source,project.objects),model,source).request;
 assert.ok(history.canvasGuide.count>=2);
 assert.ok(history.outpaintGuideReference);
 const snapshot=structuredClone(history);
 mark.x+=2000;
 const draft=beginRevision(project,history,{});
 assert.deepEqual(draft.request.referenceIds,[]);
 assert.deepEqual(draft.request.context.map(o=>o.id),[source.id]);
 assert.deepEqual(requestFor(draft.source,[draft.source]).canvasGuide.paths,history.canvasGuide.paths);
 const editableIds=history.annotations.map(a=>a.id);
 assert.deepEqual(draft.source.annotations.map(a=>a.id),editableIds);
 applyAreas(draft.source,{operation:'remove',id:'modal-mask'});
 const branch=branchFromRevision(draft,{x:-5000,y:-800});
 let rebuilt=requestFor(branch,[...project.objects,branch]);
 assert.deepEqual(rebuilt.canvasGuide,history.canvasGuide);
 assert.deepEqual(rebuilt.annotations.map(a=>a.id),editableIds.filter(id=>id!=='modal-mask'));
 const retry=buildOperationPlan(rebuilt,model,branch);
 assert.equal(retry.error,null);
 assert.notEqual(retry.request.outpaintGuideReference,history.outpaintGuideReference);
 // Delete the original strip, leaving only a hand-edited local region.
 applyAreas(branch,{operation:'clear'});
 applyAreas(branch,{operation:'append',area:shape('smaller-mask')});
 rebuilt=requestFor(branch,[branch]);
 assert.deepEqual(rebuilt.annotations.map(a=>a.id),['smaller-mask']);
 assert.deepEqual(rebuilt.canvasGuide.paths,history.canvasGuide.paths);
 assert.equal(buildOperationPlan(rebuilt,model,branch).error,null);
 const next=beginRevision({...project,objects:[branch]},rebuilt,{});
 assert.deepEqual(next.source.outpaintSketchPaths,history.canvasGuide.paths);
 applyAreas(branch,{operation:'clear'});
 assert.match(buildOperationPlan(requestFor(branch,[branch]),model,branch).error,/绘制编辑区/);
 assert.deepEqual(history,snapshot);
});

test('legacy outpaint revisions keep strip-relative ink and single-image delivery after relocation',()=>{
 const project=demoProject();
 const image=project.objects.find(object=>object.id==='source');
 const strip={...shape('strip'),x:.75,y:0,w:.25,h:1};
 const path=[{x:0,y:.25},{x:.5,y:.75}];
 const request={sourceId:image.id,annotations:[strip],canvasGuide:{regionId:'strip',legacyFill:true,paths:[path],count:1}};
 const branch=branchFromRevision(beginRevision(project,request,{}),{x:3000,y:5000});
 const document={...project,objects:[branch]};
 assert.doesNotThrow(()=>validateProject(document));
 const snapshot=structuredClone(branch.outpaintGuideHistory);
 for(const change of [{count:2},{clipCount:-1},{clipCount:2},{separate:1},{legacyFill:'true'},
  {region:{...snapshot.region,id:'missing'}},{region:{...snapshot.region,x:1}}]){
  branch.outpaintGuideHistory={...snapshot,...change};
  assert.throws(()=>validateProject(document),/无效历史扩画草图/);
 }
 branch.outpaintGuideHistory=snapshot;
 const rebuilt=buildRequest({mode:'image.edit',model:'seedream-4',prompt:'延续',objects:[branch],canvasObjects:[branch],sourceId:branch.id});
 assert.deepEqual(rebuilt.canvasGuide.paths,[[{x:.75,y:.25},{x:.875,y:.75}]]);
 assert.deepEqual(rebuilt.annotations.map(area=>area.id),['strip']);
 assert.equal(rebuilt.canvasGuide.clipCount,1);
 assert.equal(rebuilt.canvasGuide.legacyFill,true);
 assert.equal(rebuilt.canvasGuide.separate,undefined);
 assert.equal(buildOperationPlan(rebuilt,MODELS.find(item=>item.id==='seedream-4'),branch).request.outpaintGuideReference,undefined);
});

test('systematic region operations retain approved metadata and protection after append and inherited replacement',()=>{
 const existing=inheritedAreas([shape('keep'),shape('replace'),shape('protect','protect')]);
 const image={annotations:existing};
 assert.ok(hasInheritedEdit(image));
 applyAreas(image,{operation:'update',id:'keep',area:{...shape('keep'),intent:'approved',referenceIds:['ref1']}});
 applyAreas(image,{operation:'append',area:shape('additional')});
 assert.deepEqual(image.annotations.map(x=>x.id),['keep','replace','protect','additional']);
 applyAreas(image,{operation:'replace-inherited',area:shape('new')});
 assert.deepEqual(image.annotations.map(x=>x.id),['keep','protect','additional','new']);
 assert.deepEqual(image.annotations[0].referenceIds,['ref1']);
 assert.equal(image.annotations[0].intent,'approved');
 assert.ok(image.annotations.some(area=>area.role==='protect'));
 assert.equal(hasInheritedEdit(image),false);
 assert.equal(existing[0].inherited,true);
});

test('pending results preserve an independent job, reject invalid output and count every placed node',()=>{
 const project=demoProject();
 const request={id:'req-integrity',operation:'diagram',prompt:'diagram'};
 const output=pendingResult({type:'nodes',title:'Nodes',nodes:[{kind:'text',text:'node'},{kind:'ellipse',text:'end'}]},request);
 assert.equal(requiredObjectSlots(output),3);
 assert.deepEqual(materializeResult(output).nodes,output.nodes);
 const job={id:'journal',request,status:'ready',output};
 const saved=formal(project,draft=>upsertJob(draft,job)).document;
 assert.equal(saved.objects.length,project.objects.length);
 assert.equal(saved.jobs[0].status,'ready');
 assert.notEqual(saved.jobs[0].output,output);
 assert.equal(validPendingResult({...output,nodes:[{kind:'script',text:'invalid'}]}),false);
 assert.throws(()=>formal(saved,draft=>{draft.jobs[0].output=null;}),/待放置的任务结果损坏/);
 const placed=formal(saved,draft=>upsertJob(draft,{id:job.id,request,status:'success',resultId:'visible'})).document;
 assert.equal(placed.jobs.length,1);
 assert.equal(placed.jobs[0].output,undefined);
 assert.equal(saved.jobs[0].status,'ready');
});
