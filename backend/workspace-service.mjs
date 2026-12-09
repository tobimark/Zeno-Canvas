import {mkdirSync,existsSync,readFileSync,readdirSync,copyFileSync,realpathSync,constants} from 'node:fs';
import {basename,dirname,isAbsolute,join,relative,resolve,sep} from 'node:path';
import {randomUUID} from 'node:crypto';
import {Workspace,verifyFile} from './workspace.mjs';
import {atomicPrivate,restrictWindowsFile} from './provider-store.mjs';
import {acquireGatewayWriter} from './gateway-writer.mjs';

const publicRoots=['src','assets'].map(name=>realpathSync(new URL('../'+name+'/',import.meta.url)));
function localDirectory(path){
 let parent=resolve(path);
 const tail=[];
 while(!existsSync(parent)){
  const next=dirname(parent);
  if(next===parent)throw Error('数据目录所在磁盘不可用');
  tail.unshift(basename(parent));parent=next;
 }
 const directory=join(realpathSync(parent),...tail);
 for(const root of publicRoots){
  const suffix=relative(root,directory);
  if(!suffix||(!isAbsolute(suffix)&&suffix!=='..'&&!suffix.startsWith('..'+sep)))throw Error('数据目录不能位于公开资源中');
 }
 return directory;
}
export function workspaceService(home,legacy){
 home=localDirectory(home);
 const pointer=join(home,'location.json');
 let workspace,release,timer,opening,settings={};
 async function open(){
  if(opening)return opening;
  return opening=(async()=>{
   mkdirSync(home,{recursive:true});
   settings=existsSync(pointer)?JSON.parse(readFileSync(pointer,'utf8')):{directory:join(home,'data')};
   settings.directory=localDirectory(settings.directory);
   if(existsSync(pointer)&&!existsSync(join(settings.directory,'workspace.sqlite')))throw Error('已配置的数据目录无法读取，请重新连接磁盘');
   release=await acquireGatewayWriter(settings.directory);
   if(process.platform==='win32')await restrictWindowsFile(settings.directory,true);
   workspace=new Workspace(settings.directory);
   if(legacy&&!workspace.setting('legacy-gateway')&&existsSync(legacy)){
    const unlock=resolve(legacy)===resolve(home)?async()=>{}:await acquireGatewayWriter(legacy);
    try{workspace.importGateway(legacy);}finally{await unlock();}
   }
   if(!existsSync(pointer))await atomicPrivate(pointer,JSON.stringify(settings));
   if(settings.pending){
    try{
    const target=localDirectory(settings.pending.directory);
    const source=settings.pending.source||workspace.backup();
    verifyFile(source);
    mkdirSync(target,{recursive:true,mode:0o700});
    if(readdirSync(target).length)throw Error('目标目录必须为空，原工作空间已保留');
    const unlock=await acquireGatewayWriter(target);
    try{
     if(process.platform==='win32')await restrictWindowsFile(target,true);
     copyFileSync(source,join(target,'workspace.sqlite'),constants.COPYFILE_EXCL);
     verifyFile(join(target,'workspace.sqlite'));
     const next=new Workspace(target);
     if(settings.pending.source)next.configure('epoch',randomUUID());
     next.configure('legacy-gateway','1');
     try{await atomicPrivate(pointer,JSON.stringify({directory:target}));}catch(e){next.close();throw e;}
     workspace.close();workspace=next;
     await release();release=unlock;
     settings={directory:target};
    }catch(error){await unlock();throw error;}
    }catch{
     settings={directory:workspace.directory,switchError:'切换失败，已打开原工作空间。请检查备份、目录和可用空间。'};
     await atomicPrivate(pointer,JSON.stringify(settings));
    }
   }
   let changes=-1;
   function autoBackup(){
    try{
     const total=workspace.get('SELECT total_changes() n').n;
     if(total!==changes){workspace.backup(true);changes=total;}
     service.backupError=null;
    }catch{service.backupError='自动备份失败，请检查可用空间并重试';}
   }
   autoBackup();
   timer=setInterval(autoBackup,3600_000);timer.unref();
   return workspace;
  })();
 }
 const service={open, resource(path){
   if(!workspace||!/^assets\/[a-z\d._-]+\.(svg|png|jpe?g|webp)$/i.test(path))return;
   const record=workspace.get('SELECT hash FROM resources WHERE path=?',path);
   if(record)return workspace.bytes(record.hash);
  }, async close(){await opening?.catch(()=>{});clearInterval(timer);workspace?.close();await release?.();},
  async handle(path,method,query,read){
   const w=await open();
   const data=()=>read('application/json',36*1024**2).then(b=>JSON.parse(b));
   if(path==='stats'&&method==='GET')return {...w.stats(),backups:w.backups(),pending:settings.pending,backupError:service.backupError||settings.switchError};
   if(path==='check'&&method==='POST')return w.verify();
   if(path==='collect'&&method==='POST')return {removed:w.collect()};
   if(path==='backup'&&method==='POST')return {file:w.backup()};
   if(path==='configure'&&method==='POST'){
    const {directory,source}=await data();
    const target=source&&!directory?join(home,'restored-'+randomUUID()):directory;
    if(typeof target!=='string'||!isAbsolute(target)||resolve(target)===resolve(w.directory)||
      (existsSync(target)&&readdirSync(target).length))throw Error('请选择新的空目录');
    if(source){if(!isAbsolute(source)||resolve(source)===resolve(w.file))throw Error('请选择独立备份文件');verifyFile(source);}
    const next={directory:w.directory,pending:{directory:localDirectory(target),source}};
    await atomicPrivate(pointer,JSON.stringify(next));settings=next;
    return {pending:settings.pending};
   }
   if(path==='outputs'&&method==='GET')return w.outputs();
   if(path==='projects'&&method==='GET')return {projects:w.list(),active:w.setting('active')};
   if(path==='active'&&method==='POST'){
    const {id}=await data();if(!w.head('project',id))throw Error('项目不存在');w.configure('active',id);return {};
   }
   if(path==='entry'&&method==='GET')return w.head(query.get('kind'),query.get('id'),query.get('previous')==='1'?1:0);
   if(path==='save'&&method==='POST')return w.save(await data());
   if(path==='migrate'&&method==='POST')return w.migrate(await data());
   const hash=path.match(/^asset\/([0-9a-f]{64})$/)?.[1];
   if(hash&&method==='PUT'){w.put(await read('application/octet-stream',193*1024**2),hash,true);return {hash};}
   if(hash&&method==='GET')return w.bytes(hash);
   throw Object.assign(Error('未知存储操作'),{status:404});
  }};
 return service;
}
