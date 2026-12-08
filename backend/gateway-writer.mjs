import {randomUUID} from 'node:crypto';
import {mkdir, readdir, rm, writeFile} from 'node:fs/promises';
import {join} from 'node:path';
import {requireAdmin as ensure} from './provider-store.mjs';

export async function acquireGatewayWriter(directory) {
  await mkdir(directory, {recursive:true, mode:0o700});
  const name = 'writer-' + process.pid + '-' + randomUUID() + '.lock';
  const file = join(directory, name);
  await writeFile(file, '', {flag:'wx', mode:0o600});
  try {
    for (const contender of await readdir(directory)) {
      const match = contender.match(/^writer-([1-9]\d*)-[a-f0-9-]{36}\.lock$/);
      if (!match || contender === name) continue;
      let dead = false;
      try {process.kill(Number(match[1]), 0);}
      catch (error) {dead = error.code === 'ESRCH';}
      ensure(dead, 503, '另一个网关正在使用此目录', 'gateway_busy');
      await rm(join(directory, contender), {force:true}).catch(() => {});
    }
  } catch (error) {
    await rm(file, {force:true});
    throw error;
  }
  return () => rm(file, {force:true});
}
