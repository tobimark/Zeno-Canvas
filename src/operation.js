import {imageSize,profileOf} from './registry.js';
import {selectionBounds} from './visual.js';

export const operationLabels = {
  'image.generate':'整图生成','image.edit':'局部编辑','text.generate':'文本卡片',
  'video.generate':'图生视频',diagram:'结构图',layout:'整理布局'
};
export const MAX_GATEWAY_JOB_BYTES = 96 * 1024;
const uploadEnvelopeBytes = 1024;

const isArea = item => item.role!=='protect' && !['point','arrow'].includes(item.type);
export function resolveOperation(mode,model,source) {
  if (mode!=='auto') return mode;
  if (model?.operations?.length===1) return model.operations[0];
  if (profileOf(model)==='openai-text' || (model?.operations?.includes('text.generate') &&
      !model.operations.includes('image.generate'))) return 'text.generate';
  if (source) return 'image.edit';
  return profileOf(model)==='mock'?'text.generate':'image.generate';
}

export function fitTransport(width,height,canvasWidth,canvasHeight) {
  const scale = Math.min(canvasWidth/width,canvasHeight/height);
  const fitWidth = Math.max(1,Math.round(width*scale));
  const fitHeight = Math.max(1,Math.round(height*scale));
  return {x:Math.floor((canvasWidth-fitWidth)/2),y:Math.floor((canvasHeight-fitHeight)/2),
    width:fitWidth,height:fitHeight,canvasWidth,canvasHeight};
}

export function modernBindings(annotations,refs,fit,width,height) {
  return annotations.filter(annotation=>annotation.role!=='protect').map(annotation=>{
    const point = annotation.type==='arrow'?annotation.points.at(-1):[annotation.x,annotation.y];
    const isPoint = ['point','arrow'].includes(annotation.type);
    const b = isPoint?{x:point[0],y:point[1],w:0,h:0}:selectionBounds(annotation,width,height);
    return {kind:isPoint?'point':'bbox',region:[
      (fit.x+b.x*fit.width)/fit.canvasWidth,(fit.y+b.y*fit.height)/fit.canvasHeight,
      b.w*fit.width/fit.canvasWidth,b.h*fit.height/fit.canvasHeight
    ].map(n=>Math.max(0,Math.min(1,+n.toFixed(5)))),
    intent:annotation.intent||'',
    referenceSlots:[...new Set((annotation.referenceIds||[]).map(id=>refs.indexOf(id)+2))]};
  });
}

// The provider gets one placement hint for the drawing. Local compositing and
// the native alpha mask keep the full brush paths, including closed interiors.
export function providerAnnotations(annotations,width,height) {
  const isSketch = a => a.outpaintSketchMask === true && a.role === 'edit' &&
    (a.type === 'brush' || a.type === 'lasso') && !a.intent && !a.referenceIds?.length;
  const strokes = annotations.filter(isSketch);
  if (!strokes.length) return annotations;
  let left=1, top=1, right=0, bottom=0;
  for (const stroke of strokes) {
    const b=selectionBounds(stroke,width,height);
    left=Math.min(left,b.x); top=Math.min(top,b.y);
    right=Math.max(right,b.x+b.w); bottom=Math.max(bottom,b.y+b.h);
  }
  return [...annotations.filter(a=>!isSketch(a)),{
    type:'rect',role:'edit',x:left,y:top,w:right-left,h:bottom-top
  }];
}

function areaConflict(annotations,width,height) {
  const intended = annotations.filter(a=>isArea(a)&&(a.intent||a.referenceIds?.length)).map(a=>({
    box:selectionBounds(a,width,height),
    intent:JSON.stringify([a.intent||'',[...new Set(a.referenceIds||[])].sort()])
  }));
  return intended.some(({box:a,intent},index)=>intended.slice(index+1).some(({box:b,intent:other})=>
    intent!==other && a.x<b.x+b.w && b.x<a.x+a.w && a.y<b.y+b.h && b.y<a.y+a.h));
}

