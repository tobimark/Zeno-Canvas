import {execFileSync} from 'node:child_process';
import {mkdirSync,readFileSync,writeFileSync} from 'node:fs';
import {createHash} from 'node:crypto';
import {fileURLToPath} from 'node:url';
import {resolve} from 'node:path';

const cwd=fileURLToPath(new URL('../',import.meta.url));
const git=(...args)=>execFileSync('git',args,{cwd,encoding:'utf8'}).trim();
const {version}=JSON.parse(git('show','HEAD:package.json'));
if(!/^\d+\.\d+\.\d+(?:-[a-z0-9.]+)?$/.test(version))throw Error('无效版本');
const name='Zeno-Canvas-'+version;
const folder=resolve(cwd,'test-results','release');
mkdirSync(folder,{recursive:true});
const dest=resolve(folder,name+'.zip');
// Package tracked product sources only, never the active vault, caches or audit working directories.
const paths=['package.json','package-lock.json','README.md','server.mjs','vercel.mjs','index.html','src','backend','api','deployment','assets','scripts','tests',
  'docs/release/1.0','docs/DEPLOYMENT.md','docs/PROJECT_FORMAT.md','docs/ARCHITECTURE.md',
  'docs/WORKSPACE.md','docs/release/1.1','docs/PROVIDER_SPEC.md','docs/MODEL_MATRIX.md',
  'docs/LIVE_SEEDREAM_4.md','docs/LIVE_SEEDREAM_EVOLUTION.md','docs/LIVE_ALPHA_RELEASE.md',
  'docs/screenshots/live-seedream-4-*.png','docs/screenshots/live-evolution-*.png',
  'docs/screenshots/live-alpha-*.png','docs/evidence/alpha-release/*.json','.gitignore'];
if (git('status','--porcelain','--untracked-files=all','--',...paths)) {
  throw Error('发布范围内存在未提交的变更；请先提交后再打包，以免归档旧内容。');
}
git('archive','--format=zip','--prefix='+name+'/','--output='+dest,'HEAD','--',...paths);
const hash=createHash('sha256').update(readFileSync(dest)).digest('hex');
writeFileSync(dest+'.sha256',hash+'  '+name+'.zip\n');
console.log(git('rev-parse','HEAD'),dest,hash);
