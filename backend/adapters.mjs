import {imageSize} from '../src/registry.js';

const openai = 'https://api.openai.com/v1';
const ark = 'https://ark.cn-beijing.volces.com/api/v3';

export function paidProviders(env) {
  const dollars = key => Number(env[key]) > 0 && Number.isFinite(Number(env[key])) ? Number(env[key]) : null;
  return {
    seedream:{key:env.ARK_API_KEY, model:'doubao-seedream-5-0-flash-260915', reserve:0.12, currency:'CNY', priceSource:'published-price'},
    'seedream-4':{key:env.ARK_API_KEY, model:'doubao-seedream-4-0-20260415', reserve:0.20, currency:'CNY', priceSource:'published-price'},
    openai:{key:env.OPENAI_API_KEY, model:'gpt-image-2.6-flare', reserve:dollars('ZENO_OPENAI_RESERVE_USD'), currency:'USD'},
    'openai-text':{key:env.OPENAI_API_KEY, model:'gpt-5.4-mini-2026-03-17', reserve:dollars('ZENO_TEXT_RESERVE_USD'), currency:'USD'},
  };
}

function summarize(request) {
  const lines = [request.prompt];
  if (request.creativeContext) lines.push('项目风格与约束：' + request.creativeContext);
  const notes = request.context.filter(item => item.kind !== 'image' && item.text);
  for (const note of notes) lines.push(note.title + '：' + note.text);
  if (request.bindings?.length) {
    for (const binding of request.bindings) {
      const area = binding.region;
      if (request.model === 'seedream') {
        const [x,y,w,h] = area;
        const coord = value => Math.max(0,Math.min(999,Math.round(value * 999)));
        const token = binding.kind === 'point' ? 'point' : 'bbox';
        const values = token === 'point' ? [x,y] : [x,y,x+w,y+h];
        lines.push(`图1<${token}>${values.map(coord).join(' ')}</${token}>：${binding.intent}`);
      } else {
        lines.push(`编辑区域（以第一张图左上角为原点，相对边界 x/y/w/h）[${area.join(', ')}]：${binding.intent}`);
      }
    }
  }
  return lines.join('\n').slice(0, 7500);
}

const asPNG = bytes => 'data:image/png;base64,' + bytes.toString('base64');

const schema = {
  type:'object', additionalProperties:false, required:['title','nodes'],
  properties:{
    title:{type:'string'},
    nodes:{type:'array', minItems:1, maxItems:12, items:{
      type:'object', additionalProperties:false, required:['kind','text'],
      properties:{kind:{type:'string',enum:['text','rect','ellipse']},text:{type:'string'}},
    }},
  },
};

export function validateNodes(value) {
  if (!value || typeof value.title !== 'string' || value.title.length > 120 || !Array.isArray(value.nodes) ||
      value.nodes.length < 1 || value.nodes.length > 12 || !value.nodes.every(node =>
        node && ['text','rect','ellipse'].includes(node.kind) && typeof node.text === 'string' && node.text.length <= 800)) {
    throw Error('模型返回了无效的画布对象');
  }
  return {type:'nodes', title:value.title, nodes:value.nodes.map(({kind,text}) => ({kind,text}))};
}

export function mapUpstream(request, provider, images, mask) {
  let prompt = summarize(request);
  if (request.operation === 'image.edit') {
    prompt += '\n仅在第一张图的指定区域编辑，保持原构图、位置与边缘对齐。第一张图的留白边栏保持原样。后续图片仅作参考。';
  }
  if (request.model === 'openai-text') {
    return {url:openai + '/responses', body:{
      model:provider.model, store:false, max_output_tokens:1600,
      input:[{role:'developer',content:'Create editable canvas nodes from the user request. Return up to 12 simple text, rectangle, or ellipse nodes. The application handles placement and grouping. Use plain text.'},
        {role:'user',content:(request.operation === 'diagram' ? '创建图形流程，' : '创建文本卡片，') + prompt}],
      text:{format:{type:'json_schema',name:'canvas_nodes',strict:true,schema}},
    }};
  }
  const size = request.transportSize?.join('x') || imageSize(request.model, request.output.ratio).join('x');
  if (request.model === 'seedream' || request.model === 'seedream-4') {
    return {url:ark + '/images/generations', body:{
      model:provider.model, prompt, size, response_format:'b64_json', watermark:false,
      ...(request.model === 'seedream-4' && {sequential_image_generation:'disabled'}),
      ...(images.length && {image:images.length === 1 ? asPNG(images[0]) : images.map(asPNG)}),
    }};
  }
  const imageParameters = {model:provider.model, prompt, size, quality:'low', complexity:'low', n:1, output_format:'png'};
  if (!images.length) return {url:openai + '/images/generations', body:imageParameters};
  const form = new FormData();
  for (const [name, value] of Object.entries(imageParameters)) form.set(name, String(value));
  for (const [i, image] of images.entries()) form.append('image[]', new Blob([image], {type:'image/png'}), 'input-' + i + '.png');
  if (mask) form.append('mask', new Blob([mask], {type:'image/png'}), 'mask.png');
  return {url:openai + '/images/edits', body:form};
}

export function resultFromUpstream(model, data) {
  if (model === 'openai-text') {
    if (data.status !== 'completed') throw Error('结构化输出未完成');
    const text = data.output?.flatMap(item => item.content || []).find(item => item.type === 'output_text')?.text;
    if (!text) throw Error('模型未返回可编辑内容');
    return validateNodes(JSON.parse(text));
  }
  const b64 = data.data?.[0]?.b64_json;
  if (typeof b64 !== 'string' || b64.length > 28_000_000) throw Error('模型未返回有效图片');
  const bytes = Buffer.from(b64, 'base64');
  const kind = bytes.subarray(0,8).equals(Buffer.from('89504e470d0a1a0a','hex')) ? 'png'
    : bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255 ? 'jpeg' : null;
  if (!kind || (data.data?.length !== 1)) throw Error('模型返回了不受支持的图片格式');
  return {type:'image', bytes, contentType:'image/' + kind};
}

export const providerError = status => ({
  400:'供应商拒绝了参数或输入内容', 401:'供应商凭据无效', 403:'当前供应商账户没有模型权限',
  404:'模型或供应商端点不可用', 413:'供应商拒绝了超限素材', 429:'供应商额度不足或触发限流',
})[status] || '供应商暂时不可用';

export async function callProvider(mapped, key, signal, request = fetch) {
  const multipart = mapped.body instanceof FormData;
  const response = await request(mapped.url, {
    method:'POST', signal, redirect:'error',
    headers:{authorization:'Bearer ' + key, ...(!multipart && {'content-type':'application/json'})},
    body:multipart ? mapped.body : JSON.stringify(mapped.body),
  });
  const providerRequestId = response.headers.get('x-request-id') || response.headers.get('x-tt-logid');
  if (!response.ok) return {error:providerError(response.status), providerRequestId};
  const decoder = new TextDecoder();
  let payload = '';
  for await (const chunk of response.body) {
    payload += decoder.decode(chunk, {stream:true});
    if (payload.length > 29_000_000) throw Error('供应商响应超过尺寸上限');
  }
  return {providerRequestId, data:JSON.parse(payload + decoder.decode())};
}