export function providerPrompt(request, profile = request.model) {
  const lines = [request.prompt];
  if (request.creativeContext) lines.push('项目风格与约束：'+request.creativeContext);
  for (const note of request.context) {
    if (note.kind!=='image' && note.text) lines.push(note.title+'：'+note.text);
  }
  for (const binding of request.bindings||[]) {
    const area=binding.region;
    const intent = binding.intent+(binding.referenceSlots?.length?'，参考图 '+binding.referenceSlots.join('、'):'');
    if (profileOf(profile)==='seedream') {
      const [x,y,w,h]=area;
      const coords=(binding.kind==='point'?[x,y]:[x,y,x+w,y+h]).map(n=>Math.max(0,Math.min(999,Math.round(n*999))));
      const type=binding.kind==='point'?'point':'bbox';
      lines.push('图1<'+type+'>'+coords.join(' ')+'</'+type+'>：'+intent);
    } else {
      lines.push('编辑区域（以第一张图左上角为原点，相对边界 x/y/w/h）['+area.join(', ')+']：'+intent);
    }
  }
  const input = lines.join('\n');
  const prompt = request.planVersion===1?input:input.slice(0,7500);
  return request.operation==='image.edit'
    ?prompt+'\n仅在第一张图的指定区域编辑，保持原构图、位置与边缘对齐。保留指定区域以外的内容。后续图片仅作参考。'
    :prompt;
}

function addOutpaintGuide(request,model,source) {
  const guide=request.canvasGuide;
  if (request.outpaintGuideReference || guide?.separate!==true || !guide.paths?.length ||
      request.operation!=='image.edit' || !['seedream-4','seedream'].includes(profileOf(model)) ||
      request.referenceIds.length>=model.references || request.context.length+2>30) return request;
  const occupied=new Set([...request.referenceIds,...request.context.map(item=>item.id)]);
  const prefix='outpaint-guide-'+request.id;
  let id=prefix, suffix=0;
  while (occupied.has(id) || occupied.has(id+'-note')) id=prefix+'-'+(++suffix);
  const slot=request.referenceIds.length+2;
  const {fit}=request.plan;
  let left=1, top=1, right=0, bottom=0;
  for (const path of guide.paths) for (const point of path) {
    left=Math.min(left,point.x); right=Math.max(right,point.x);
    top=Math.min(top,point.y); bottom=Math.max(bottom,point.y);
  }
  const horizontal=x=>Math.round(100*(fit.x+x*fit.width)/fit.canvasWidth);
  const vertical=y=>Math.round(100*(fit.y+y*fit.height)/fit.canvasHeight);
  const text=`以图1的干净底图为成品底稿，保留构图、文字和画幅。图${slot}与图1同尺寸，叠加的手绘线仅用于定位主体和标明大小。草图从左往右位于画幅的${horizontal(left)}%至${horizontal(right)}%，从上往下位于${vertical(top)}%至${vertical(bottom)}%。结合用户要求识别主体，在该位置按草图比例重新绘制完整剪影。按照图1的画风给主体各部分铺出其应有的颜色或材质，画出内部细节，用户指定的主体颜色应覆盖相应的面。若用户明确要求线稿，则遵循其要求。不要描摹草稿线或留下草稿痕迹。`;
  return {...request,outpaintGuideReference:id,referenceIds:[...request.referenceIds,id],context:[...request.context,
    {id,kind:'image',title:'扩画位置草图',assetId:id,pixelWidth:source.pixelWidth,pixelHeight:source.pixelHeight},
    {id:id+'-note',kind:'note',title:'扩画草图说明',text}]};
}

function finishPlan(plan,model,annotations) {
  const {canvasGuide,outpaintGuideReference,outpaintSourceId,outpaintSettings,selectionGuidance,...wireRequest}=plan.request;
  const bindings=wireRequest.plan?.bindings;
  const prompt=providerPrompt({...wireRequest,bindings},model);
  if (prompt.length>7500) return {...plan,providerPrompt:prompt,error:'发送内容超过 7,500 字符，请缩短指令或引用文本'};
  const packed={...wireRequest,annotations,bindings};
  if (new TextEncoder().encode(JSON.stringify(packed)).length>MAX_GATEWAY_JOB_BYTES-uploadEnvelopeBytes) {
    return {...plan,providerPrompt:prompt,error:'选区路径或上下文过长，请简化本轮请求'};
  }
  return {...plan,providerPrompt:prompt};
}

