import {deflateSync} from 'node:zlib';
import {mkdir, mkdtemp} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createZenoServer} from '../server.mjs';

const root = fileURLToPath(new URL('../test-results/', import.meta.url));
await mkdir(root,{recursive:true});
const directory = await mkdtemp(join(root,'fixture-browser-'));

function pngChunk(type, data) {
  const bytes = Buffer.concat([Buffer.from(type),data]);
  let crc = -1;
  for (const byte of bytes) {
    crc ^= byte;
    for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0);
  }
  const header = Buffer.alloc(4);
  const footer = Buffer.alloc(4);
  header.writeUInt32BE(data.length);
  footer.writeUInt32BE((~crc) >>> 0);
  return Buffer.concat([header,bytes,footer]);
}
function solidPNG(width,height,value) {
  const header = Buffer.alloc(13);
  header.writeUInt32BE(width,0);
  header.writeUInt32BE(height,4);
  header[8]=8; header[9]=2;
  const stride=1+3*width;
  const data = Buffer.alloc(stride*height,value);
  for (let y=0;y<height;y++) data[stride*y]=0;
  return Buffer.concat([Buffer.from('89504e470d0a1a0a','hex'),pngChunk('IHDR',header),
    pngChunk('IDAT',deflateSync(data)),pngChunk('IEND',Buffer.alloc(0))]);
}
async function upstream(url,{body,signal}) {
  await wait(1800,undefined,{signal});
  if (url.endsWith('responses')) return Response.json({status:'completed',output:[
    {content:[{type:'output_text',text:JSON.stringify({title:'测试结构',nodes:[
      {kind:'rect',text:'入口'}, {kind:'ellipse',text:'检查'}, {kind:'text',text:'交付'},
    ]})}]},
  ]});
  const args = body instanceof FormData ? Object.fromEntries(body) : JSON.parse(body);
  if (args.model === 'doubao-seedream-4-0-20260415' && args.sequential_image_generation !== 'disabled') {
    return new Response(null,{status:400});
  }
  const [width,height] = args.size.split('x').map(Number);
  const value = args.prompt.includes('深陶土红') || args.prompt.includes('紧凑型手枪替换') ? 146 : 166;
  return Response.json({data:[{b64_json:solidPNG(width,height,value).toString('base64')}]},
    {headers:{'x-request-id':'browser-test-fixture'}});
}
const env={ARK_API_KEY:'test-placeholder',OPENAI_API_KEY:'test-placeholder',
  ZENO_MAX_PAID_CALLS:'5',ZENO_OPENAI_RESERVE_USD:'.25',ZENO_TEXT_RESERVE_USD:'.02'};
const port=Number(process.env.PORT||4182);
const server=createZenoServer({directory,env,upstream});
server.prependListener('request',(_request,response)=>response.setHeader('x-zeno-fixture','1'));
server.listen(port,'127.0.0.1',()=>console.log('Fixture only: http://127.0.0.1:'+port));
