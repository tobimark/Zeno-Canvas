import {deflateSync,inflateSync} from 'node:zlib';
import {createHash} from 'node:crypto';
import {mkdir, mkdtemp, readFile} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {setTimeout as wait} from 'node:timers/promises';
import {createZenoServer} from '../server.mjs';

const root = fileURLToPath(new URL('../test-results/', import.meta.url));
await mkdir(root,{recursive:true});
const directory = process.env.ZENO_FIXTURE_DIRECTORY || await mkdtemp(join(root,'fixture-browser-'));
const managed = process.argv.includes('--provider-admin');
const calls = [];
const fixtureAccounts = ['mh-fixture-ark-test','mh-fixture-ark-create','mh-fixture-openai','mh-fixture-ark-rotated'];
const probePlan = (process.env.ZENO_FIXTURE_PROBE_PLAN || '').split(',');
const responseDelay = managed ? Number(process.env.ZENO_FIXTURE_DELAY_MS ?? 900) : 1800;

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
function adjustFixturePNG(base64,amount) {
  const png=Buffer.from(base64,'base64');
  const header=png.subarray(16,29);
  const channels={2:3,6:4}[header[9]];
  if(header[8]!==8||header[12]!==0||!channels)throw Error('Unsupported Chrome fixture PNG');
  const stride=header.readUInt32BE(0)*channels+1;
  const chunks=[];
  for(let at=8;at+12<=png.length;){
    const size=png.readUInt32BE(at);
    if(png.toString('ascii',at+4,at+8)==='IDAT')chunks.push(png.subarray(at+8,at+8+size));
    at+=12+size;
  }
  const rows=inflateSync(Buffer.concat(chunks));
  for(let y=0;y<rows.length;y+=stride){
    const filter=rows[y];rows[y]=0;
    for(let x=1;x<stride;x++){
      const i=y+x,a=x>channels?rows[i-channels]:0,b=y?rows[i-stride]:0;
      const c=y&&x>channels?rows[i-stride-channels]:0;
      let predict=0;
      if(filter===1)predict=a;
      if(filter===2)predict=b;
      if(filter===3)predict=(a+b)>>1;
      if(filter===4){
        const pa=Math.abs(b-c),pb=Math.abs(a-c),pc=Math.abs(a+b-2*c);
        predict=pa<=pb&&pa<=pc?a:pb<=pc?b:c;
      }
      rows[i]+=predict;
    }
  }
  for(let y=0;y<rows.length;y+=stride)for(let x=1;x<stride;x++){
    if(channels===4&&x%4===0)continue;
    const i=y+x;
    rows[i]=Math.max(0,Math.min(255,rows[i]+amount));
  }
  return Buffer.concat([png.subarray(0,8),pngChunk('IHDR',header),pngChunk('IDAT',deflateSync(rows)),pngChunk('IEND',Buffer.alloc(0))]);
}
async function upstream(url,{body,signal,method,headers}) {
  if(url.endsWith('/contents/generations/tasks') && method==='POST'){
    const input=JSON.parse(body);
    calls.push({type:'video',audio:input.generate_audio,role:input.content[1]?.role});
    await wait(responseDelay,undefined,{signal});
    return Response.json({id:'task-local-fixture'});
  }
  if(url.endsWith('/tasks/task-local-fixture'))return Response.json({status:'succeeded',
    content:{video_url:'https://demo.tos-cn-beijing.volces.com/fixture.mp4'}});
  if(url==='https://demo.tos-cn-beijing.volces.com/fixture.mp4' && !headers.authorization)
    return new Response(await readFile(new URL('./fixture-silent.mp4',import.meta.url)));
  if (method === 'GET') {
    calls.push({type:'directory',host:new URL(url).hostname});
    const outcome=probePlan.shift();
    if (outcome === 'empty') return Response.json({data:[]});
    if (outcome === 'denied') return new Response(null,{status:403});
    if (outcome === 'timeout') await wait(8000,undefined,{signal});
    return Response.json({data:['gpt-image-2.6-flare','gpt-5.4-mini-2026-03-17','unverified-custom-model'].map(id=>({id}))});
  }
  const args = body instanceof FormData ? Object.fromEntries(body) : JSON.parse(body);
  const images = Array.isArray(args.image) ? args.image : [args.image];
  const pngInput = images.every(image => typeof image === 'string' && image.startsWith('data:image/png;base64,'));
  calls.push({type:'execution',host:new URL(url).hostname, model:args.model,
    ...(pngInput && {imageDigests:images.map(image => createHash('sha256')
      .update(Buffer.from(image.split(',')[1],'base64')).digest('hex')),prompt:args.prompt}),
    account:fixtureAccounts.findIndex(tag=>'Bearer '+tag===headers.authorization)});
  await wait(responseDelay,undefined,{signal});
  if (url.endsWith('responses')) return Response.json({status:'completed',output:[
    {content:[{type:'output_text',text:JSON.stringify({title:'测试结构',nodes:[
      {kind:'rect',text:'入口'}, {kind:'ellipse',text:'检查'}, {kind:'text',text:'交付'},
    ]})}]},
  ]});
  if (args.model === 'doubao-seedream-4-0-20260415' && args.sequential_image_generation !== 'disabled') {
    return new Response(null,{status:400});
  }
  const [width,height] = args.size.split('x').map(Number);
  const value = args.prompt.startsWith('合成长边冲突') ? 18 :
    args.prompt.includes('深陶土红') || args.prompt.includes('紧凑型手枪替换') ? 146 : 166;
  const editGuide=pngInput&&args.prompt.includes('选区引导图说明');
  // The guided editing fixture retains input content for task and preservation tests.
  // The explicit conflict fixture still returns a deliberately incompatible image.
  const result=editGuide&&value!==18?adjustFixturePNG(images[0].split(',')[1],value===146?24:-24):solidPNG(width,height,value);
  return Response.json({data:[{b64_json:result.toString('base64')}]},
    {headers:{'x-request-id':'browser-test-fixture'}});
}
const env={ARK_API_KEY:'test-placeholder',OPENAI_API_KEY:'test-placeholder',
  ZENO_MAX_PAID_CALLS:'5',ZENO_OPENAI_RESERVE_USD:'.25',ZENO_TEXT_RESERVE_USD:'.02'};
const port=Number(process.env.PORT||4182);
const server=createZenoServer({directory,env:managed ? {} : env,upstream});
server.prependListener('request',(_request,response)=>response.setHeader('x-zeno-fixture','1'));
if (managed) {
  const app = server.listeners('request').at(-1);
  server.removeListener('request',app);
  server.on('request',(request,response)=>{
    if (request.method === 'GET' && request.url === '/fixture-calls') {
      response.writeHead(200,{'content-type':'application/json','cache-control':'no-store'});
      return response.end(JSON.stringify(calls));
    }
    return app(request,response);
  });
}
server.listen(port,'127.0.0.1',()=>console.log('Fixture only: http://127.0.0.1:'+port));
