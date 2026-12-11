import {cpSync, lstatSync, mkdirSync, realpathSync, rmSync} from 'node:fs';
import {basename, join} from 'node:path';
import {fileURLToPath} from 'node:url';

const root = realpathSync(fileURLToPath(new URL('../', import.meta.url)));
const output = join(root, 'dist');

if (lstatSync(output, {throwIfNoEntry:false})?.isSymbolicLink()) {
  throw new Error('dist 必须是项目内的普通目录。');
}
rmSync(output, {recursive:true, force:true});
mkdirSync(output);

for (const name of ['index.html', 'src', 'assets']) {
  cpSync(join(root, name), join(output, name), {recursive:true, filter:path=>{
    const stat=lstatSync(path);
    return !basename(path).startsWith('.') && (stat.isDirectory() || (stat.isFile() &&
      /\.(?:html|js|css|json|woff2?|svg|png|jpe?g|webp|gif|webm|mp4)$/i.test(path)));
  }});
}
console.log('Zeno web assets built into dist/.');
