import {examples,sceneCanvas,makeScene,coverArt,sceneRegions} from './scenes.js';
import {caseProof,studySheet} from './case-art.js';
import {loadImage,drawAnnotations} from './visual.js';
import {orderedVersions} from './edit-stack.js';
import {bounds} from './model.js';
import {pngBlob} from './precision.js';

export function showScenes({openModal,newProject,toast}){
  if(!openModal('创作示例','<p class="scene-intro">从参考与构图看到校样和交付。选一件作品，翻阅制作过程，或打开独立画布动手改一版。</p><div class="scene-grid"></div>',true))return;
  const grid=document.querySelector('.scene-grid');
  for(const scene of examples){
    const button=document.createElement('button');
    button.type='button';button.dataset.scene=scene.id;
    button.innerHTML='<small>'+scene.format+'</small><strong>'+scene.name+'</strong><span>'+scene.hint+'</span><b class="scene-open">查看制作过程 →</b>';
    const art=document.createElement('div');
    art.className='scene-art cover-'+scene.id;
    coverArt(scene).then(canvas=>art.append(canvas)).catch(error=>toast(error.message));
    button.prepend(art);
    button.onclick=()=>showCase({scene,openModal,toast,
      back:()=>showScenes({openModal,newProject,toast}),
      open:async host=>{const p=await makeScene(scene);if(host.isConnected)await newProject(p);}});
    grid.append(button);
  }
}

const stageIds=['scene_ref','scene_draft','scene_art','scene_proof'];

async function stageVisual(scene,index,images,result){
  if(index===3&&result)return caseProof(scene.id,await loadImage(result.src));
  if(index===2){
    const source=images?.get('scene_art');
    const art=source?await loadImage(source.src):scene.image?await loadImage(scene.image):sceneCanvas(scene);
    const canvas=document.createElement('canvas');
    canvas.width=art.width;canvas.height=art.height;
    const c=canvas.getContext('2d');
    c.drawImage(art,0,0);
    const marks=(source?.annotations||sceneRegions(scene)).map(a=>({...a,color:a.role==='protect'?'#a48bff':'#8de354'}));
    drawAnnotations(c,marks,canvas.width,canvas.height);
    return canvas;
  }
  if(images){
    const obj=images.get(stageIds[index]);
    if(obj)return loadImage(obj.src);
  }
  if(index===3)return coverArt(scene);
  if(index===1)return studySheet(scene.id,true);
  return scene.image?loadImage('assets/sunlit-pine.jpg'):studySheet(scene.id);
}

export function showCase({scene,openModal,toast,back,open,images,result,actions,related,initial=0}){
  if(!openModal(scene.name,`<div class="case-reader"><figure><div class="case-stage"></div><figcaption></figcaption></figure>
    <div class="case-story"><p class="case-format">${scene.format}</p><p class="case-brief">${scene.hint}</p>
    <nav aria-label="制作步骤">${scene.steps.map(([phase],i)=>`<button type="button" data-step="${i}">${i+1}　${phase}</button>`).join('')}</nav>
    <div class="case-copy" aria-live="polite"><h3></h3><p></p></div>
    <div class="case-actions"><button type="button" class="primary-btn" data-case-action></button>
    <button type="button" class="secondary-btn" data-case-extra hidden></button></div></div></div>`,true))return;
  const host=document.querySelector('.case-reader'),stage=host.querySelector('.case-stage');
  const main=host.querySelector('[data-case-action]'),extra=host.querySelector('[data-case-extra]');
  let generation=0;
  async function select(index){
    const token=++generation;
    const [phase,title,body]=scene.steps[index];
    for(const button of host.querySelectorAll('[data-step]')){
      button.setAttribute('aria-pressed',String(Number(button.dataset.step)===index));
    }
    host.querySelector('h3').textContent=title;
    host.querySelector('.case-copy p').textContent=body;
    host.querySelector('figcaption').textContent=index===3?(result?'排版来源 · '+result.title:'预置样张 · '+scene.deliverable):phase+'稿 · '+scene.name;
    main.textContent=open?'打开独立工作画布':['核对引用素材','查看构图稿','预览编辑请求','下载这张 PNG'][index];
    if(!open&&index===2&&result)main.textContent='对照校样与原图';
    const extraAction=back?['返回作品列表',back]:related?.[index];
    extra.hidden=!extraAction;
    if(extraAction){
      extra.textContent=extraAction[0];
      extra.onclick=async()=>{try{await extraAction[1]();}catch(error){toast(error.message);}};
    }
    main.disabled=true;
    stage.replaceChildren();
    try{
      const art=await stageVisual(scene,index,images,result);
      if(token!==generation||!host.isConnected)return;
      art.setAttribute('role','img');art.setAttribute('aria-label',title);
      stage.append(art);
      main.disabled=false;
      main.onclick=async()=>{
        main.disabled=true;
        try{if(open)await open(host);else await actions[index](art);}
        catch(error){toast(error.message);}
        finally{if(token===generation)main.disabled=false;}
      };
    }catch(error){
      if(token===generation&&host.isConnected)stage.textContent=error.message;
    }
  }
  host.querySelector('nav').onclick=e=>{
    const button=e.target.closest('[data-step]');
    if(button)void select(Number(button.dataset.step));
  };
  void select(initial);
}

