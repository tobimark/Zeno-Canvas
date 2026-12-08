import {setTimeout as delay} from 'node:timers/promises';

const endpoint='https://ark.cn-beijing.volces.com/api/v3/contents/generations/tasks';
const maxBytes=96*1024*1024;

async function readBounded(response,limit) {
  if(!response.ok || !response.body || Number(response.headers.get('content-length'))>limit){
    await response.body?.cancel();
    throw Error('视频请求失败或超过大小限制');
  }
  const chunks=[];
  let total=0;
  for await (const chunk of response.body) {
    total+=chunk.length;
    if(total>limit)throw Error('视频响应超过大小限制');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks,total);
}

// Keep signed download URLs and credentials out of the job ledger and client errors.
export async function generateVideo({request,provider,images,signal,upstream,pollMs=4000}){
  if(request.operation!=='video.generate'||images.length!==1||!provider.key||!provider.model)
    throw Error('图生视频需要一个首帧和已授权的模型');
  const send=upstream || fetch;
  async function ark(path,body){
    const headers={authorization:'Bearer '+provider.key,'content-type':'application/json'};
    const response=await send(endpoint+path,{method:body?'POST':'GET',signal,headers,redirect:'error',
      ...(body && {body:JSON.stringify(body)})});
    const buffer=await readBounded(response,1024*1024);
    try{return JSON.parse(buffer.toString());}catch{throw Error('视频服务响应无效');}
  }
  const {id}=await ark('',{model:provider.model,generate_audio:false,duration:5,ratio:'adaptive',
    resolution:'720p',watermark:true,content:[
      {type:'text',text:[request.prompt,request.creativeContext].filter(Boolean).join('\n')},
      {type:'image_url',role:'first_frame',image_url:{url:'data:image/png;base64,'+images[0].toString('base64')}},
    ]});
  if(typeof id!=='string'||!/^[-a-zA-Z0-9_]{1,128}$/.test(id)||id.includes(provider.key))throw Error('视频任务编号无效');
  for(;;){
    signal.throwIfAborted();
    const result=await ark('/'+id);
    if(['queued','running'].includes(result.status)){await delay(pollMs,null,{signal});continue;}
    if(result.status!=='succeeded')throw Error('视频生成未成功，请检查模型权限或输入素材');
    let url;
    try{url=new URL(result.content.video_url);}catch{throw Error('视频地址无效');}
    if(url.protocol!=='https:'||url.port||url.username||url.password||
       !/\.(volces\.com|volccdn\.com|volcengine\.com)$/.test(url.hostname))throw Error('未受信任的视频来源');
    const download=upstream || (await import('./public-https.mjs')).publicRequest;
    const bytes=await readBounded(await download(url.href,{signal,method:'GET',redirect:'error',headers:{}}),maxBytes);
    if(bytes.length<16||bytes.toString('ascii',4,8)!=='ftyp')throw Error('视频格式无效');
    return {bytes,contentType:'video/mp4',providerRequestId:id};
  }
}
