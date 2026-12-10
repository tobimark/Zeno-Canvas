import {test} from 'node:test';
import assert from 'node:assert/strict';
import {spawnSync} from 'node:child_process';
import {fileURLToPath} from 'node:url';

function readConfig(origin) {
  return spawnSync(process.execPath, [
    '--input-type=module', '-e',
    "import {config} from './vercel.mjs'; console.log(JSON.stringify(config));",
  ], {
    cwd:fileURLToPath(new URL('../', import.meta.url)),
    env:{...process.env, ZENO_API_ORIGIN:origin},
    encoding:'utf8',
  });
}

test('Vercel builds a static output and rewrites API calls to the configured HTTPS gateway', () => {
  const result = readConfig('https://gateway.example.com/');
  assert.equal(result.status, 0, result.stderr);
  const config = JSON.parse(result.stdout);
  assert.equal(config.outputDirectory, 'dist');
  assert.deepEqual(config.rewrites, [
    {source:'/docs', destination:'/src/guide.html'},
    {source:'/docs/', destination:'/src/guide.html'},
    {source:'/api/:path*', destination:'https://gateway.example.com/api/:path*'},
  ]);
  assert.ok(config.headers.find(({source}) => source === '/api/:path*').headers
    .some(({key,value}) => key === 'Cache-Control' && value === 'private, no-store'));
});

test('Vercel fails closed on a missing or invalid gateway origin without logging credentials', () => {
  for (const origin of ['', 'http://gateway.example.com', 'https://gateway.example.com/api',
    'https://gateway.example.com?key=sensitive-example', 'https://user:sensitive-example@gateway.example.com']) {
    const result = readConfig(origin);
    assert.equal(result.status, 1);
    assert.match(result.stderr, /Set ZENO_API_ORIGIN/);
    assert.doesNotMatch(result.stderr, /sensitive-example/);
  }
});
