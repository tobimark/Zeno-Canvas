import {homedir} from 'node:os';
import {randomUUID} from 'node:crypto';
import {workspaceService} from './backend/workspace-service.mjs';
import {createGateway} from './backend/gateway.mjs';
import { createServer } from 'node:http';
import {readFileSync, readdirSync, realpathSync, watch} from 'node:fs';
import {join, resolve, extname} from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT || 4173);
const types = {'.woff2':'font/woff2','.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.md':'text/plain; charset=utf-8'};
function loadPublicFiles() {
 const files = new Map([['/index.html', readFileSync(join(root,'index.html'))]]);
 function addTree(directory, prefix) {
  for (const entry of readdirSync(directory,{withFileTypes:true})) {
   const filename = join(directory,entry.name);
   const pathname = prefix+'/'+entry.name;
   if (entry.isDirectory()) addTree(filename,pathname);
   if (entry.isFile()) files.set(pathname,readFileSync(filename));
  }
 }
 addTree(join(root,'src'),'/src');
 addTree(join(root,'assets'),'/assets');
 return files;
}
function watchPublicFiles(publish) {
 let timer;
 function onChange() {
  clearTimeout(timer);
  timer=setTimeout(()=>{
   try {publish(loadPublicFiles());}
   catch(error) {console.warn(`前端文件暂时无法读取，保留上一版（${error.code||error.message}）`);}
  },150);
  timer.unref();
 }
 const watchers=[
  watch(root,{persistent:false},(_event,name)=>{if(!name||name==='index.html')onChange();}),
  ...['src','assets'].map(name=>watch(join(root,name),{recursive:true,persistent:false},onChange)),
 ];
 for(const watcher of watchers)watcher.on('error',error=>console.warn(`前端监听中断（${error.code||error.message}）`));
 return ()=>{clearTimeout(timer);for(const watcher of watchers)watcher.close();};
}
export function createZenoServer({development=false,authorizeRequest,...options}={}) {
 // Keep the frontend files in step with the backend modules loaded by this process.
 let publicFiles = loadPublicFiles();
 let revision = development ? randomUUID() : null;
 const home=options.directory || process.env.ZENO_DATA_DIR || join(process.env.LOCALAPPDATA || homedir(),'ZenoCanvas');
 const legacy=options.directory || (process.env.ZENO_DATA_DIR ? process.env.ZENO_LEGACY_DIR : resolve(root,'local-data','gateway'));
 const service=workspaceService(resolve(home),legacy);
 const gateway=createGateway({...options,directory:resolve(home),service});
 const server = createServer(async (req,res)=>{
  try {
    const pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if (authorizeRequest && !authorizeRequest(req,res,pathname)) return;
    if (pathname.startsWith('/api/')) return gateway(req,res,pathname);
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405);res.end();return;}
    if (development && pathname === '/__zeno-dev/revision') {
     res.writeHead(200,{'Content-Type':'text/plain; charset=utf-8','Cache-Control':'no-store'});
     res.end(req.method === 'HEAD' ? undefined : revision);
     return;
    }
    const served = pathname === '/' ? '/index.html'
      : pathname === '/docs' || pathname === '/docs/' ? '/src/guide.html' : pathname;
    let body = service.resource(served.slice(1)) ?? publicFiles.get(served);
    if (!body) {res.writeHead(404);res.end('Not found');return;}
    if (development && extname(served) === '.html') {
     const reloadScript=`<script id="zeno-dev-reload" type="module" src="/src/dev-reload.js" data-revision="${revision}"></script>`;
     body=body.toString().replace('</body>',`${reloadScript}</body>`);
    }
    res.writeHead(200,{'Content-Type':types[extname(served)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });res.end(req.method === 'HEAD' ? undefined : body);
  } catch {res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
 });
 const stopWatching=development ? watchPublicFiles(files=>{publicFiles=files;revision=randomUUID();}) : null;
 server.on('close',()=>{stopWatching?.();void gateway.close().catch(()=>{});});
 server.closeGateway = gateway.close;
 server.openWorkspace = service.open;
 return server;
}
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
 const development=process.argv.includes('--dev');
 const server=createZenoServer({development});
 server.once('error',error=>{
  console.error(error.code==='EADDRINUSE'
   ? `端口 ${port} 已被占用。如果 Zeno Canvas 已在运行，请打开原地址。更新版本时，请先停止原服务，再运行 npm start。`
   : `本机服务启动失败（${error.code||error.message}）`);
  process.exitCode=1;
 });
 server.listen(port,'127.0.0.1',()=>console.log(`Zeno Canvas: http://127.0.0.1:${server.address().port}${development?' (dev)':''}`));
}
