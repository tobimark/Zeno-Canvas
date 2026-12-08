import {assetForURL} from './assets.js';
import {checkSequence,mediaStore,packSequence,unpackSequence} from './media-store.js';
import {checkSize,inspectFiles,png,renderSequence,splitGif} from './media-render.js';

const markup = `
<header><h2 id="zm-title">动画与视频</h2><span data-id="status" role="status">读取本地媒体…</span>
<button data-action="backup" title="单独保存当前项目的帧序列和视频">备份媒体</button>
<button data-action="restore">恢复备份</button><button data-action="close" aria-label="关闭" title="关闭">✕</button></header>
<div class="zm-body">
  <aside>
    <button class="zm-add" data-action="import">＋ 导入图片或视频</button>
    <input data-id="files" type="file" accept="image/png,image/jpeg,image/gif,image/webp,video/mp4,video/webm" multiple hidden>
    <input data-id="archive" type="file" accept=".zenomedia" hidden>
    <section data-id="clips"></section>
    <h3>画布素材 <span data-id="total"></span></h3>
    <div data-id="library"></div>
  </aside>
  <div class="zm-main">
    <div class="zm-stage">
      <div data-id="empty"><strong>从第一帧开始</strong><p>点击左侧画布图片，或拖入一组图片、GIF 或视频。</p></div>
      <img data-id="preview" alt="当前帧" draggable="false" hidden>
      <video data-id="player" loop muted playsinline controls hidden></video>
    </div>
    <div class="zm-controls">
      <button data-action="play">▶ 播放</button>
      <span data-id="counter"></span>
      <span class="zm-grow" data-id="name"></span>
      <button data-action="split" hidden>GIF 拆帧</button>
      <button data-action="capture" hidden>截取当前帧</button>
      <button data-action="canvas">放回画布</button>
      <button data-action="download">下载原件</button>
      <button data-action="remove">移除</button>
    </div>
    <div class="zm-controls zm-line">
      <strong>序列帧</strong><span class="zm-grow" data-id="duration"></span>
      <button data-action="left" title="前移一帧">← 前移</button><button data-action="right" title="后移一帧">后移 →</button>
      <button data-action="duplicate">复制帧</button>
      <label>帧率 <input data-id="fps" aria-label="每秒帧数" type="number" min="1" max="30" step="1"> fps</label>
    </div>
    <div data-id="strip" aria-label="帧序列"></div>
  </div>
</div>
<footer><span class="zm-grow">按首帧比例等比适配，空白区域和透明背景填黑</span>
<label>最长边 <select data-id="size"><option value="640">640 px</option><option value="1280" selected>1280 px</option><option value="1920">1920 px</option><option value="8192">原始尺寸</option></select></label>
<select data-id="format" aria-label="导出格式"><option value="gif">GIF 动图</option><option value="zip">PNG 序列 · ZIP</option><option value="webm">WebM 视频</option></select>
<button class="zm-primary" data-action="export">导出序列</button><button data-action="cancel" hidden>取消</button></footer>`;

function download(blob,name) {
  const url=URL.createObjectURL(blob);
  const a=document.createElement('a');
  a.href=url;
  a.download=name;
  a.click();
  setTimeout(()=>URL.revokeObjectURL(url),60000);
}

function tile(src,title,select) {
  const button=document.createElement('button');
  button.title=title;
  if (src) {
    const img=document.createElement('img');
    img.loading='lazy';
    img.alt='';
    img.draggable=false;
    img.src=src;
    button.append(img);
  }
  const span=document.createElement('span');
  span.textContent=title;
  button.append(span);
  button.onclick=select;
  return button;
}

async function snapshot(source,name) {
  const canvas=document.createElement('canvas');
  const w=source.videoWidth || source.naturalWidth,h=source.videoHeight || source.naturalHeight;
  checkSize(w,h);
  canvas.width=w; canvas.height=h;
  canvas.getContext('2d').drawImage(source,0,0);
  return new File([await png(canvas)],name+'.png',{type:'image/png'});
}

