export const MODELS = [
  {id:'mock', name:'Canvas Mock', provider:'本地模拟', ready:true, verification:'local',
    operations:['image.generate','image.edit','text.generate','diagram','layout'],
    detail:'确定性测试替身 · ¥0'},
  {id:'seedream', name:'Seedream 5.0 Flash', provider:'火山方舟', ready:false, verification:'documented',
    operations:['image.generate','image.edit'], mask:'system', references:3, currency:'CNY',
    detail:'参考图与坐标引导 · 本地蒙版合成'},
  {id:'seedream-4', name:'Seedream 4.0', provider:'火山方舟', ready:false, verification:'documented',
    operations:['image.generate','image.edit'], mask:'system', references:3, currency:'CNY',
    detail:'图生图提示 · 本地蒙版合成'},
  {id:'openai', name:'GPT Image 2.6 Flare', provider:'OpenAI', ready:false, verification:'documented',
    operations:['image.generate','image.edit'], mask:'native', references:3, currency:'USD',
    detail:'原生蒙版引导 · 本地蒙版合成'},
  {id:'openai-text', name:'GPT-5.4 mini', provider:'OpenAI', ready:false, verification:'documented',
    operations:['text.generate','diagram'], references:0, currency:'USD',
    detail:'结构化输出 · 可编辑画布对象'},
];

export const allowedRatios = ['auto', '1:1', '16:9', '9:16'];

export const profileOf = model => typeof model === 'string' ? model : model?.profileId || model?.id;

export function imageSize(model, ratio, width = 1, height = 1) {
  const profile = profileOf(model);
  const shape = ratio === 'auto' ? (width / height > 1.18 ? '16:9' : height / width > 1.18 ? '9:16' : '1:1') : ratio;
  const sizes = profile === 'seedream' || profile === 'seedream-4'
    ? {'1:1':[2048,2048], '16:9':[2048,1152], '9:16':[1152,2048]}
    : {'1:1':[1024,1024], '16:9':[1536,864], '9:16':[864,1536]};
  return sizes[shape];
}