export function buildOperationPlan(request,model,source,{guideSelection=false}={}) {
  const areas = request.annotations.filter(isArea);
  const plan = {request:{...request,planVersion:1},areaCount:areas.length,error:null};
  const reject = message=>({...plan,error:message});
  if (!model?.operations.includes(request.operation)) return reject('请选择模型支持的任务类型');
  if (request.operation==='video.generate' && (request.referenceIds.length!==1 || request.sourceId ||
      request.annotations.length || request.context.length!==1 || request.context[0].kind!=='image' ||
      request.context[0].id!==request.referenceIds[0])) return reject('请选择一张首帧图片并移除其他引用');
  if (profileOf(model)==='compatible-vision' && !request.referenceIds.length) return reject('请引用至少一张图片进行视觉理解');
  if (request.operation==='image.edit' && !source) return reject('请先设置编辑目标');
  if (request.operation==='image.edit' && !areas.length) return reject('请绘制编辑区，或明确切换到整图生成');
  if (request.operation==='layout' && request.context.length<2) return reject('请至少选择两个对象');
  if (model.id==='mock') return plan;
  if (request.referenceIds.length>model.references) return reject('当前模型最多接收 '+model.references+' 张参考图');
  if (request.context.length>30 || request.context.some(o=>o.title.length>120 || o.text?.length>2000)) {
    return reject('请减少引用对象或缩短引用文本');
  }
  let transmittedAnnotations=request.annotations;
  if (request.operation==='image.edit') {
    const width=source.pixelWidth,height=source.pixelHeight;
    transmittedAnnotations=providerAnnotations(request.annotations,width,height);
    const bindings=transmittedAnnotations.filter(item=>item.role!=='protect');
    if (bindings.length>20) return reject('外部模型最多接收 20 条区域绑定，请减少本轮区域');
    if (bindings.some(item=>(item.referenceIds||[]).some(id=>!request.referenceIds.includes(id)))) {
      return reject('区域引用缺失或不是图片，请修订区域绑定');
    }
    if (areaConflict(bindings,width,height)) return reject('区域指令或参考不同，且范围可能重叠。请分开选区或分轮执行');
    const transportSize=imageSize(model,request.output.ratio,width,height);
    const fit=fitTransport(width,height,...transportSize);
    plan.request.plan={transportSize,fit,bindings:modernBindings(bindings,request.referenceIds,fit,width,height)};
  }
  const withGuide=addOutpaintGuide(plan.request,model,source);
  if (withGuide!==plan.request) {
    const guidedPlan=finishPlan({...plan,request:withGuide},model,transmittedAnnotations);
    if (!guidedPlan.error) return guidedPlan;
  }
  if(guideSelection&&request.operation==='image.edit'&&!request.outpaintSourceId&&!request.canvasGuide&&
      !source?.outpaintAreaId&&['seedream-4','seedream'].includes(profileOf(model))){
    const checked={...plan.request,selectionGuidance:{version:1}};
    if(request.referenceIds.length<model.references&&request.context.length<=28){
      const occupied=new Set([...request.referenceIds,...request.context.map(item=>item.id)]);
      let id='selection-guide';
      for(let suffix=2;occupied.has(id)||occupied.has(id+'-note');suffix++)id='selection-guide-'+suffix;
      const slot=request.referenceIds.length+2;
      const text='图1是原图，也是最终构图的唯一底稿。图'+slot+'和图1完全等大对齐，仅用于定位。'+
        '图'+slot+'的绿色覆盖范围才允许修改，暗色范围保留图1。保持图1的取景、光照、视角和未编辑内容。'+
        '新增或替换的物体必须完整落在绿色区域内，给边缘留出一圈原图的自然过渡。'+
        '轮廓会触及暗色范围时，在绿色范围内缩小或挪动物体，保持其形状完整。'+
        '最终画面只使用图1和创作指令的颜色，去掉绿色和暗色辅助标记。';
      const guided={...checked,selectionGuidance:{version:1,guideId:id},
        referenceIds:[...checked.referenceIds,id],context:[...checked.context,
          {id,kind:'image',title:'有效选区引导',assetId:id,pixelWidth:source.pixelWidth,pixelHeight:source.pixelHeight},
          {id:id+'-note',kind:'note',title:'选区引导图说明',text}]};
      const guidedPlan=finishPlan({...plan,request:guided},model,transmittedAnnotations);
      if(!guidedPlan.error)return guidedPlan;
    }
    return finishPlan({...plan,request:checked},model,transmittedAnnotations);
  }
  return finishPlan(plan,model,transmittedAnnotations);
}
