import {readdirSync} from 'node:fs';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

const root = new URL('../', import.meta.url);
const directories = ['src/','backend/','scripts/','tests/','api/','deployment/'];
const files = ['server.mjs', 'vercel.mjs', ...directories.flatMap(directory =>
  readdirSync(new URL(directory,root)).filter(name=>/\.m?js$/.test(name)).map(name=>directory+name))];
for (const file of files) {
  const result = spawnSync(process.execPath,['--check',fileURLToPath(new URL(file,root))],{stdio:'inherit'});
  if (result.status !== 0) process.exit(result.status ?? 1);
}
console.log(files.length+' JavaScript modules checked.');
