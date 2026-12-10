import {examples,sceneCanvas,makeScene} from './scenes.js';
import {orderedVersions} from './edit-stack.js';
import {bounds} from './model.js';
import {pngBlob} from './precision.js';

export function showScenes({openModal,newProject,toast}){
  if(!openModal('创作示例','<p class="scene-intro">选一个想试的任务。每次打开都会创建独立副本，已备好选区和指令。默认用免费的本地模拟练习。</p><div class="scene-grid"></div>',true))return;
  const grid=document.querySelector('.scene-grid');
  for(const scene of examples){
    const button=document.createElement('button');
    button.type='button';button.dataset.scene=scene.id;
    button.innerHTML='<strong>'+scene.name+'</strong><span>'+scene.hint+'</span><b class="scene-open">'+scene.lesson+' →</b>';
    const art=document.createElement('div');
    art.className='scene-art';
    if(scene.image){
      const photo=new Image();photo.src=scene.image;photo.alt='';
      art.append(photo);
    }else art.append(sceneCanvas(scene,0,.5));
    button.prepend(art);
    button.onclick=async()=>{
      if(grid.inert)return;
      grid.inert=true;
      try{
        const project=await makeScene(scene);
        if(grid.isConnected)await newProject(project);
      }catch(error){toast(error.message);}
      finally{grid.inert=false;}
    };
    grid.append(button);
  }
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
