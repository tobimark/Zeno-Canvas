import {createGateway} from './backend/gateway.mjs';
import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import {realpathSync} from 'node:fs';
const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT || 4173);
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.md':'text/plain; charset=utf-8'};
export function createZenoServer(options={}) {
 const gateway = createGateway({directory:resolve(root,'local-data','gateway'),...options});
 const server = createServer(async (req,res)=>{
  try {
    const pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    if (pathname.startsWith('/api/')) return gateway(req,res,pathname);
    if (!['GET','HEAD'].includes(req.method)) {res.writeHead(405);res.end();return;}
    const served = pathname === '/' ? '/index.html' : pathname;
    if (!(served === '/index.html' || served.startsWith('/src/') || served.startsWith('/assets/'))) {res.writeHead(404);res.end('Not found');return;}
    const path = resolve(root, '.' + served);
    if (!(path === resolve(root,'index.html') || path.startsWith(resolve(root,'src')+sep) || path.startsWith(resolve(root,'assets')+sep))) {res.writeHead(403);res.end();return;}
    if (!(await stat(path)).isFile()) throw new Error('not file');
    const body = await readFile(path); res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; media-src 'self' blob:; connect-src 'self' data: blob:; object-src 'none'; frame-ancestors 'none'; base-uri 'none'; form-action 'self'" });res.end(req.method === 'HEAD' ? undefined : body);
  } catch {res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
 });
 server.on('close',()=>void gateway.close().catch(()=>{}));
 server.closeGateway = gateway.close;
 return server;
}
if (process.argv[1] && realpathSync(fileURLToPath(import.meta.url)) === realpathSync(process.argv[1])) {
 createZenoServer().listen(port,'127.0.0.1',()=>console.log(`Zeno Canvas: http://127.0.0.1:${port}`));
}