export function showLibrary({project,openModal,esc,closeModal,toggle,pick,refer,applyPrompt,sketch}){
  const entries=orderedVersions(project);
  const favorites=new Set(Array.isArray(project.settings.favorites)?project.settings.favorites:[]);
  if(!openModal('项目素材库',`<div class="library-tools">
    <input type="search" aria-label="搜索素材" placeholder="搜索名称、指令或模型" maxlength="160"/>
    <select aria-label="筛选素材"><option value="all">全部图像</option><option value="star">收藏</option><option value="result">创作结果</option></select>
    ${sketch?'<button class="secondary-btn" data-sketch>将所选草图转为参考图</button>':''}
    </div><div class="library-grid"></div><details class="library-prompts"><summary>指令模板</summary>
    ${examples.map(scene=>`<button class="menu-row" data-preset="${scene.id}">${scene.prompt}</button>`).join('')}</details>`,true))return;
  const tools=document.querySelector('.library-tools');
  const grid=document.querySelector('.library-grid');
  const input=tools.querySelector('input'),filter=tools.querySelector('select');
  let limit=36;
  function refresh(){
    const query=input.value.trim().toLowerCase();
    const found=entries.filter(({object:o,record})=>
      (filter.value==='all'||(filter.value==='star'?favorites.has(o.id):!!record))&&
      [o.title,record?.request.prompt,record?.request.target?.upstreamModel,record?.request.model]
        .some(value=>String(value??'').toLowerCase().includes(query)));
    grid.innerHTML=found.slice(0,limit).map(({object:o,record},index)=>`
      <article data-index="${index}"><button data-use="pick" title="定位或恢复版本"><img loading="lazy" alt="" src="${esc(o.src)}">
      <strong>${esc(o.title||'图片')}</strong></button>
      <small>${o.pixelWidth} × ${o.pixelHeight}${o.mock?' · MOCK':o.demo?' · 示例':''}</small>
      <div><button data-use="star" aria-label="收藏" aria-pressed="${favorites.has(o.id)}">${favorites.has(o.id)?'★':'☆'}</button>
      <button data-use="ref">引用</button>${record?.request.prompt?'<button data-use="prompt">用此指令</button>':''}</div></article>`).join('')||
      '<p class="muted">没有匹配的图像</p>';
    if(found.length>limit)grid.insertAdjacentHTML('beforeend','<button class="secondary-btn" data-use="more">加载更多</button>');
    grid.onclick=event=>{
      const action=event.target.closest('button')?.dataset.use;
      if(!action)return;
      if(action==='more'){limit+=36;refresh();return;}
      const {object,record}=found[Number(event.target.closest('article').dataset.index)];
      if(action==='star'){
        const next=new Set(favorites);
        if(!next.delete(object.id))next.add(object.id);
        if(toggle([...next])){favorites.clear();for(const id of next)favorites.add(id);refresh();}
        return;
      }
      closeModal();
      if(action==='pick')pick(object.id);
      if(action==='ref')refer(object.id);
      if(action==='prompt')applyPrompt(record.request.prompt);
    };
  }
  input.oninput=filter.onchange=()=>{limit=36;refresh();};
  tools.querySelector('[data-sketch]')?.addEventListener('click',()=>{closeModal();sketch();});
  document.querySelector('.library-prompts').onclick=event=>{
    const scene=examples.find(item=>item.id===event.target.dataset.preset);
    if(scene){closeModal();applyPrompt(scene.prompt);}
  };
  refresh();input.focus();
}

export const sketchShapes=objects=>objects.filter(o=>['stroke','arrow','rect','ellipse'].includes(o.kind));

// Only explicitly selected vector marks enter the PNG. Never capture the viewport or UI.
export async function renderSketch(marks){
  if(!marks.length)throw Error('请先选择画笔、箭头、矩形或椭圆');
  const b=bounds(marks),scale=1400/Math.max(b.w,b.h,1);
  const canvas=document.createElement('canvas');
  canvas.width=Math.ceil(b.w*scale)+80;canvas.height=Math.ceil(b.h*scale)+80;
  const c=canvas.getContext('2d');
  c.fillStyle='#fff';c.fillRect(0,0,canvas.width,canvas.height);
  c.translate(40,40);c.scale(scale,scale);c.translate(-b.x,-b.y);
  c.lineWidth=5/scale;c.strokeStyle='#151a18';c.lineJoin='round';c.lineCap='round';
  for(const o of marks){
    c.beginPath();
    if(o.kind==='rect')c.rect(o.x,o.y,o.w,o.h);
    else if(o.kind==='ellipse')c.ellipse(o.x+o.w/2,o.y+o.h/2,o.w/2,o.h/2,0,0,Math.PI*2);
    else{
      const path=(o.points||[[0,0],[1,1]]).map(([x,y])=>[o.x+x*o.w,o.y+y*o.h]);
      for(const point of path)c.lineTo(...point);
      if(o.kind==='arrow'&&path.length>1){
        const [x,y]=path.at(-1),[u,v]=path.at(-2),angle=Math.atan2(y-v,x-u);
        for(const a of [angle-.5,angle+.5]){c.moveTo(x,y);c.lineTo(x-25*Math.cos(a)/scale,y-25*Math.sin(a)/scale);}
      }
    }
    c.stroke();
  }
  return new File([await pngBlob(canvas)],'构图草稿.png',{type:'image/png'});
}
