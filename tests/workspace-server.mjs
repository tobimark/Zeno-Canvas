import {createZenoServer} from '../server.mjs';
import {Workspace} from '../backend/workspace.mjs';
import {existsSync,readFileSync,writeFileSync} from 'node:fs';
import {join,resolve,sep} from 'node:path';

// Fault injection exists only in this test process, guarded by a disposable fixture marker.
const home=resolve(process.argv[2]);
if(!home.startsWith(resolve('test-results')+sep)||!existsSync(join(home,'fault-fixture')))throw Error('Missing disposable workspace marker');
const insert=Workspace.prototype.append;
Workspace.prototype.append=function(...args){
 const control=join(home,'fault.txt');
 const fault=existsSync(control)?readFileSync(control,'utf8'):'';
 if(fault==='full'){
  const pages=this.get('PRAGMA page_count').page_count;
  this.db.exec('PRAGMA max_page_count='+pages);
  try{this.put(Buffer.alloc(2*1024**2,42));}
  catch(error){
   if(error.errcode===13)writeFileSync(join(home,'sqlite-full.observed'),'SQLITE_FULL');
   throw error;
  }
 }
 insert.apply(this,args);
 if(fault==='crash')process.kill(process.pid,'SIGKILL');
};
createZenoServer({directory:home,env:{ZENO_MAX_PAID_CALLS:'0'}}).listen(Number(process.argv[3]),'127.0.0.1');
