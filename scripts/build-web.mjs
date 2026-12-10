import {cpSync, lstatSync, mkdirSync, realpathSync, rmSync} from 'node:fs';
import {join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const output = join(root, 'dist');

if (lstatSync(output, {throwIfNoEntry:false})?.isSymbolicLink()) {
  throw new Error('dist 必须是项目内的普通目录。');
}
rmSync(output, {recursive:true, force:true});
mkdirSync(output);

for (const name of ['index.html', 'src', 'assets']) {
  cpSync(join(root, name), join(output, name), {recursive:true});
}
console.log('Zeno web assets built into dist/.');