export async function openMedia({projectId,images=[],onImport,video,frames=[],seedFrames}) {
  if (document.querySelector('dialog.zeno-media')) return;
  const dialog=document.createElement('dialog');
  dialog.className='zeno-media';
  dialog.setAttribute('aria-labelledby','zm-title');
  dialog.innerHTML=markup;
  const $=name=>dialog.querySelector('[data-id="'+name+'"]');
  const action=name=>dialog.querySelector('[data-action="'+name+'"]');
  const player=$('player'),preview=$('preview'),strip=$('strip');
  let state={frames:[],videos:[],fps:10},index=0,clip=-1,db,busy=false,cancelled=false,timer,ready=false;
  const urls=new Map();
  function url(file) {
    if (!urls.has(file)) urls.set(file,URL.createObjectURL(file));
    return urls.get(file);
  }
  function status(message,error=false) {
    $('status').textContent=message;
    $('status').classList.toggle('zm-error',error);
  }
  function stop() {
    clearInterval(timer);
    timer=undefined;
    action('play').textContent='▶ 播放';
    player.pause();
  }
  function focusItem() {
    const file=clip<0?state.frames[index]:state.videos[clip];
    $('empty').hidden=!!file;
    preview.hidden=clip>=0||!file;
    player.hidden=clip<0;
    if (clip>=0) player.src=url(file);
    else {
      if (player.hasAttribute('src')) {player.removeAttribute('src');player.load();}
      if (file) preview.src=url(file);
      else preview.removeAttribute('src');
    }
    $('name').textContent=file?.name||'';
    $('counter').textContent=clip>=0?'视频':file?(index+1)+' / '+state.frames.length:'';
    strip.querySelector('.zm-selected')?.classList.remove('zm-selected');
    if (clip<0 && file) {
      const current=strip.children[index];
      current.classList.add('zm-selected');
      current.scrollIntoView({block:'nearest',inline:'nearest'});
    }
    for (const [i,button] of [...$('clips').querySelectorAll('button')].entries()) button.classList.toggle('zm-selected',i===clip);
    action('capture').hidden=clip<0;
    action('split').hidden=file?.type!=='image/gif';
    action('canvas').hidden=clip>=0 || !onImport;
    action('play').hidden=clip>=0;
    action('play').disabled=state.frames.length<2;
    action('canvas').disabled=action('download').disabled=action('remove').disabled=!file;
    action('left').disabled=clip>=0||index<1;
    action('right').disabled=clip>=0||index>=state.frames.length-1;
    action('duplicate').disabled=clip>=0||!file;
    action('export').disabled=!state.frames.length;
  }
  function render() {
    const {videos,frames,fps}=state;
    const active=new Set([...videos,...frames]);
    for (const [file,src] of urls) if (!active.has(file)) {URL.revokeObjectURL(src);urls.delete(file);}
    $('fps').value=fps;
    $('duration').textContent=frames.length+' 帧 · '+(frames.length/fps).toFixed(2)+' 秒';
    $('clips').replaceChildren();
    if (videos.length) {
      const heading=document.createElement('h3');
      heading.textContent='视频 · '+videos.length;
      $('clips').append(heading);
      videos.forEach((file,i)=>$('clips').append(tile(null,file.name,()=>{stop();clip=i;focusItem();})));
    }
    strip.replaceChildren(...frames.map((file,i)=>tile(url(file),String(i+1),()=>{stop();index=i;clip=-1;focusItem();})));
    if (!frames.length) strip.textContent='从画布添加，或一次选择多张图片。导入的 GIF 可拆成独立帧。';
    focusItem();
  }
  async function commit(next,i=index,c=clip) {
    await db.save(next);
    state=next;
    index=Math.max(0,Math.min(i,state.frames.length-1));
    clip=Math.min(c,state.videos.length-1);
    render();
    status('媒体已保存到本机');
  }
  function progress(i,count) {
    if (cancelled) throw Error('操作已取消');
    status('处理第 '+i+' / '+count+' 帧');
  }
  async function run(task,cancellable=false) {
    if (busy) return;
    busy=true; cancelled=false;
    stop();
    dialog.querySelector('.zm-body').inert=true;
    for (const el of dialog.querySelectorAll('header button,footer select,footer label,footer button:not([data-action="cancel"])')) el.inert=true;
    action('cancel').hidden=!cancellable;
    status('处理中…');
    try { await task(); }
    catch (error) {
      $('fps').value=state.fps;
      status(error.message||'操作失败，请重试',true);
    } finally {
      busy=false;
      action('cancel').hidden=true;
      for (const el of dialog.querySelectorAll('[inert]')) el.inert=false;
      if (!ready) {
        dialog.querySelector('.zm-body').inert=true;
        dialog.querySelector('footer').inert=true;
        action('backup').disabled=action('restore').disabled=true;
      }
    }
  }
  async function append(items) {
    const pictures=items.filter(file=>file.type.startsWith('image/'));
    const clips=items.filter(file=>!file.type.startsWith('image/'));
    const next={...state,frames:[...state.frames,...pictures],videos:[...state.videos,...clips]};
    checkSequence(next);
    await inspectFiles(items);
    await commit(next,pictures.length?state.frames.length:index,clips.length?state.videos.length:-1);
  }
  async function edit(name) {
    const {frames,videos}=state;
    const file=clip>=0?videos[clip]:frames[index];
    const copy=frames.slice();
    switch(name) {
      case 'left': case 'right': {
        const to=index+(name==='left'?-1:1);
        [copy[to],copy[index]]=[copy[index],copy[to]];
        return commit({...state,frames:copy},to);
      }
      case 'duplicate':
        copy.splice(index,0,file);
        return commit({...state,frames:copy},index+1);
      case 'remove':
        if (!confirm('从本项目媒体中移除「'+file.name+'」？原始画布不会改变。')) {status('已取消移除');return;}
        if (clip>=0) return commit({...state,videos:videos.filter((_,i)=>i!==clip)});
        copy.splice(index,1);
        return commit({...state,frames:copy});
      case 'capture': return append([await snapshot(player,'视频帧-'+player.currentTime.toFixed(2))]);
      case 'split': {
        const result=await splitGif(file,241-frames.length,progress);
        progress(result.frames.length,result.frames.length);
        copy.splice(index,1,...result.frames);
        return commit({...state,frames:copy,fps:frames.length===1?result.fps:state.fps});
      }
      case 'canvas':
        await onImport([file]);
        dialog.close();
        return;
      case 'download':
        download(file,'zeno-original.'+file.type.split('/')[1]);
        status('已请求下载原件');
        return;
      case 'backup':
        download(await packSequence(state),'zeno.zenomedia');
        status('已请求下载媒体备份');
        return;
      case 'export': {
        const format=$('format').value;
        const result=await renderSequence(state,format,Number($('size').value),progress);
        progress(frames.length,frames.length);
        download(result,'zeno-sequence.'+format);
        status('已请求下载 · '+(result.size/1048576).toFixed(2)+' MiB');
      }
    }
  }
  dialog.onclick=event=>{
    const name=event.target.closest('button')?.dataset.action;
    if (!name) return;
    if (name==='cancel') {cancelled=true;return;}
    if (busy) return;
    if (name==='close') return dialog.close();
    if (name==='import') return $('files').click();
    if (name==='restore') return $('archive').click();
    if (name==='play') {
      if (timer) {stop();return;}
      action('play').textContent='Ⅱ 暂停';
      timer=setInterval(()=>{index=(index+1)%state.frames.length;focusItem();},1000/state.fps);
      return;
    }
    run(()=>edit(name),name==='export'||name==='split');
  };
  $('fps').onchange=event=>run(()=>commit({...state,fps:event.target.valueAsNumber}));
  $('files').onchange=event=>{
    const files=[...event.target.files];
    event.target.value='';
    if (files.length) run(()=>append(files));
  };
  $('archive').onchange=event=>{
    const [backup]=event.target.files;
    event.target.value='';
    if (!backup) return;
    run(async()=>{
      const next=await unpackSequence(backup);
      await inspectFiles([...next.frames,...next.videos]);
      if ((state.frames.length||state.videos.length) && !confirm('恢复将替换当前项目的媒体序列和视频。已另存需要保留的媒体备份？')) {status('已取消恢复');return;}
      await commit(next,0,next.frames.length?-1:next.videos.length-1);
    });
  };
  dialog.ondragover=event=>event.preventDefault();
  dialog.ondrop=event=>{
    event.preventDefault();
    const files=[...event.dataTransfer.files];
    if (files.length && ready) run(()=>append(files));
  };
  for (const type of ['keydown','keyup','paste']) dialog.addEventListener(type,event=>event.stopPropagation());
  dialog.oncancel=event=>{if (busy) {event.preventDefault();cancelled=true;}};
  $('total').textContent=images.length;
  for (const image of images) {
    const button=tile(image.src,image.title||'画布图片',()=>run(async()=>{
      const original=assetForURL(image.src)?.blob;
      if (original) {
        const name=(image.title||'画布图片').slice(0,120)+'.'+original.type.split('/')[1];
        return append([new File([original],name,{type:original.type})]);
      }
      const img=button.querySelector('img');
      img.loading='eager';
      await img.decode();
      await append([await snapshot(img,(image.title||'画布图片').slice(0,120))]);
    }));
    $('library').append(button);
  }
  const closed=new Promise(resolve=>dialog.onclose=()=>{
    stop();
    player.removeAttribute('src');
    player.load();
    for (const src of urls.values()) URL.revokeObjectURL(src);
    db?.close();
    dialog.remove();
    resolve();
  });
  document.body.append(dialog);
  dialog.showModal();
  await run(async()=>{
    db=await mediaStore(projectId);
    state=await db.load();
    checkSequence(state);
    ready=true;
    if (!state.frames.length) clip=state.videos.length-1;
    render();
    status('已关联当前项目 · 项目导出包含媒体');
    const initial=state.revision ? [] : seedFrames ? await seedFrames() : frames;
    const incoming=[...initial,...(video?[video]:[])];
    if (incoming.length) await append(incoming);
  });
  return closed;
}

// Commit only to the project that submitted the generation job, even after navigation.
export async function saveGeneratedVideo(projectId,file,requestId) {
  if (typeof requestId!=='string' || !/^[\w-]{1,130}$/.test(requestId) || !['video/mp4','video/webm'].includes(file.type)) {
    throw Error('生成视频的标识或格式无效');
  }
  const name='Zeno-'+requestId+'.'+file.type.split('/')[1];
  const store=await mediaStore(projectId);
  try {
    const state=await store.load();
    const prior=state.videos.find(item=>item.name===name);
    if (prior) {
      if (prior.size!==file.size) throw Error('同一任务已有不同视频，请核对后重试');
      const [a,b]=await Promise.all([prior,file].map(async blob=>new Uint8Array(await crypto.subtle.digest('SHA-256',await blob.arrayBuffer()))));
      if (!a.every((byte,i)=>byte===b[i])) throw Error('同一任务已有不同视频，请核对后重试');
      return;
    }
    const item=new File([file],name,{type:file.type});
    const next={...state,videos:[...state.videos,item]};
    checkSequence(next);
    await inspectFiles([item]);
    await store.save(next);
  } finally {store.close();}
}
