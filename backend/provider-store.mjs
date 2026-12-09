import {createCipheriv, createDecipheriv, randomBytes, scrypt} from 'node:crypto';
import {execFile} from 'node:child_process';
import {open, readFile, rename, rm, stat} from 'node:fs/promises';
import {join} from 'node:path';
import {promisify} from 'node:util';

const kdf = {N:131072, r:8, p:1, maxmem:256 * 1024 * 1024};
const aad = Buffer.from('Zeno providers:1:scrypt:131072:8:1:AES-256-GCM');
const limit = 12 * 1024 * 1024;
const sessionMs = 30 * 60_000;
const derive = promisify(scrypt);
const executeFile = promisify(execFile);
export function requireAdmin(condition, status, message, code) {
  if (!condition) throw Object.assign(Error(message), {status, code});
}

let windowsIdentity;
export async function restrictWindowsFile(path, directory=false) {
  const system = join(process.env.SystemRoot || 'C:\\Windows','System32');
  windowsIdentity ??= executeFile(join(system,'whoami.exe'),['/user','/fo','csv','/nh'],{windowsHide:true})
    .then(({stdout}) => {
      const sid = stdout.match(/\bS-1-(?:\d+-)+\d+\b/)?.[0];
      if (!sid) throw Error('Windows identity unavailable');
      return sid;
    }).catch(error => { windowsIdentity=undefined; throw error; });
  const sid = await windowsIdentity;
  await executeFile(join(system,'icacls.exe'),[path,'/inheritance:r','/grant:r','*'+sid+(directory?':(OI)(CI)F':':F')],{windowsHide:true});
}

export async function atomicPrivate(path, data, protectWindows = false) {
  const temp = path + '.' + randomBytes(12).toString('hex') + '.tmp';
  try {
    const file = await open(temp, 'wx', 0o600);
    try {
      if (protectWindows && process.platform === 'win32') await restrictWindowsFile(temp);
      await file.writeFile(data);
      await file.sync();
    }
    finally { await file.close(); }
    await rename(temp, path);
  } finally { await rm(temp, {force:true}).catch(() => {}); }
}

export function createProviderStore(directory, {now = Date.now, write = atomicPrivate, workspace} = {}) {
  const path = join(directory, 'providers.enc');
  const sessions = new Map();
  let key, salt, catalog, lastFailure = 0, failures = 0;
  function lock() {
    for (const session of sessions.values()) clearTimeout(session.timer);
    sessions.clear();
    key?.fill(0);
    key = salt = catalog = undefined;
  }
  function current() {
    for (const [token,session] of sessions) if (session.expires <= now()) expire(token);
    return catalog;
  }
  function expire(token) {
    clearTimeout(sessions.get(token)?.timer);
    sessions.delete(token);
    if (!sessions.size) lock();
  }
  function touch(token, session) {
    session.expires = now() + sessionMs;
    clearTimeout(session.timer);
    session.timer = setTimeout(() => expire(token), sessionMs);
    session.timer.unref();
  }
  function authorize(token, activity = false) {
    requireAdmin(current(), 423, '请先解锁本机凭据库', 'vault_locked');
    const session = sessions.get(token);
    requireAdmin(session, 401, '会话无效，请重新解锁', 'invalid_session');
    if (activity) touch(token, session);
    return catalog;
  }
  async function exists() {
    if(workspace)return Boolean(workspace().ciphertext());
    try { await stat(path); return true; }
    catch (error) { if (error.code === 'ENOENT') return false; throw error; }
  }
  async function persist(value, secret, nonceSalt) {
    const nonce = randomBytes(12);
    const cipher = createCipheriv('aes-256-gcm', secret, nonce);
    cipher.setAAD(aad);
    const ciphertext = Buffer.concat([cipher.update(JSON.stringify(value)), cipher.final()]);
    const serialized = JSON.stringify({version:1, salt:nonceSalt.toString('hex'), nonce:nonce.toString('hex'),
      tag:cipher.getAuthTag().toString('hex'), ciphertext:ciphertext.toString('base64')});
    requireAdmin(Buffer.byteLength(serialized) <= limit, 409, '本机配置超过容量上限');
    if(workspace)workspace().setCiphertext(serialized);
    else await write(path, serialized, true);
  }
  async function unlock(password, initialize) {
    requireAdmin(typeof password === 'string' && password.length >= 12 && password.length <= 256, 400, '口令需为 12–256 个字符');
    requireAdmin(initialize !== await exists(), 409, initialize ? '凭据库已存在' : '请先创建凭据库');
    requireAdmin(!failures || now() - lastFailure >= Math.min(30_000, 750 * 2 ** (failures - 1)), 429, '请稍后再试');
    let nextKey, nextSalt, next;
    try {
      if (initialize) {
        nextSalt = randomBytes(16);
        nextKey = await derive(password, nextSalt, 32, kdf);
        next = {schemaVersion:1, revision:0, defaultBindingId:'mock', channels:[], grants:[]};
        await persist(next, nextKey, nextSalt);
      } else {
        const raw=workspace?workspace().ciphertext():await readFile(path,'utf8');
        if(Buffer.byteLength(raw)>limit)throw Error();
        const value=JSON.parse(raw);
        if (value.version !== 1 || !/^[0-9a-f]{32}$/.test(value.salt) ||
            !/^[0-9a-f]{24}$/.test(value.nonce) || !/^[0-9a-f]{32}$/.test(value.tag)) throw Error();
        nextSalt = Buffer.from(value.salt, 'hex');
        nextKey = await derive(password, nextSalt, 32, kdf);
        const decipher = createDecipheriv('aes-256-gcm', nextKey, Buffer.from(value.nonce, 'hex'));
        decipher.setAAD(aad);
        decipher.setAuthTag(Buffer.from(value.tag, 'hex'));
        next = JSON.parse(Buffer.concat([decipher.update(Buffer.from(value.ciphertext, 'base64')), decipher.final()]));
        if (next.schemaVersion !== 1 || !Number.isSafeInteger(next.revision) ||
            !Array.isArray(next.channels) || !Array.isArray(next.grants)) throw Error();
      }
    } catch (error) {
      nextKey?.fill(0);
      if (initialize) throw error;
      lock();
      lastFailure = now();
      failures++;
      requireAdmin(false, 401, '口令错误或凭据库无法验证', 'unlock_failed');
    }
    failures = 0;
    key?.fill(0);
    key = nextKey;
    salt = nextSalt;
    catalog = next;
    if (sessions.size >= 16) expire(sessions.keys().next().value);
    const token = randomBytes(32).toString('hex');
    const session = {};
    sessions.set(token, session);
    touch(token, session);
    return {token};
  }
  async function update(token, revision, change) {
    const previous = authorize(token, true);
    requireAdmin(revision === String(previous.revision), 409, '配置已更新，请检查最新版本后重试', 'revision_conflict');
    const next = structuredClone(previous);
    const result = change(next);
    next.revision++;
    await persist(next, key, salt);
    if (catalog === previous) catalog = next;
    return result;
  }
  return {current, exists, authorize, unlock, lock, update};
}
