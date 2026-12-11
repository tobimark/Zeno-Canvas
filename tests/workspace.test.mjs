import test from 'node:test';
import assert from 'node:assert/strict';
import {DatabaseSync} from 'node:sqlite';
import {join} from 'node:path';
import {copyFileSync,readFileSync,writeFileSync,mkdirSync} from 'node:fs';
import {Workspace,verifyFile} from '../backend/workspace.mjs';
import {workspaceService} from '../backend/workspace-service.mjs';
import {temporary} from './provider-fixture.mjs';

const project=(id,name=id)=>({id,name,version:1,objects:[],versions:{},jobs:[]});
async function open(t){
 let store;
 t.after(()=>store?.close());
 const directory=await temporary(t,'zeno-workspace');
 store=new Workspace(directory);
 return store;
}

test('migration receipts preserve distinct heads, checkpoints and media on an ID collision',async t=>{
 const w=await open(t);
 const hash=w.put(Buffer.from('frame'));
 const media={fps:15,frames:[{hash,type:'image/png',name:'frame.png'}],videos:[]};
 const migrate=name=>w.migrate({id:'same',records:[
  {kind:'project',revision:4,document:project('same','before')},
  {kind:'project',revision:5,document:project('same',name)},
  {kind:'media',revision:2,document:media}]});
 const original=migrate('first'),other=migrate('second');
 assert.notEqual(original.id,other.id);
 assert.deepEqual({...migrate('second')},other);
 assert.equal(w.head('project',other.id,1).revision,4);
 assert.equal(w.head('media',other.id).document.frames[0].hash,hash);
 assert.equal(w.verify().revisions,6);
 const update={kind:'project',document:project('same','updated'),id:'same',expectedRevision:5};
 const receipt=w.save(update);
 assert.equal(receipt.revision,6);
 assert.deepEqual(w.save(update),JSON.parse(JSON.stringify(receipt)));
 assert.equal(w.stats().revisions,7);
 const conflict=w.save({...update,document:project('same','fork')});
 assert.equal(conflict.conflict,true);
 assert.deepEqual(w.head('media',conflict.id).document,media);
});

test('missing media rolls back the canvas, staged repair rolls back with a failed save, GC respects every revision',async t=>{
 const w=await open(t);
 const input={kind:'project',id:'p',expectedRevision:0,document:project('p')};
 const sequence=hash=>({fps:10,frames:[{hash,type:'image/png',name:'a'}],videos:[]});
 assert.throws(()=>w.save({...input,media:sequence('0'.repeat(64))}));
 assert.equal(w.head('project','p'),null);
 const original=Buffer.from('fixture'),hash=w.put(original);
 w.save({...input,media:sequence(hash)});
 w.run('UPDATE assets SET bytes=? WHERE hash=?',Buffer.from('damaged'),hash);
 w.put(original,hash,true);
 assert.throws(()=>w.transaction(()=>{
  w.append('media','p',2,sequence(hash),true);
  throw Error('abort');
 }));
 assert.throws(()=>w.verify());
 w.transaction(()=>w.append('media','p',2,sequence(hash),true));
 w.append('media','p',3,{frames:[],videos:[],fps:12});
 const orphan=w.put(Buffer.from('abandoned'));
 assert.equal(w.collect(),0);
 w.run('UPDATE assets SET created=0');
 assert.equal(w.collect(),1);
 assert.throws(()=>w.bytes(orphan));
 assert.deepEqual(w.bytes(hash),original);
});

test('legacy gateway with a missing result retries from an intact source without partial publication',async t=>{
 const w=await open(t);
 const source=join(w.directory,'legacy');
 mkdirSync(source);
 writeFileSync(join(source,'providers.enc'),'encrypted-test-envelope');
 writeFileSync(join(source,'req_workspace01.json'),JSON.stringify({id:'req_workspace01',status:'success',result:{type:'image'}}));
 assert.throws(()=>w.importGateway(source));
 assert.equal(w.ciphertext(),undefined);
 assert.equal(w.stats().jobs,0);
 writeFileSync(join(source,'req_workspace01.image'),Buffer.from('outer bytes'));
 w.importGateway(source);
 w.importGateway(source);
 assert.equal(w.stats().jobs,1);
 assert.equal(w.ciphertext(),readFileSync(join(source,'providers.enc'),'utf8'));
 assert.equal(w.result('req_workspace01').toString(),'outer bytes');
});

test('SQLite v1 upgrade takes a readable pre-upgrade backup and rejects unknown future schema without mutating it',async t=>{
 const root=await temporary(t,'zeno-upgrade');
 const file=join(root,'workspace.sqlite');
 const old=new Workspace(root);
 old.save({kind:'project',id:'id',document:project('id'),expectedRevision:0});
 old.db.exec('DROP TABLE writes; PRAGMA user_version=1');
 old.close();
 const upgraded=new Workspace(root);
 assert.equal(upgraded.get('PRAGMA user_version').user_version,2);
 const previous=join(root,'backups',upgraded.backups()[0]);
 assert.equal(verifyFile(previous).projects,1);
 const rollback=new DatabaseSync(previous,{readOnly:true});
 assert.equal(rollback.prepare('PRAGMA user_version').get().user_version,1);
 rollback.close();
 upgraded.db.exec('PRAGMA user_version=99');
 upgraded.close();
 assert.throws(()=>new Workspace(root),/版本/);
 const future=new DatabaseSync(file,{readOnly:true});
 assert.equal(future.prepare('PRAGMA user_version').get().user_version,99);
 future.close();
});

test('invalid backups, public destinations and abandoned restore targets preserve the current workspace',async t=>{
 const root=await temporary(t,'zeno-restore');
 let service=workspaceService(root);
 const w=await service.open();
 const read=value=>async()=>Buffer.from(JSON.stringify(value));
 const configure=data=>service.handle('configure','POST',null,read(data));
 const source=w.backup();
 const invalid=join(root,'invalid.sqlite');
 copyFileSync(source,invalid);
 const db=new DatabaseSync(invalid);
 db.exec('CREATE TABLE unrelated(a)');
 db.close();
 await assert.rejects(configure({source:invalid}));
 await assert.rejects(configure({directory:join(process.cwd(),'src','private-data')}));
 const target=join(root,'nonempty');
 await configure({directory:target,source});
 mkdirSync(target);
 writeFileSync(join(target,'keep.txt'),'keep');
 await service.close();
 service=workspaceService(root);
 const result=await service.open();
 assert.equal(result.directory,w.directory);
 assert.equal(readFileSync(join(target,'keep.txt'),'utf8'),'keep');
 await service.close();
});
