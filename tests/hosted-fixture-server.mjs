import {readFileSync} from 'node:fs';
import {createServer} from 'node:https';
import {request} from 'node:http';
import {createHostedServer} from '../deployment/hosted-server.mjs';

const [port,directory,cert,key] = process.argv.slice(2);
const origin = `https://127.0.0.1:${port}`;
const app = createHostedServer({origin,directory,revision:'a'.repeat(40),
  password:'fixture-workspace-password-2026',env:{ZENO_MAX_PAID_CALLS:'0'}});
await app.openWorkspace();
await new Promise(resolve=>app.listen(0,'127.0.0.1',resolve));
createServer({cert:readFileSync(cert),key:readFileSync(key)},(incoming,outgoing)=>{
  const upstream=request({hostname:'127.0.0.1',port:app.address().port,path:incoming.url,
    headers:incoming.headers,method:incoming.method},response=>{
    outgoing.writeHead(response.statusCode,response.headers);
    response.pipe(outgoing);
  });
  upstream.on('error',()=>outgoing.destroy());
  incoming.pipe(upstream);
}).listen(Number(port),'127.0.0.1');
