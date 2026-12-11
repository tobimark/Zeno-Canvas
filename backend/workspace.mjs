import {DatabaseSync} from 'node:sqlite';
import {createHash, randomUUID} from 'node:crypto';
import {mkdirSync, existsSync, readdirSync, readFileSync, renameSync, unlinkSync, statSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';
import {projectImages, assetKeyPattern} from '../src/assets.js';
import {validateProject} from '../src/model.js';

const digest = value => createHash('sha256').update(value).digest('hex');
const appId = 0x5a454e4f;
const schema = `
CREATE TABLE assets(hash TEXT PRIMARY KEY, bytes BLOB NOT NULL, created INTEGER NOT NULL) STRICT;
CREATE TABLE resources(path TEXT PRIMARY KEY,hash TEXT NOT NULL REFERENCES assets(hash)) STRICT;
CREATE TABLE repairs(hash TEXT PRIMARY KEY REFERENCES assets(hash), bytes BLOB NOT NULL) STRICT;
CREATE TABLE revisions(kind TEXT NOT NULL, id TEXT NOT NULL, rev INTEGER NOT NULL, doc TEXT NOT NULL, checksum TEXT NOT NULL,
 PRIMARY KEY(kind,id,rev)) STRICT;
CREATE TABLE refs(kind TEXT, id TEXT, rev INTEGER, hash TEXT REFERENCES assets(hash),
 PRIMARY KEY(kind,id,rev,hash), FOREIGN KEY(kind,id,rev) REFERENCES revisions ON DELETE CASCADE) STRICT;
CREATE INDEX refs_by_hash ON refs(hash);
CREATE TABLE settings(name TEXT PRIMARY KEY,value TEXT NOT NULL) STRICT;
CREATE TABLE imports(signature TEXT PRIMARY KEY,id TEXT NOT NULL) STRICT;
CREATE TABLE ledger(kind TEXT,id TEXT,doc TEXT NOT NULL,result TEXT REFERENCES assets(hash),checksum TEXT NOT NULL,PRIMARY KEY(kind,id)) STRICT;
CREATE TABLE recovered(name TEXT PRIMARY KEY,hash TEXT NOT NULL REFERENCES assets(hash)) STRICT;
CREATE TABLE inputs(id TEXT,hash TEXT REFERENCES assets(hash),PRIMARY KEY(id,hash)) STRICT;
CREATE TABLE vault(id INTEGER PRIMARY KEY CHECK(id=1),ciphertext TEXT NOT NULL, checksum TEXT NOT NULL) STRICT;
`;
// v2 makes transport retries of a committed save return the original receipt.
const migration2='CREATE TABLE writes(signature TEXT PRIMARY KEY,receipt TEXT NOT NULL) STRICT;';
function ensure(condition, message, status=400) {
 if (!condition) throw Object.assign(Error(message),{status});
}
export function references(kind,doc) {
 if(kind==='project'){
  const copy=structuredClone(doc);
  const keys=[];
  for(const image of projectImages(copy)){
   if(image.assetKey){
    ensure(assetKeyPattern.test(image.assetKey),'无效图片索引');
    keys.push(image.assetKey.split(':')[1]);
    image.src='assets/validated.png';
   }
  }
  validateProject(copy,{recovery:true,copy:false});
  return new Set(keys);
 }
 ensure(kind==='media' && Number.isInteger(doc.fps) && doc.fps>=1 && doc.fps<=30 &&
  Array.isArray(doc.frames) && doc.frames.length<=240 && Array.isArray(doc.videos) && doc.videos.length<=24,'无效媒体序列');
 const files=[...doc.frames,...doc.videos];
 ensure(files.every((f,i)=>typeof f.name==='string' && /^[a-f0-9]{64}$/.test(f.hash) &&
  (i<doc.frames.length ? /^image\/(png|jpeg|gif|webp)$/ : /^video\/(mp4|webm)$/).test(f.type)),'无效媒体素材');
 return new Set(files.map(f=>f.hash));
}
export class Workspace {
 constructor(directory){
  this.directory=directory;
  mkdirSync(directory,{recursive:true,mode:0o700});
  this.file=join(directory,'workspace.sqlite');
  this.db=new DatabaseSync(this.file);
  try{
   this.db.exec('PRAGMA trusted_schema=OFF; PRAGMA foreign_keys=ON; PRAGMA busy_timeout=5000');
   const version=this.get('PRAGMA user_version').user_version;
   if(version===0){
    ensure(!this.get('SELECT name FROM sqlite_master LIMIT 1'),'无法识别的工作空间');
    this.transaction(()=>{
     this.db.exec(schema+migration2+'PRAGMA application_id='+appId+'; PRAGMA user_version=2');
     this.configure('epoch',randomUUID());
    });
   }else{
    this.version();
    if(version===1){
     this.backup();
     this.transaction(()=>this.db.exec(migration2+'PRAGMA user_version=2'));
    }
   }
   this.db.exec('PRAGMA journal_mode=WAL; PRAGMA synchronous=FULL');
  }catch(e){this.db.close();throw e;}
 }
 version(){ensure(this.get('PRAGMA application_id').application_id===appId && [1,2].includes(this.get('PRAGMA user_version').user_version),'不支持的工作空间版本');}
 get(sql,...args){return this.db.prepare(sql).get(...args);}
 all(sql,...args){return this.db.prepare(sql).all(...args);}
 run(sql,...args){return this.db.prepare(sql).run(...args);}
 transaction(fn){
  this.db.exec('BEGIN IMMEDIATE');
  try{const result=fn();this.db.exec('COMMIT');return result;}
  catch(error){
   // SQLITE_FULL may already have rolled back the transaction.
   try{this.db.exec('ROLLBACK');}catch(rollback){
    if(!rollback.message.includes('no transaction is active'))throw rollback;
   }
   throw error;
  }
 }
 setting(name){return this.get('SELECT value FROM settings WHERE name=?',name)?.value;}
 configure(name,value){this.run('INSERT OR REPLACE INTO settings VALUES(?,?)',name,value);}
 put(bytes,hash=digest(bytes),stageRepair=false){
  ensure(bytes.length>0 && hash===digest(bytes),'素材哈希不匹配');
  if(stageRepair && this.get('SELECT 1 FROM assets WHERE hash=? AND bytes!=?',hash,bytes)){
   this.run('INSERT OR REPLACE INTO repairs VALUES(?,?)',hash,bytes);
  }else this.run('INSERT INTO assets VALUES(?,?,?) ON CONFLICT(hash) DO UPDATE SET bytes=excluded.bytes WHERE bytes!=excluded.bytes',hash,bytes,Date.now());
  return hash;
 }
 bytes(hash){
  const row=this.get('SELECT bytes FROM assets WHERE hash=?',hash);
  ensure(row && digest(row.bytes)===hash,'素材丢失或校验失败',409);
  return Buffer.from(row.bytes);
 }
 head(kind,id,offset=0){
  const row=this.get('SELECT rev,doc,checksum FROM revisions WHERE kind=? AND id=? ORDER BY rev DESC LIMIT 1 OFFSET ?',kind,id,offset);
  if(!row)return null;
  ensure(digest(row.doc)===row.checksum,'项目记录校验失败',409);
  return {revision:row.rev,document:JSON.parse(row.doc)};
 }
 append(kind,id,rev,document){
  ensure(typeof id==='string' && id.length>0 && id.length<=512 && Number.isSafeInteger(rev) && rev>=0,'无效项目或版本');
  const hashes=references(kind,document);
  if(kind==='project'){
   for(const path of new Set(projectImages(document).map(image=>image.src).filter(src=>src?.startsWith('assets/')))){
    ensure(/^assets\/[a-z\d._-]+\.(svg|png|jpe?g|webp)$/i.test(path),'无效内置素材路径');
    let hash=this.get('SELECT hash FROM resources WHERE path=?',path)?.hash;
    if(!hash){
     hash=this.put(readFileSync(fileURLToPath(new URL('../'+path,import.meta.url))));
     this.run('INSERT INTO resources VALUES(?,?)',path,hash);
    }
    hashes.add(hash);
   }
  }
  const doc=JSON.stringify(document);
  this.run('INSERT INTO revisions VALUES(?,?,?,?,?)',kind,id,rev,doc,digest(doc));
  for(const hash of hashes){
   const pending=this.get('SELECT bytes FROM repairs WHERE hash=?',hash);
   if(pending){
    this.put(pending.bytes,hash);
    this.run('DELETE FROM repairs WHERE hash=?',hash);
   }
   this.bytes(hash);
   this.run('INSERT INTO refs VALUES(?,?,?,?)',kind,id,rev,hash);
  }
 }
 save({kind,id,expectedRevision,document,activate,media}){
  const signature=digest(JSON.stringify([kind,id,expectedRevision,document,media]));
  return this.transaction(()=>{
   const prior=this.get('SELECT receipt FROM writes WHERE signature=?',signature);
   if(prior)return JSON.parse(prior.receipt);
   const head=this.head(kind,id);
   const conflict=(head?.revision??0)!==expectedRevision;
   ensure(!conflict||kind==='project','其他标签页已修改媒体，请关闭并重新打开',409);
   ensure(kind!=='project'||document.id===id,'项目标识不一致');
   if(conflict){
    media??=this.head('media',id)?.document;
    document.conflictOf=id;
    document.id=id='project_'+randomUUID();
    document.name+=' · 冲突副本';
   }
   const revision=conflict?1:expectedRevision+1;
   this.append(kind,id,revision,document);
   if(media){ensure(kind==='project'&&revision===1,'媒体包需要新项目');this.append('media',id,1,media);}
   if(kind==='project'&&(activate||conflict||!this.setting('active')))this.configure('active',id);
   const receipt={id,revision,conflict,name:document.name,conflictOf:document.conflictOf};
   this.run('INSERT INTO writes VALUES(?,?)',signature,JSON.stringify(receipt));
   return receipt;
  });
 }
 migrate({id,records,active}){
  ensure(Array.isArray(records)&&records.length>0&&records.length<=3,'无效迁移记录');
  const signature=digest(JSON.stringify([id,records]));
  return this.transaction(()=>{
   const previous=this.get('SELECT id FROM imports WHERE signature=?',signature);
   if(previous)return previous;
   const dest=this.head('project',id)||this.head('media',id)?'project_'+randomUUID():id;
   for(const {kind,revision,document} of records){
    if(kind==='project'){ensure(document.id===id,'旧项目标识不一致');document.id=dest;}
    this.append(kind,dest,revision,document);
   }
   this.run('INSERT INTO imports VALUES(?,?)',signature,dest);
   if(active||!this.setting('active'))if(this.head('project',dest))this.configure('active',dest);
   return {id:dest};
  });
 }
 list(){
  return this.all("SELECT id,json_extract(doc,'$.name') name,json_extract(doc,'$.updatedAt') updatedAt,max(rev) revision FROM revisions WHERE kind='project' GROUP BY id ORDER BY updatedAt DESC");
 }
 record(kind,doc,result=null){
  const body=JSON.stringify(doc);
  result??=this.get('SELECT result FROM ledger WHERE kind=? AND id=?',kind,doc.id)?.result??null;
  this.run('INSERT OR REPLACE INTO ledger VALUES(?,?,?,?,?)',kind,doc.id,body,result,digest(body+(result||'')));
 }
 ledger(kind){return this.all('SELECT * FROM ledger WHERE kind=?',kind).map(row=>{
  ensure(row.checksum===digest(row.doc+(row.result||'')),'账本校验失败',409);
  return JSON.parse(row.doc);
 });}
 result(id){return this.bytes(this.get("SELECT result FROM ledger WHERE kind='job' AND id=?",id)?.result??'');}
 ciphertext(){return this.get('SELECT ciphertext FROM vault WHERE id=1')?.ciphertext;}
 setCiphertext(value){this.run('INSERT OR REPLACE INTO vault VALUES(1,?,?)',value,digest(value));}
 importGateway(directory){
  if(this.setting('legacy-gateway')||!existsSync(directory))return;
  this.transaction(()=>{
   const files=readdirSync(directory);
   if(files.includes('providers.enc')){
    const ciphertext=readFileSync(join(directory,'providers.enc'),'utf8');
    ensure(!this.ciphertext()||this.ciphertext()===ciphertext,'已有凭据库与旧目录不同，已保留两份原件',409);
    this.setCiphertext(ciphertext);
   }
   for(const file of files.filter(f=>/^(req_|run_)[a-z0-9-]+\.json$/i.test(f))){
    const run=file.startsWith('run_');
    const doc=JSON.parse(readFileSync(join(directory,file),'utf8'));
    ensure(doc.id===file.slice(run?4:0,-5),'旧账本标识不一致');
    let result=null;
    if(!run&&doc.status==='success'&&['image','video'].includes(doc.result?.type))result=this.put(readFileSync(join(directory,doc.id+'.'+doc.result.type)));
    const kind=run?'run':'job';
    const existing=this.get('SELECT doc,result FROM ledger WHERE kind=? AND id=?',kind,doc.id);
    ensure(!existing||(existing.doc===JSON.stringify(doc)&&existing.result===result),'同 ID 账本内容冲突，旧目录已保留',409);
    this.record(kind,doc,result);
   }
   for(const file of files.filter(f=>/^req_[a-z0-9-]+\.(image|video)$/i.test(f))){
    const hash=this.put(readFileSync(join(directory,file)));
    this.run('INSERT OR IGNORE INTO recovered VALUES(?,?)',file,hash);
   }
   this.configure('legacy-gateway','1');
  });
 }
 outputs(){
  return this.all(`SELECT id||'.'||json_extract(doc,'$.result.type') name,result hash FROM ledger WHERE result IS NOT NULL
   UNION SELECT name,hash FROM recovered ORDER BY name`);
 }
 stats(){return {...this.get('SELECT count(*) assets,coalesce(sum(length(bytes)),0) bytes FROM assets'),projects:this.list().length,
  revisions:this.get('SELECT count(*) n FROM revisions').n,jobs:this.get("SELECT count(*) n FROM ledger WHERE kind='job'").n,directory:this.directory};}
 verify(){
  this.version();
  ensure(this.get('PRAGMA integrity_check').integrity_check==='ok'&&!this.get('PRAGMA foreign_key_check'),'SQLite 完整性检查失败',409);
  for(const {hash} of this.all('SELECT hash FROM assets'))this.bytes(hash);
  for(const row of this.db.prepare('SELECT * FROM revisions').iterate()){
   ensure(row.checksum===digest(row.doc),'修订校验失败',409);
   const document=JSON.parse(row.doc);
   const keys=references(row.kind,document);
   if(row.kind==='project')for(const image of projectImages(document)){
    if(image.src?.startsWith('assets/')){
     const asset=this.get('SELECT hash FROM resources WHERE path=?',image.src);
     ensure(asset,'内置素材缺失',409);keys.add(asset.hash);
    }
   }
   const refs=this.all('SELECT hash FROM refs WHERE kind=? AND id=? AND rev=?',row.kind,row.id,row.rev);
   ensure(keys.size===refs.length&&refs.every(r=>keys.has(r.hash)),'素材引用不完整',409);
  }
  for(const row of this.db.prepare('SELECT * FROM ledger').iterate()){
   const doc=JSON.parse(row.doc);
   ensure(row.checksum===digest(row.doc+(row.result||'')) && row.id===doc.id && (row.kind!=='job'||doc.status!=='success'||!['image','video'].includes(doc.result?.type)||row.result),'账本校验失败',409);
  }
  const vault=this.get('SELECT * FROM vault');
  ensure(!vault||vault.checksum===digest(vault.ciphertext),'加密凭据库校验失败',409);
  return this.stats();
 }
 collect(){
  return this.transaction(()=>{
   this.verify();
   return this.run('DELETE FROM assets WHERE created<? AND hash NOT IN (SELECT hash FROM refs UNION SELECT result FROM ledger WHERE result IS NOT NULL UNION SELECT hash FROM inputs UNION SELECT hash FROM repairs UNION SELECT hash FROM resources UNION SELECT hash FROM recovered)',Date.now()-86400000).changes;
  });
 }
 backup(automatic=false){
  const folder=join(this.directory,'backups');
  mkdirSync(folder,{recursive:true,mode:0o700});
  const name=(automatic?'auto-':'manual-')+new Date().toISOString().replaceAll(':','-')+'-'+randomUUID()+'.sqlite';
  const file=join(folder,name);
  try{
   this.run('VACUUM INTO ?',file+'.partial');
   verifyFile(file+'.partial');
   renameSync(file+'.partial',file);
   if(automatic)for(const old of this.backups().filter(n=>n.startsWith('auto-')).slice(7))unlinkSync(join(folder,old));
  }finally{if(existsSync(file+'.partial'))unlinkSync(file+'.partial');}
  return file;
 }
 backups(){const dir=join(this.directory,'backups');return existsSync(dir)?readdirSync(dir).filter(n=>n.endsWith('.sqlite')).sort().reverse():[];}
 close(){this.db.close();}
}
export function verifyFile(file){
 ensure(statSync(file).isFile(),'备份文件无效');
 for(const suffix of ['-wal','-journal']){
  ensure(!existsSync(file+suffix)||statSync(file+suffix).size===0,'请选择通过备份功能创建的独立快照');
 }
 const reader=Object.create(Workspace.prototype);
 reader.db=new DatabaseSync(file,{readOnly:true});
 try{
  reader.db.exec('PRAGMA trusted_schema=OFF; PRAGMA query_only=ON');
  const template=new DatabaseSync(':memory:');
  try{
   template.exec(schema+(reader.get('PRAGMA user_version').user_version===2?migration2:''));
   const sql='SELECT type,name,sql FROM sqlite_master ORDER BY type,name';
   ensure(JSON.stringify(reader.all(sql))===JSON.stringify(template.prepare(sql).all()),'备份数据库结构无效');
  }finally{template.close();}
  return reader.verify();
 }
 finally{reader.close();}
}
