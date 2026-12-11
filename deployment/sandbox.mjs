import {createHash, randomUUID} from 'node:crypto';
import {readdir, readFile} from 'node:fs/promises';
import {join, posix} from 'node:path';
import {setTimeout as delay} from 'node:timers/promises';
import {Sandbox} from '@vercel/sandbox';
import {hostedCredential} from './hosted-access.mjs';

const port = 4173;
const roots = ['src','assets','backend'];
const files = ['index.html','package.json','server.mjs','deployment/hosted-server.mjs','deployment/hosted-access.mjs'];
const allowedProviderEnv = ['ARK_API_KEY','OPENAI_API_KEY','ZENO_ONLY_MODEL','ZENO_MODEL_CALL_LIMITS',
  'ZENO_OPENAI_RESERVE_USD','ZENO_TEXT_RESERVE_USD'];

export function deploymentSettings(env) {
  const password = env.ZENO_HOSTED_PASSWORD;
  const authorization = hostedCredential(password);
  const base = env.ZENO_HOSTED_WORKSPACE;
  const revision = env.VERCEL_GIT_COMMIT_SHA;
  const target = env.VERCEL_TARGET_ENV || env.VERCEL_ENV;
  const branch = target === 'production' ? '' : env.VERCEL_GIT_COMMIT_REF;
  if (!base || !/^[a-z][a-z0-9-]{0,22}$/.test(base) || !/^[a-f0-9]{40,64}$/.test(revision ?? '') ||
      !target || (target !== 'production' && !branch)) throw Error('Invalid Vercel deployment metadata');

  // Preview branches have separate databases and never inherit a production call budget.
  const scope = createHash('sha256').update(JSON.stringify([target,branch])).digest('hex').slice(0,12);
  const name = `${base}-${scope}`;
  const rawLimit = env.ZENO_MAX_PAID_CALLS ?? '0';
  if (!/^(?:0|[1-9][0-9]?|100)$/.test(rawLimit)) throw Error('Invalid hosted call limit');
  const providerEnv = {ZENO_MAX_PAID_CALLS:target === 'production' ? rawLimit : '0'};
  if (Number(providerEnv.ZENO_MAX_PAID_CALLS)) {
    for (const key of allowedProviderEnv) if (env[key]) providerEnv[key] = env[key];
  }
  return {name,password,authorization,revision,providerEnv};
}

export async function collectApplication(root, directory) {
  const paths = [...files];
  async function walk(relative) {
    for (const entry of await readdir(join(root,relative), {withFileTypes:true})) {
      if (entry.name.startsWith('.')) continue;
      const path = posix.join(relative,entry.name);
      if (entry.isDirectory()) await walk(path);
      else if (entry.isFile() && /\.(?:mjs|js|css|html|json|woff2?|svg|png|jpe?g|webp|gif|webm|mp4)$/i.test(entry.name)) paths.push(path);
    }
  }
  for (const rootName of roots) await walk(rootName);
  return Promise.all(paths.map(async path => ({path:posix.join(directory,path),content:await readFile(join(root,path))})));
}

async function probe(origin, settings, request) {
  let response;
  try {
    response = await request(new URL('/__zeno-hosted/ready',origin),{
      headers:{authorization:settings.authorization},redirect:'error',signal:AbortSignal.timeout(2500),
    });
  } catch {return false;}
  if (response.status === 401) throw Error('The active Sandbox has different access credentials');
  if (!response.ok) return false;
  if (await response.text() !== settings.revision) throw Error('The active Sandbox serves a different release');
  return true;
}

async function installRelease(session, root, directory) {
  const installed = await session.runCommand({cmd:'test',args:['-f', `${directory}/server.mjs`]});
  if (installed.exitCode === 0) return;
  const staging = `${directory}.incoming-${randomUUID()}`;
  try {
    await session.writeFiles(await collectApplication(root,staging));
    // Both concurrent starts see a complete directory, even if they upload simultaneously.
    const published = await session.runCommand({cmd:'mv',args:['-Tn',staging,directory]});
    if (published.exitCode !== 0) throw Error('Could not publish the Sandbox application');
  } finally {
    await session.runCommand({cmd:'rm',args:['-rf','--',staging]}).catch(()=>{});
  }
}

export async function openSandbox(settings, {sdk=Sandbox, request=fetch, root=process.cwd()} = {}) {
  // Separate lookup from resume so a missing snapshot cannot silently replace a saved workspace.
  await sdk.getOrCreate({name:settings.name,runtime:'node24',ports:[port],persistent:true,
    timeout:30*60_000,snapshotExpiration:0,keepLastSnapshots:{count:2},resume:false});
  const sandbox = await sdk.get({name:settings.name,resume:true});
  const session = sandbox.currentSession();
  const url = new URL(session.domain(port));
  if (url.protocol !== 'https:' || url.origin !== url.href.replace(/\/$/, '') ||
      !url.hostname.endsWith('.vercel.run')) throw Error('Unexpected Sandbox URL');
  if (await probe(url.origin,settings,request)) return url.origin;

  const directory = `/vercel/sandbox/releases/${settings.revision}`;
  await installRelease(session,root,directory);
  if (await probe(url.origin,settings,request)) return url.origin;
  const server = await session.runCommand({cmd:'node',args:['deployment/hosted-server.mjs','--sandbox'],
    cwd:directory,detached:true,stdin:true});
  // The provider configuration stays out of command arguments, uploaded files and saved snapshots.
  await server.writeStdin(JSON.stringify({origin:url.origin,password:settings.password,
    revision:settings.revision,providerEnv:settings.providerEnv}));
  await server.closeStdin();
  for (let attempt=0;attempt<8;attempt++) {
    if (await probe(url.origin,settings,request)) return url.origin;
    await delay(350);
  }
  throw Error('Sandbox workspace is not ready');
}
