import test from 'node:test';
import assert from 'node:assert/strict';
import {demoProject,makeHistory,MAX_OBJECTS,validateProject} from '../src/model.js';
import {applyAreas,beginRevision,branchFromRevision,hasInheritedEdit,inheritedAreas} from '../src/edit-session.js';
import {materializeResult,pendingResult,requiredObjectSlots,upsertJob,validPendingResult} from '../src/job-state.js';
import {proposeDocument} from '../src/document-edits.js';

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
