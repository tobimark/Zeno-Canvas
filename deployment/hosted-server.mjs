import {isAbsolute} from 'node:path';
import {createZenoServer} from '../server.mjs';
import {configureHostedRequest, hostedAccess} from './hosted-access.mjs';

export function createHostedServer({origin, password, revision, directory, ...options}) {
  const url = new URL(origin);
  if (url.protocol !== 'https:' || url.origin !== origin || !/^[a-f0-9]{7,64}$/.test(revision) ||
      !directory || !isAbsolute(directory)) throw Error('Invalid hosted workspace configuration.');
  const access = {origin, authorize:hostedAccess(password), revision};
  return createZenoServer({...options, directory, authorizeRequest:(req,res,path)=>configureHostedRequest(req,res,path,access)});
}

if (process.argv[2] === '--sandbox') {
  try {
    let bytes = 0;
    const chunks = [];
    for await (const chunk of process.stdin) {
      bytes += chunk.length;
      if (bytes > 16_384) throw Error('Invalid startup configuration');
      chunks.push(chunk);
    }
    const {origin,password,revision,providerEnv} = JSON.parse(Buffer.concat(chunks).toString('utf8'));
    const server = createHostedServer({directory:'/vercel/sandbox/zeno-workspace', origin, password, revision, env:providerEnv});
    await server.openWorkspace();
    server.listen(4173,'0.0.0.0');
    for (const signal of ['SIGINT','SIGTERM']) process.once(signal, () => server.close());
  } catch {
    console.error('Zeno hosted workspace could not start. Check configuration and workspace storage.');
    process.exitCode = 1;
  }
}
