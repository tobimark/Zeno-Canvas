import {lookup} from 'node:dns/promises';
import {isIP, BlockList} from 'node:net';
import {request} from 'node:https';
import {Readable} from 'node:stream';

// Restrict user-configured origins to public DNS names, port 443 and plain path segments.
// Resolve once per socket. No redirects, retries, connection pooling or proxy dispatch.
export function endpointBase(raw) {
  const invalid = () => { throw Object.assign(Error('请填写公网 HTTPS 基础地址，不含凭据、端口、查询串或片段'),{status:400}); };
  if (typeof raw !== 'string' || raw.length > 256 ||
      !/^https:\/\/[a-zA-Z0-9.-]+(?:\/[-a-zA-Z0-9_~.]+)*\/?$/.test(raw) || /\/\.{1,2}(?:\/|$)/.test(raw)) invalid();
  let url;
  try {url=new URL(raw);} catch {invalid();}
  const host=url.hostname;
  if (isIP(host) || host.length>253 || !/^[a-z0-9.-]+\.[a-z]{2,63}$/.test(host) ||
      /\.(?:local|localhost|home|lan|internal|onion|arpa)$/.test(host) ||
      host.split('.').some(part=>!/^[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?$/.test(part))) invalid();
  return url.href.replace(/\/$/,'');
}

const blocked = new BlockList();
for (const [prefix,bits] of [
  ['0.0.0.0',8],['10.0.0.0',8],['100.64.0.0',10],['127.0.0.0',8],['169.254.0.0',16],
  ['172.16.0.0',12],['192.0.0.0',24],['192.0.2.0',24],['192.88.99.0',24],['192.168.0.0',16],
  ['198.18.0.0',15],['198.51.100.0',24],['203.0.113.0',24],['224.0.0.0',3],
]) blocked.addSubnet(prefix,bits);
export const publicIPv4 = address => isIP(address)===4 && !blocked.check(address);

export async function publicRequest(url,{method='GET', signal, headers={}, body}={}) {
  const target=new URL(url);
  endpointBase(target.origin);
  if (target.username || target.password || target.hash) throw Error('无效的上游地址');
  signal?.throwIfAborted();
  const encoded = new Request(target,{method,headers,body});
  const payload = body == null ? null : Buffer.from(await encoded.arrayBuffer());
  const fields = Object.fromEntries(encoded.headers);
  if (payload) fields['content-length'] = String(payload.length);
  const addresses = await lookup(target.hostname,{all:true,family:4});
  if (!addresses.length || !addresses.every(item=>publicIPv4(item.address))) throw Error('目标地址不可用');
  signal?.throwIfAborted();
  return new Promise((resolve,reject) => {
    const req=request(target,{method,signal,headers:fields,agent:false,family:4,
      lookup:(_host,_options,done)=>done(null,addresses[0].address,4)},response=>{
      if (response.statusCode < 200 || response.statusCode >= 300) {
        response.destroy();
        resolve(new Response(null,{status:response.statusCode}));
        return;
      }
      try {
        const noBody = [204,205].includes(response.statusCode);
        if (noBody) response.resume();
        resolve(new Response(noBody ? null : Readable.toWeb(response),{
          status:response.statusCode,headers:response.headers}));
      } catch (error) {response.destroy(); reject(error);}
    });
    req.on('error',reject);
    req.end(payload);
  });
}
