import {createHash, timingSafeEqual} from 'node:crypto';

const digest = value => createHash('sha256').update(value).digest();
export const privateHeaders = {'cache-control':'private, no-store', 'referrer-policy':'no-referrer'};
export const challengeHeaders = {...privateHeaders, 'www-authenticate':'Basic realm="Zeno Workspace", charset="UTF-8"'};
const safeMethod = method => method === 'GET' || method === 'HEAD';

export function hostedCredential(password) {
  if (!password || !/^[\x21-\x7e]{24,128}$/.test(password)) {
    throw Error('Set a dedicated ZENO_HOSTED_PASSWORD with at least 24 printable ASCII characters.');
  }
  return 'Basic ' + Buffer.from(`zeno:${password}`, 'utf8').toString('base64');
}

export function hostedAccess(password) {
  const expected = digest(hostedCredential(password));
  return header => typeof header === 'string' && header.length <= 256 && timingSafeEqual(digest(header), expected);
}

export function configureHostedRequest(req, res, pathname, {authorize, origin, revision}) {
  for (const [name, value] of Object.entries(privateHeaders)) res.setHeader(name, value);
  const host = new URL(origin).host;
  const api = /^\/api(?:\/|$)/i.test(pathname);
  const requestOrigin = req.headers.origin;
  const fetchSite = req.headers['sec-fetch-site'];
  let status;
  if (req.headers.host !== host) status = 421;
  else if ((requestOrigin && requestOrigin !== origin) || (api && fetchSite === 'cross-site') ||
    (api && !safeMethod(req.method) && requestOrigin !== origin)) status = 403;
  else if (!authorize(req.headers.authorization)) status = 401;
  // The local storage relocation API accepts server filesystem paths.
  else if (pathname === '/api/workspace/configure') status = 404;

  if (status) {
    if (status === 401) res.setHeader('www-authenticate', challengeHeaders['www-authenticate']);
    res.writeHead(status, {'content-type':'application/json; charset=utf-8'});
    res.end(JSON.stringify({error:status === 401 ? '请先登录 Zeno 工作空间' : '此请求无法访问工作空间'}));
    return false;
  }
  if (pathname === '/__zeno-hosted/ready') {
    res.writeHead(200, {'content-type':'text/plain; charset=utf-8'});
    res.end(revision);
    return false;
  }
  const localHost = `127.0.0.1:${req.socket.localPort}`;
  delete req.headers.authorization;
  req.headers.host = localHost;
  if (requestOrigin === origin) req.headers.origin = `http://${localHost}`;
  return true;
}
