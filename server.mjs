import { createServer } from 'node:http';
import { readFile, stat } from 'node:fs/promises';
import { resolve, extname, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
const root = fileURLToPath(new URL('.', import.meta.url));
const port = Number(process.env.PORT || 4173);
const types = {'.html':'text/html; charset=utf-8','.js':'text/javascript; charset=utf-8','.css':'text/css; charset=utf-8','.svg':'image/svg+xml','.json':'application/json','.png':'image/png','.jpg':'image/jpeg','.webp':'image/webp','.md':'text/plain; charset=utf-8'};
createServer(async (req,res)=>{
  try {
    const pathname = decodeURIComponent(new URL(req.url,'http://localhost').pathname);
    const served = pathname === '/' ? '/index.html' : pathname;
    if (!(served === '/index.html' || served.startsWith('/src/') || served.startsWith('/assets/'))) {res.writeHead(404);res.end('Not found');return;}
    const path = resolve(root, '.' + served);
    if (!(path === resolve(root,'index.html') || path.startsWith(resolve(root,'src')+sep) || path.startsWith(resolve(root,'assets')+sep))) {res.writeHead(403);res.end();return;}
    if (!(await stat(path)).isFile()) throw new Error('not file');
    const body = await readFile(path); res.writeHead(200,{'Content-Type':types[extname(path)]||'application/octet-stream','Cache-Control':'no-store','X-Content-Type-Options':'nosniff'});res.end(body);
  } catch {res.writeHead(404,{'Content-Type':'text/plain; charset=utf-8'});res.end('Not found');}
}).listen(port,'127.0.0.1',()=>console.log(`Intelligence Canvas: http://127.0.0.1:${port}`));
