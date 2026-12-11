import {demoProject,emptyProject,exceedsProjectLimits,MAX_OBJECTS,MAX_VERSIONS,clone,uid,bounds,descendants,groupObjects,deleteObjects,makeHistory,clamp,safeImage} from './model.js';
import {addAsset,readInlineAsset,retainAssetURLs,assetForURL,knownCanvasImage} from './assets.js';
import {prepareProject} from './project-file.js';
import {exportBundle,importBundle} from './project-bundle.js';
import {normalizePoint,rectFrom,rasterizeAnnotations,loadImage,brushDiameter,sourcePoints} from './visual.js';
import {MODELS,buildRequest,executeRequest} from './providers.js';
import {storagePanel} from "./storage-panel.js";
import {listDrafts,recoverDraft,loadProjectEntry,saveProject,listProjects,activateProject,readWorkspace,saveWorkspace} from './storage.js';
import {icon} from './icons.js';
import {installTooltips} from './tooltips.js';
import {composeSelection,editGuideImage,editableAreas,inspectImages,selectionMask,selectionPreview,pngBlob} from './precision.js';
import {correctionGuide,correctionForm,mountCorrection} from './outpaint-correction.js';
import {refreshModels,recoverRemote,savedModelImage,localDefaultModel,vaultUnlocked,gatewayEvidence} from './remote.js';
import {mountProviderSettings} from './provider-settings.js';
import {availableVersions,canvasVersion,findEdit,mergeOptions,rememberVersion,orderedVersions} from './edit-stack.js';
import {buildOperationPlan,operationLabels,providerPrompt,resolveOperation} from './operation.js';
import {wireCompareView} from './compare-view.js';
import {applyAreas,beginRevision,branchFromRevision,currentAreas,hasInheritedEdit} from './edit-session.js';
import {proposeDocument} from './document-edits.js';
import {arrangeObjects,availableResultSpace,insertResult} from './result-placement.js';
import {planLineageRoute} from './lineage.js';
import {expansion,expandedImage,outpaintSketch,guidedImage,sketchIntent,sketchEditAreas} from './outpaint.js';
import {materializeResult,pendingResult,upsertJob} from './job-state.js';
import {showScenes,showCase,showLibrary,renderSketch,sketchShapes} from './library.js';
import {examples,motionScenes,sceneFrames} from './scenes.js';
import {openMedia,saveGeneratedVideo} from './media.js';
import {chooseCandidates,eligible,dispatchCandidates,candidateBudgetError} from './candidates.js';
const $=s=>document.querySelector(s);
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
const attr=esc;const btn=(action,ico,label='',extra='')=>`<button type="button" class="icon-btn ${extra}" data-act="${action}" title="${attr(label)}" aria-label="${attr(label)}">${icon(ico)}</button>`;
const toolbar=[['select','cursor','选择','V'],['hand','hand','平移','H'],['text','text','文本','T'],['note','note','便签','N'],['image','image','导入图片','I'],['rect','square','矩形','R'],['ellipse','circle','椭圆','E'],['stroke','pen','画笔','P'],['arrow','arrow','箭头','A'],['frame','frame','分组框','F'],['annotate','scan','绘制选区','M']];
const extraToolIds=['note','arrow','frame'];
const annotationTools=[['ellipse','circle','圈选'],['rect','square','矩形框选'],['brush','brush','涂抹'],['lasso','lasso','自由圈选'],['point','point','点选'],['arrow','arrow','箭头标注']];
const modes=[['auto','自动识别'],...Object.entries(operationLabels)];
let project;let history;let selection=new Set();let explicitRefs=new Set();let activeSource=null;let targetPinned=false;let annoRole='edit';let replacingRegion=null;let expanded=true;let tool='select';let annoTool='ellipse';let view={x:0,y:0,z:1};let pointer=null;let draft=null;let prompt='将圈选的沙发改为浅米色布艺，其他保持不变。';let mode='auto';let model='mock';let ratio='auto';let busy=null;let panel='';let tab='objects';let showAnnotMenu=false;let space=false;let copyBuffer=[];let saveChain=Promise.resolve();let saveTimer;let saveGeneration=0;let switching=false;let toastTimer;
const app=$('#app');
app.inert=true;
const docsLink='<a class="quiet-btn docs-link" href="/docs/" target="_blank" rel="noopener" title="在新标签页打开文档" aria-label="文档">'+icon('file',17)+'<span>文档</span></a>';
const topAction=(id,glyph,label,attributes='')=>
 `<button class="quiet-btn" data-act="${id}" title="${label}" aria-label="${label}" ${attributes}>${icon(glyph,17)}<span>${label}</span></button>`;
app.innerHTML=`
<header class="topbar">
 <div class="brand"><img src="assets/zeno-symbol.svg" alt="" draggable="false"/><strong>Zeno <span>Canvas</span></strong></div>
 <div class="top-divider"></div>
 <button class="project-name" data-act="project-menu" aria-haspopup="dialog"><span id="project-name"></span>${icon('chevron',13)}</button>
 <div class="save-state" id="save-state" role="status"><span class="status-dot"></span>正在打开</div>
 <div class="top-spacer"></div>
 <nav aria-label="创作资源">${topAction('examples','explore','创作示例')}${topAction('gallery','gallery','素材库')}${topAction('media','video','动画与视频','disabled')}</nav>
 <div class="top-divider short"></div>
 <nav aria-label="画布与项目">${topAction('settings','settings','模型')}${topAction('composer','spark','指令','aria-controls="composer" aria-expanded="true"')}${topAction('panel','panel','工作台','aria-controls="inspector" aria-expanded="false"')}${docsLink}${topAction('export','download','导出')}</nav>
 ${btn('help','info','帮助')}
</header>
<main id="viewport" tabindex="0" aria-label="无限画布"><div id="world"></div>
 <div class="empty-canvas" id="empty-canvas" hidden>
  <div class="empty-heading"><img src="assets/zeno-symbol.svg" alt=""><strong>从一张画布开始</strong>${btn('dismiss-empty','x','关闭提示')}</div>
  <div><button class="quiet-btn" data-act="empty-prompt">${icon('spark',18)} 描述画面</button>
  <button class="quiet-btn" data-act="empty-import">${icon('image',18)} 导入图片</button></div>
  <button class="text-btn empty-example-link" data-act="empty-examples">从创作示例开始 ${icon('chevron',13)}</button>
  <span>也可以直接拖入图片，或按 Ctrl + V 粘贴</span>
 </div><div id="marquee" hidden></div></main>
<aside id="tools" class="toolbar" aria-label="画布工具"></aside>
<div id="extra-tools" popover class="popover">${toolbar.filter(([id])=>extraToolIds.includes(id)).map(([id,glyph,label,key])=>
 `<button class="menu-row" data-tool="${id}">${icon(glyph,17)}<span>${label}</span><kbd>${key}</kbd></button>`).join('')}</div>
<div id="annot-menu" class="popover" hidden></div>
<div id="floating" class="object-toolbar" role="group" aria-label="所选对象" hidden></div>
<div id="context-menu" class="popover" role="menu" aria-label="画布快捷操作" hidden></div>
<div class="hint-bar" id="hint-bar" hidden></div>
<section class="composer" id="composer" aria-label="AI 指令面板">
 <div id="example-guide" class="example-guide" hidden>
  <div><strong id="guide-task"></strong><p id="guide-instruction"></p></div>
  <button type="button" class="secondary-btn compact" data-act="case-study" hidden>制作过程</button>
  <button type="button" class="secondary-btn compact" data-act="example-compare" hidden>对照原图</button>
  ${btn('dismiss-example-guide','x','关闭示例引导')}
 </div>
 <div class="composer-head">
  <div id="context-chips" class="chips"></div>
  <button class="text-btn" data-act="request-preview" title="预览发送内容" aria-label="请求预览">${icon('file',16)}<span>请求预览</span></button>
 </div>
 <textarea id="prompt" aria-label="创作指令" maxlength="3000" placeholder="描述想要生成、修改或整理的内容…" rows="1" spellcheck="false"></textarea><div class="composer-foot"><div class="composer-controls"><div class="select-wrap">${icon('spark',15)}<select id="mode" aria-label="任务类型">${modes.map(m=>`<option value="${m[0]}">${m[1]}</option>`).join('')}</select></div><span class="tiny-sep"></span><div class="select-wrap model-choice">${icon('layers',15)}<select id="model" aria-label="模型"></select><span class="mock-label" id="mock-label"></span></div><div class="select-wrap ratio-wrap"><select id="ratio" aria-label="比例"><option value="auto">原图比例</option><option value="1:1">1:1</option><option value="16:9">16:9</option><option value="9:16">9:16</option></select></div></div><button class="send-btn" data-act="run" id="run-button" aria-label="执行指令" title="执行指令">${icon('send',20)}</button></div><div id="job-progress" role="status" class="job-progress" hidden></div></section>
<div class="bottom-left"><div class="nav-controls">${btn('undo','undo','撤销 Ctrl+Z')}${btn('redo','redo','重做 Ctrl+Shift+Z')}<span class="tiny-sep"></span>${btn('zoom-out','minus','缩小')}<button id="zoom-label" class="zoom-label" data-act="zoom-reset" title="恢复到 100%">100%</button>${btn('zoom-in','plus','放大')}${btn('fit','fit','适应全部对象')}</div></div>
<div class="mini-map" id="minimap" title="点击定位画布"></div>
<aside class="inspector" id="inspector" hidden></aside><div id="modal-root"></div><div class="toast" id="toast" role="status" hidden></div>
<input id="image-input" type="file" accept="image/png,image/jpeg,image/webp,image/gif" multiple hidden><input id="project-input" type="file" accept="application/json,.json,.zeno" hidden>
`;
const vp=$('#viewport'), world=$('#world');
installTooltips(app);
if(CSS.supports('appearance:base-select')){
 const glyphs={auto:'spark','image.generate':'image','image.edit':'scan','text.generate':'text','video.generate':'video',diagram:'group',layout:'align'};
 for(const option of $('#mode').options){
  option.insertAdjacentHTML('afterbegin',icon(glyphs[option.value],16));
 }
}
const extraTools=$('#extra-tools');
extraTools.addEventListener('beforetoggle',event=>{
 if(event.newState!=='open')return;
 const anchor=$('[popovertarget="extra-tools"]').getBoundingClientRect();
 extraTools.style.left=anchor.right+10+'px';
 extraTools.style.top=Math.max(8,Math.min(anchor.top-42,innerHeight-148))+'px';
});
extraTools.addEventListener('click',()=>extraTools.hidePopover());
let coveragePreview;
let objectNodes=new Map();
let lineageLinks;
let lineageZoom;
let lineageRoutes=[];
let documentState;
let dismissedEmpty=false;
let revisionDraft=null;
let checkpointSession=null;
let annotationOperation='append';
let importRescue=null;
function getObject(id){return project.objects.find(o=>o.id===id);}
function getDisplayObject(id){return revisionDraft?.source?.id===id?revisionDraft.source:getObject(id);}
function displayObjects(){
 if(!revisionDraft?.source)return project.objects;
 const {source}=revisionDraft;
 return getObject(source.id)?project.objects.map(object=>object.id===source.id?source:object):[...project.objects,source];
}
function getSelected(){return displayObjects().filter(o=>selection.has(o.id));}
function contexts(){
 const target=getDisplayObject(activeSource);
 const chosen=new Set([...(targetPinned?[]:selection),...explicitRefs]);
 if(target)chosen.add(target.id);
 for(const annotation of target?.annotations?.filter(area=>area.role!=='protect')||[])for(const id of annotation.referenceIds||[])chosen.add(id);
 const ids=new Set(descendants(project.objects,[...chosen]));
 const objects=displayObjects().filter(o=>ids.has(o.id));
 for(const id of ids)if(!getDisplayObject(id)){const version=canvasVersion(project,id);if(version)objects.push(version);}
 return objects;
}
function workspace(){
 return {prompt,mode,model,ratio,activeSource,targetPinned,explicitRefs:[...explicitRefs],expanded};
}
function save(){
 if(checkpointSession)return;
 saveWorkspace(project.id,revisionDraft?.session.workspace||{...workspace(),view:{...view}});
}
function documentSnapshot(document=project){
 const current=revisionDraft?.session.workspace||workspace();
 const {view:parsedView,...editor}=current;
 return {...document,settings:{...document.settings,workspace:editor}};
}
function effectiveContext(source=getDisplayObject(activeSource)){
 if(revisionDraft?.useHistoricalContext)return revisionDraft.request.creativeContext??'';
 if(source?.revisionContext!==undefined)return source.revisionContext;
 const context=project.settings.creativeContext;
 // A lesson's preselected sofa/wave instructions belong to its original image.
 if(source?.outpaintAreaId && examples.some(example=>example.id===project.settings.scene&&example.context===context))return '';
 return context;
}
function setActiveSource(id,pinned=false){activeSource=id;targetPinned=pinned;}
function showComposer(value=true){expanded=value;renderComposer();renderFloating();if(value)$('#prompt').focus();}
function saveStatus(label,kind='',retry=false){
 const status=$('#save-state');
 status.classList.toggle('needs-attention',kind==='error');
 status.innerHTML=retry
  ? `<button type="button" class="save-retry" data-act="retry-save" aria-label="重试保存" title="重试保存">${icon('redo',14)} ${esc(label)}</button>`
  : `<span class="status-dot ${kind}"></span>${esc(label)}`;
}
function persist(){
 clearTimeout(saveTimer);
 const state=documentState;
 if(state.recovery||state.saved===state.changed)return saveChain.catch(()=>{});
 const snapshot=structuredClone(documentSnapshot());
 const change=state.changed;
 const generation=++saveGeneration;
 saveStatus('保存中','pending');
 saveChain=saveChain.catch(()=>{}).then(async()=>{
  if(state.saved>=change)return;
  const saved=await saveProject({...snapshot,id:state.id,name:snapshot.id===state.id?snapshot.name:state.conflictName||snapshot.name,
    ...(state.conflictOf&&{conflictOf:state.conflictOf})},
  {autosave:true,expectedRevision:state.revision,legacy:state.legacy,activate:state.activate});
  Object.assign(state,{id:saved.id,revision:saved.revision,legacy:false,activate:false,saved:change});
  if(saved.conflict){
   state.conflictName=saved.name;
   state.conflictOf=saved.conflictOf;
   if(documentState===state){
    project={...project,id:saved.id,name:saved.name,conflictOf:saved.conflictOf};
    $('#project-name').textContent=project.name;
    save();
    toast('另一标签已保存新修改，当前工作已另存为冲突副本。');
   }
  }
 }).then(()=>{
  if(documentState===state&&generation===saveGeneration&&state.saved===state.changed)saveStatus('本地保存');
 });
 saveChain.catch(()=>{
  if(documentState===state&&generation===saveGeneration){
   saveStatus('保存失败','error',true);
   toast('保存失败。点击状态重试，或导出当前画布。');
  }
 });
 return saveChain;
}
function queueDocument(){
 if(documentState.recovery)return;
 documentState.changed++;
 save();
 clearTimeout(saveTimer);
 saveGeneration++;
 saveStatus('保存中','pending');
 saveTimer=setTimeout(()=>void persist().catch(()=>{}),180);
}
function commit(mutate,{undoable=true,background=false,after}={}){
 let proposal;
 try{
  if(documentState.recovery)throw Error('此项目以只读方式打开，请先另存可编辑副本。');
  if(revisionDraft&&!background)throw Error('请先应用或取消修订草稿');
  proposal=proposeDocument(project,mutate,candidate=>prepareProject(documentSnapshot(candidate)));
 }catch(error){
  render();toast(error.message);return false;
 }
 if(!proposal)return false;
 project=proposal.document;
 after?.(proposal.value);
 selection=new Set([...selection].filter(id=>getDisplayObject(id)));
 if(activeSource&&!getDisplayObject(activeSource))setActiveSource(null);
 project=documentSnapshot(project);
 if(undoable)history.commit(project);
 queueDocument();
 render();
 return true;
}
function undoRedo(action){
 if(revisionDraft){
  const areas=revisionDraft.history[action]();
  if(areas&&revisionDraft.source)revisionDraft.source.annotations=areas;
  render();return;
 }
 if(documentState.recovery)return;
 if(busy){toast('请先停止任务再使用撤销或重做');return;}
 cancelPointer();
 try{
  const next=history[action](candidate=>{
   candidate.versions={...candidate.versions,...project.versions};
   candidate.jobs=project.jobs;
   if(candidate.id!==project.id)candidate.name=project.name;
   candidate.id=project.id;
   candidate.conflictOf=project.conflictOf;
   candidate.updatedAt=Date.now();
   prepareProject(documentSnapshot(candidate));
   return candidate;
  });
  if(!next)return;
  const outgoingTarget=getObject(activeSource);
  const restoreId=next.settings.workspace?.activeSource;
  const returningTarget=action==='redo'&&!getObject(restoreId)&&next.objects.find(o=>o.id===restoreId);
  project=next;
  selection=new Set([...selection].filter(id=>getObject(id)));
  explicitRefs=new Set([...explicitRefs].filter(id=>getObject(id)||canvasVersion(project,id)));
  if(outgoingTarget&&!getObject(outgoingTarget.id)){
   const source=getObject(outgoingTarget.sourceId);
   setActiveSource(source?.id||null);
   if(source&&!selection.size)selection.add(source.id);
  }else if(returningTarget?.sourceId&&returningTarget.sourceId===activeSource&&selection.size===1&&selection.has(activeSource)){
   selectCreated(returningTarget,!!next.settings.workspace.targetPinned);
  }else if(!getObject(activeSource))setActiveSource(null);
  project=documentSnapshot(project);
  queueDocument();render();
 }catch(error){toast(error.message);}
}
function toast(msg){const t=$('#toast');t.innerHTML=`${icon('info',17)}<span>${esc(msg)}</span>`;t.hidden=false;clearTimeout(toastTimer);toastTimer=setTimeout(()=>t.hidden=true,2800);}
function setTool(t){if(t!=='annotate')replacingRegion=null;tool=t;showAnnotMenu=t==='annotate';renderTools();renderFloating();renderHint();vp.dataset.tool=t;}
function renderTools(){
 const active=toolbar.find(([id])=>extraToolIds.includes(id)&&id===tool);
 const buttons=toolbar.filter(([id])=>!extraToolIds.includes(id)&&(id!=='annotate'||activeSource||tool==='annotate'));
 $('#tools').innerHTML=buttons.map(([id,glyph,label,key])=>
  `${['text','rect','annotate'].includes(id)?'<div class="tool-divider"></div>':''}
   <button class="tool-btn ${tool===id?'active':''}" data-tool="${id}" aria-pressed="${tool===id}"
    data-tip="${label}" aria-keyshortcuts="${key}" aria-label="${label}">${icon(glyph,19)}</button>`).join('')+
  `<button class="tool-btn ${active?'active':''}" popovertarget="extra-tools" aria-label="更多工具" data-tip="更多工具">
    ${icon(active?.[1]||'more',19)}</button>`;
 const menu=$('#annot-menu');menu.hidden=!showAnnotMenu;menu.innerHTML=`<div class="popover-title">${annoRole==='protect'?'绘制保护区':'绘制编辑区'}</div>
 <div class="region-purpose"><button data-act="choose-edit" aria-pressed="${annoRole==='edit'}">修改</button>
 <button data-act="choose-protect" aria-pressed="${annoRole==='protect'}">${icon('protect',14)} 保留</button></div>${annotationTools.filter(([t])=>annoRole!=='protect'||!['point','arrow'].includes(t)).map(([t,i,l])=>`<button class="menu-row ${annoTool===t?'active':''}" data-anno="${t}">${icon(i,17)}<span>${l}</span>${annoTool===t?icon('check',15):''}</button>`).join('')}<div class="region-help">${annoRole==='protect'?'与编辑区重叠时，保护区内保留原始像素。':'点和箭头只标明位置。要限制修改范围，请画出选区。'}</div><div class="menu-divider"></div><button class="menu-row" data-act="clear-annotations">${icon('trash',16)} 清除选中图片标注</button>`;
 placeAnnotationMenu();
}
// The menu can reach the composer on shorter displays or with the inspector open.
function placeAnnotationMenu(){
 const menu=$('#annot-menu'),composer=$('#composer');
 if(menu.hidden)return;
 const rect=composer.getBoundingClientRect();
 const clearance=!composer.hidden&&rect.left<menu.getBoundingClientRect().right+8
  ?Math.max(86,innerHeight-rect.top+10):86;
 menu.style.bottom=clearance+'px';
 menu.style.maxHeight='calc(100dvh - var(--top) - '+(clearance+12)+'px)';
}
new ResizeObserver(()=>{placeAnnotationMenu();if(project)renderFloating();}).observe($('#composer'));
function renderHint(){
 const h=$('#hint-bar');
 h.hidden=tool!=='annotate'&&!revisionDraft&&!documentState?.recovery;
 delete h.dataset.role;
 if(revisionDraft){
  h.innerHTML=`<span>历史修订草稿</span>
  ${revisionDraft.source&&revisionDraft.request.creativeContext!==undefined?'<label><input id="draft-context" type="checkbox"> 沿用历史约束到分支</label>':''}
  <button data-act="cancel-revision">取消</button><button class="draft-apply" data-act="apply-revision">${revisionDraft.source?'另存修订分支':'采用指令'}</button>`;
  if($('#draft-context'))$('#draft-context').checked=revisionDraft.useHistoricalContext;
  return;
 }
 if(documentState?.recovery){
  h.innerHTML=`<span>${esc(documentState.recovery)}</span><button data-act="project-menu">项目管理</button>`;
  return;
 }
 h.dataset.role=annoRole;
 const description=annoRole==='protect'?'添加保护区':replacingRegion?'重画指定选区':annotationOperation==='replace-inherited'?'替换上轮编辑区':'添加编辑区';
 h.innerHTML=`<button class="change-tool" data-act="choose-tool" aria-haspopup="true">${icon(annoRole==='protect'?'protect':'scan',16)} <span>${description} · ${esc(annotationTools.find(t=>t[0]===annoTool)?.[2])}</span>${icon('chevron',14)}</button><button data-act="exit-annot" title="退出标注">Esc ${icon('x',13)}</button>`;
}
function selectionSvg(a,image){const color=a.role==='protect'?'#9caefe':a.type==='point'||a.type==='arrow'?'#f0aa68':'#b7fa52';const st=`stroke="${color}" stroke-width="1.8" vector-effect="non-scaling-stroke" stroke-linecap="round" stroke-linejoin="round"`;if(a.type==='rect')return `<rect x="${a.x*1000}" y="${a.y*1000}" width="${a.w*1000}" height="${a.h*1000}" fill="${color}" fill-opacity=".08" ${st} stroke-dasharray="6 4"/>`;if(a.type==='ellipse')return `<ellipse cx="${(a.x+a.w/2)*1000}" cy="${(a.y+a.h/2)*1000}" rx="${a.w*500}" ry="${a.h*500}" fill="${color}" fill-opacity=".04" ${st}/>`;if(a.type==='point')return `<circle cx="${a.x*1000}" cy="${a.y*1000}" r="19" fill="${color}" fill-opacity=".18" ${st}/><circle cx="${a.x*1000}" cy="${a.y*1000}" r="4" fill="${color}"/>`;const pts=(a.points||[]).map(p=>`${p[0]*1000},${p[1]*1000}`).join(' ');if(a.type==='lasso')return `<polygon points="${pts}" fill="${color}" fill-opacity=".08" ${st}/>`;if(a.type==='brush'){const {pixelWidth:w,pixelHeight:h}=image;const path=sourcePoints(a.points,w,h).map(point=>point.join(',')).join(' ');return `<svg width="1000" height="1000" viewBox="0 0 ${w} ${h}" preserveAspectRatio="none"><polyline points="${path}" stroke="${color}" stroke-opacity=".42" stroke-width="${brushDiameter(a,w)}" stroke-linejoin="round" stroke-linecap="round" fill="none"/></svg>`;}if(a.type==='arrow'){const end=a.points?.at(-1)||[0,0],start=a.points?.[0]||[0,0];const ang=Math.atan2(end[1]-start[1],end[0]-start[0]);const a1=[end[0]-.035*Math.cos(ang-.5),end[1]-.035*Math.sin(ang-.5)],a2=[end[0]-.035*Math.cos(ang+.5),end[1]-.035*Math.sin(ang+.5)];return `<polyline points="${pts}" ${st} fill="none"/><polyline points="${a1[0]*1000},${a1[1]*1000} ${end[0]*1000},${end[1]*1000} ${a2[0]*1000},${a2[1]*1000}" ${st} fill="none"/>`;}return '';}
function annotationMarkup(areas,image){
 return areas.map(area=>{
  const shape=selectionSvg(area,image);
  return area.inherited?`<g class="inherited-area">${shape}</g>`:shape;
 }).join('');
}
function refreshCoverage(image){
 const preview=coveragePreview;
 if(!preview?.width||preview.id!==image.id||!selection.has(image.id))return null;
 const annotations=image.annotations||[];
 const signature=JSON.stringify(annotations);
 if(preview.signature===signature)return preview.result;
 preview.signature=signature;
 preview.result=null;
 preview.error=null;
 if(editableAreas(annotations).length){
  try{preview.result=selectionPreview(annotations,preview.width,preview.height);}
  catch(error){preview.error=error.message;}
 }
 return preview.result;
}
async function toggleCoverage(){
 const image=getSelected().find(o=>o.kind==='image');
 if(!image||!editableAreas(image.annotations||[]).length)return;
 if(coveragePreview?.id===image.id){coveragePreview=null;renderWorld();renderInspector();return;}
 const preview={id:image.id};
 coveragePreview=preview;
 renderWorld();renderInspector();
 try{
  const source=await loadImage(image.src);
  if(coveragePreview!==preview)return;
  preview.width=source.naturalWidth;
  preview.height=source.naturalHeight;
 }catch(error){preview.error=error.message;}
 if(coveragePreview===preview){renderWorld();renderInspector();}
}
function objectHTML(o,isDraft=false,frameNumber){
 o=pointer?.geometry?.get(o.id)||o;
 const selected=selection.has(o.id)&&!isDraft;const style=`left:${o.x}px;top:${o.y}px;width:${Math.max(1,o.w)}px;height:${Math.max(1,o.h)}px;`;const common=`class="canvas-object kind-${o.kind}${selected?' selected':''}${isDraft?' draft':''}" style="${style}" data-obj="${attr(o.id)}"`;
 const handles=selected&&selection.size===1&&o.kind!=='arrow'&&o.kind!=='stroke'?['nw','ne','sw','se'].map(c=>`<i class="resize-handle ${c}" data-resize="${c}"></i>`).join(''):'';
 if(o.kind==='frame')return `<div ${common}><div class="frame-title"><span class="frame-index">${frameNumber?String(frameNumber).padStart(2,'0'):icon('frame',13)}</span>${esc(o.title||'分组')}</div>${handles}</div>`;
 if(o.kind==='image'){
  const drawing=draft?.annotation&&draft.targetId===o.id;
  const anns=currentAreas(o);
  if(drawing)anns.push(draft.annotation);
  const coverage=drawing?null:refreshCoverage(o);
  const indicator=anns.length?`<span class="annotation-indicator${anns.every(a=>a.inherited)?' inherited-only':''}">${icon('scan',11)} ${anns.length} 个标注</span>`:'';
  const paths=o.outpaintSketchPaths;
  const ink=Math.max(2,Math.min(o.pixelWidth,o.pixelHeight)*.008);
  const sketch=paths?.length?`<svg class="outpaint-sketch-layer" aria-hidden="true" viewBox="0 0 ${o.pixelWidth} ${o.pixelHeight}" preserveAspectRatio="none" fill="none" stroke="#202020" stroke-width="${ink}" stroke-linecap="round" stroke-linejoin="round">${paths.map(path=>{
   const points=path.map(p=>`${p.x*o.pixelWidth},${p.y*o.pixelHeight}`);
   return `<polyline points="${points.length===1?points[0]+' '+points[0]:points.join(' ')}"/>`;
  }).join('')}</svg>`:'';
  return `<div ${common}><div class="image-body"><img draggable="false" src="${safeImage(o.src)?attr(o.src):''}" alt="${attr(o.title||'图片')}"/>${sketch}${coverage?`<img class="selection-coverage" src="${coverage.src}" alt="" aria-hidden="true"/>`:''}<svg class="annotation-layer${coverage?' with-coverage':''}" viewBox="0 0 1000 1000" preserveAspectRatio="none">${annotationMarkup(anns,o)}</svg>${indicator}${o.mock?'<span class="result-badge">MOCK</span>':''}</div><div class="object-label"><span>${esc(o.title||'图片')}</span><span class="label-meta">${o.demo?'示例素材':o.mock?'模拟结果':`${o.pixelWidth||''} × ${o.pixelHeight||''}`}</span></div>${handles}</div>`;
 }
 if(['text','note'].includes(o.kind))return `<div ${common}><div class="card-head"><span>${icon(o.kind==='note'?'note':o.mock?'spark':'text',15)}</span><strong>${esc(o.title|| (o.kind==='note'?'便签':'文本'))}</strong>${o.mock?'<span class="card-meta">MOCK</span>':''}</div><div class="card-text" data-editable="true">${esc(o.text||'双击编辑内容').replace(/\n/g,'<br>')}</div>${handles}</div>`;
 if(o.kind==='arrow'||o.kind==='stroke'){
  const path=o.points??[[0,0],[1,1]];
  const pts=path.map(([x,y])=>`${x*o.w},${y*o.h}`).join(' ');
  let arrow='';
  if(o.kind==='arrow'&&path.length){
   const end=path.at(-1),start=path[0],x=end[0]*o.w,y=end[1]*o.h;
   const a=Math.atan2((end[1]-start[1])*o.h,(end[0]-start[0])*o.w);
   arrow=`<path d="M${x-13*Math.cos(a-.5)} ${y-13*Math.sin(a-.5)} L${x} ${y} L${x-13*Math.cos(a+.5)} ${y-13*Math.sin(a+.5)}" fill="none" stroke="#a3aaa1" stroke-width="2.4" stroke-linecap="round"/>`;
  }
 return `<div ${common}><svg viewBox="0 0 ${o.w} ${o.h}" overflow="visible"><polyline points="${pts}" fill="none" stroke="transparent" stroke-width="14"/><polyline points="${pts}" fill="none" stroke="#a3aaa1" stroke-width="2.4" stroke-linejoin="round" stroke-linecap="round"/>${arrow}</svg></div>`;}
 return `<div ${common}><div class="shape-content">${esc(o.text||'')}</div>${handles}</div>`;
}
function renderLinks(){
 const objects=displayObjects().map(o=>pointer?.geometry?.get(o.id)||o);
 const byId=new Map(objects.map(o=>[o.id,o]));
 const images=objects.filter(o=>o.kind==='image');
 const normal=[], highlighted=[];
 for(const result of objects){
  const source=byId.get(result.sourceId);
  if(!source||source===result)continue;
  const active=selection.has(source.id)||selection.has(result.id);
  const lines=active?highlighted:normal;
  lines.push({id:result.id,active,atZoom:planLineageRoute(source,result,images)});
 }
 lineageRoutes=normal.concat(highlighted);
 drawLinksAtZoom();
}
function drawLinksAtZoom(){
 lineageZoom=view.z;
 lineageLinks.classList.toggle('overview',view.z<.55);
 lineageLinks.innerHTML=lineageRoutes.map(({id,active,atZoom})=>{
  const {path,x,y,angle}=atZoom(view.z);
  return `<g class="relation${active?' active':''}" data-result="${attr(id)}">
   <path class="relation-outline" d="${path}"/>
   <path class="relation-line" d="${path}"/>
   <g transform="translate(${x} ${y}) rotate(${angle})"><path class="relation-tip" d="M0 0 L-10 -5.5 L-10 5.5 Z"/></g></g>`;
 }).join('');
}
function renderWorld(){
 const objects=displayObjects();
 const frames=objects.filter(o=>o.kind==='frame');const other=objects.filter(o=>o.kind!=='frame');
 world.innerHTML=frames.map((o,i)=>objectHTML(o,false,i+1)).join('')+'<svg class="relations" aria-hidden="true" width="1" height="1" overflow="visible"></svg>'+other.map(o=>objectHTML(o)).join('')+(draft?.object?objectHTML(draft.object,true):'');
 objectNodes=new Map([...world.querySelectorAll('[data-obj]')].map(node=>[node.dataset.obj,node]));
 lineageLinks=world.querySelector('.relations');
 renderLinks();
 updateView(false);
}
function updateObjectGeometry(object){
 const node=objectNodes.get(object.id);
 if(!node)return;
 Object.assign(node.style,{left:object.x+'px',top:object.y+'px',width:object.w+'px',height:object.h+'px'});
}
function updateView(chrome=true){
 world.style.transform=`translate(${view.x}px,${view.y}px) scale(${view.z})`;
 world.style.setProperty('--inverse',clamp(1/view.z,.45,2));
 lineageLinks?.style.setProperty('--link-inverse',1/view.z);
 if(lineageLinks&&view.z!==lineageZoom)drawLinksAtZoom();
 const s=24*view.z*(view.z<.3?5:view.z<.6?2:1);
 vp.style.backgroundSize=`${s}px ${s}px`;
 vp.style.backgroundPosition=`${view.x}px ${view.y}px`;
 const label=$('#zoom-label'),percent=`${Math.round(view.z*100)}%`;
 if(label.textContent!==percent||!label.hasAttribute('aria-label')){
  label.textContent=percent;
  label.setAttribute('aria-label',`当前缩放 ${percent}，恢复到 100%`);
 }
 if(chrome){renderFloating();renderMinimap();}
}
function usableCanvas(){
 const r=vp.getBoundingClientRect();
 const composer=$('#composer');
 const inspector=$('#inspector');
 const left=95,top=innerHeight<=760?86:98;
 const right=inspector.hidden?r.width-95:Math.max(left+180,inspector.getBoundingClientRect().left-r.left-16);
 const bottom=composer.hidden?r.height-76:composer.getBoundingClientRect().top-r.top-22;
 return {left,top,width:right-left,height:Math.max(110,bottom-top)};
}
function fitAll(){
 const b=bounds(project.objects);
 const {left,top,width:availableW,height:availableH}=usableCanvas();
 view.z=clamp(Math.min(availableW/Math.max(b.w,1),availableH/Math.max(b.h,1),1.1),.1,2.4);
 view.x=left+(availableW-b.w*view.z)/2-b.x*view.z;
 view.y=top+(availableH-b.h*view.z)/2-b.y*view.z;
 updateView();
}
function focusObject(o){
 if(!o)return;
 const {left,top,width,height}=usableCanvas();
 const x=o.x*view.z+view.x,y=o.y*view.z+view.y;
 if(x>=left&&x+o.w*view.z<=left+width&&y>=top&&y+o.h*view.z<=top+height)return;
 view.z=Math.max(.1,Math.min(view.z,width/o.w,height/o.h));
 view.x=left+width/2-(o.x+o.w/2)*view.z;
 view.y=top+height/2-(o.y+o.h/2)*view.z;
 updateView();
}
function renderMinimap(){const r=vp.getBoundingClientRect(),b=bounds(project.objects),s=Math.min(122/(b.w+60),62/(b.h+60)),ox=8+(122-b.w*s)/2-b.x*s,oy=7+(62-b.h*s)/2-b.y*s;const map=$('#minimap');
 const inside=view.x+b.x*view.z>=0&&view.y+b.y*view.z>=0&&
  view.x+(b.x+b.w)*view.z<=r.width&&view.y+(b.y+b.h)*view.z<=r.height;
 map.hidden=!project.objects.length||inside;
 if(map.hidden)return;
 map.innerHTML=`<svg viewBox="0 0 138 77" width="138" height="77">${project.objects.map(o=>`<rect x="${o.x*s+ox}" y="${o.y*s+oy}" width="${Math.max(1,o.w*s)}" height="${Math.max(1,o.h*s)}" rx="1" fill="${o.kind==='frame'?'#2a2e28':selection.has(o.id)?'#b7fa52':o.kind==='image'?'#7e847a':'#555b52'}" stroke="${o.kind==='frame'?'#3b4239':'none'}"/>`).join('')}<rect x="${-view.x/view.z*s+ox}" y="${-view.y/view.z*s+oy}" width="${r.width/view.z*s}" height="${r.height/view.z*s}" stroke="#a3aaa1" stroke-width="1" fill="none" rx="1"/></svg>`;$('#minimap').onclick=e=>{const svg=e.target.closest('svg');if(!svg)return;const rr=svg.getBoundingClientRect();const wx=((e.clientX-rr.left)*138/rr.width-ox)/s,wy=((e.clientY-rr.top)*77/rr.height-oy)/s;view.x=r.width/2-wx*view.z;view.y=r.height/2-wy*view.z;updateView();save();};}
function renderFloating(){
 const el=$('#floating'),sels=getSelected();
 el.hidden=!sels.length||!!pointer||!!revisionDraft||tool!=='select';
 if(el.hidden)return;
 const item=sels[0], inherited=hasInheritedEdit(item);
 const source=item.sourceId&&canvasVersion(project,item.sourceId);
 const common=`<i></i>${btn('duplicate','copy','复制对象')}${btn('delete','trash','删除对象')}`;
 const actions=sels.length>1?`
   <button data-act="group">${icon('group',16)} 分组</button><button data-act="layout">${icon('align',16)} 整理</button>`
  :item.kind==='image'?`
   <button class="ai-action" data-act="edit-image" title="绘制局部编辑的范围" data-region-action="${inherited?'replace-inherited':'append'}">${icon('spark',16)} ${inherited?'重画上轮范围':'绘制选区'}</button>
   <button data-act="choose-protect" title="绘制保护区，保留原始像素">${icon('protect',16)} 保留</button>
   <button data-act="expand-image" title="在图片边缘留出可生成的区域">${icon('fit',16)} 扩画</button>
   <button data-act="image-inspector" title="检查图像和版本">${icon('panel',16)} 检查</button>
   <i></i>${btn('add-reference','plus','引用')}${btn('animate','video','图生视频')}
   ${source?btn('go-source','link','查看原图'):''}${btn('download-image','download','下载图片')}`
  :item.kind==='frame'?`<button data-act="edit-object">${icon('edit',16)} 重命名</button><button data-act="ungroup">${icon('layers',16)} 解组</button>`
  :`<button data-act="edit-object">${icon('edit',16)} 编辑</button><button data-act="add-reference">${icon('plus',16)} 引用</button>`;
 const markup=actions+(sels.length===1&&item.kind==='image'
  ? btn('object-menu','more','更多操作') : common);
 if(el._markup!==markup){el.innerHTML=markup;el._markup=markup;}
 const b=bounds(sels),r=vp.getBoundingClientRect(),inspector=$('#inspector');
 const parent=sels.length===1&&getObject(item.parent);
 const top=parent&&b.y-parent.y<48 ? view.y+parent.y*view.z-36 : view.y+b.y*view.z-12;
 const x=view.x+(b.x+b.w/2)*view.z;
 const left=$('#tools').getBoundingClientRect().right+10;
 const right=(inspector.hidden?r.right:inspector.getBoundingClientRect().left)-10;
 el.style.maxWidth=Math.max(150,right-left)+'px';
 const half=el.offsetWidth/2;
 el.style.left=clamp(x,left+half,right-half)+'px';
 const bottom=expanded?$('#composer').getBoundingClientRect().top-10:r.bottom-64;
 el.style.top=clamp(r.top+top,r.top+el.offsetHeight+8,bottom)+'px';
}
function renderChips(){
 const cs=contexts(),visible=cs.filter(o=>o.id===activeSource||explicitRefs.has(o.id)||(!targetPinned&&selection.has(o.id)));
 const el=$('#context-chips');
 el.innerHTML=visible.map(o=>`<span class="chip ${o.id===activeSource?'primary-chip':''}">
 ${o.kind==='image'?`<img src="${safeImage(o.src)?attr(o.src):''}" alt=""/>`:icon(o.kind==='frame'?'frame':o.kind==='note'?'note':'text',14)}
 <span>${o.id===activeSource?'目标 · ':''}${esc(o.title||o.kind)}</span>
 <button data-remove-ref="${attr(o.id)}" title="移除引用" aria-label="移除 ${attr(o.title||o.kind)}">${icon('x',12)}</button></span>`).join('')
 + `<button class="add-ref" data-act="reference-menu">${icon('plus',14)} 引用</button>`;
 if(cs.length>visible.length)el.innerHTML+=`<span class="context-total">另含 ${cs.length-visible.length} 个绑定对象</span>`;
}
function money(value,currency){
 return Number.isFinite(value)&&['CNY','USD'].includes(currency)
  ? new Intl.NumberFormat('zh-CN',{style:'currency',currency,maximumFractionDigits:6}).format(value) : '未知';
}
const modelAvailability=model=>model.ready ?
 (model.remaining == null ? '画布已启用' : '余 '+model.remaining+' 次') : model.blockedReason;
function renderModelPicker(selected){
 const picker=$('#model');
 const available=item=>item.ready&&item.remaining!==0;
 const visible=MODELS.filter(item=>available(item)||item.id===model);
 const names=new Set(), sharedNames=new Set();
 for(const item of visible){
  if(names.has(item.name))sharedNames.add(item.name);
  names.add(item.name);
 }
 const options=visible.map(item=>{
  if(item.id==='mock'){
   const option=new Option('本地模拟',item.id);
   option.dataset.detail='Canvas Mock · 不调用外部模型';
   return option;
  }
  const channel=item.managed?item.channelLabel:'环境变量';
  const shared=sharedNames.has(item.name);
  const title=shared?item.name+' · '+channel:item.name;
  const option=new Option(available(item)?title:title+' · 原渠道不可用',item.id);
  option.dataset.detail=[item.provider,shared?'':channel,
   available(item)&&item.remaining==null?'':modelAvailability(item)||'未启用'].filter(Boolean).join(' · ');
  option.disabled=!available(item);
  return option;
 });
 if(!selected){
  const missing=new Option('原渠道不可用',model);
  missing.disabled=true;
  options.push(missing);
 }
 picker.replaceChildren(...options);
 picker.value=model;
}
function renderExampleGuide(source,operation){
 const guide=$('#example-guide');
 const example=project.settings.exampleGuide===true&&examples.find(item=>item.id===project.settings.scene);
 const original=source?.id==='scene_art';
 const result=source?.sourceId==='scene_art';
 const study=example&&project.settings.caseStudy===1;
 guide.hidden=!example||(!study&&((!original&&!result)||operation!=='image.edit'))||!!(busy||revisionDraft||documentState.recovery);
 if(guide.hidden)return;
 guide.querySelector('[data-act="case-study"]').hidden=!study;
 $('#guide-task').textContent=example.lesson;
 $('#guide-instruction').textContent=result?'打开对照，查看橙色差异和保护区的像素变化。':
  model==='mock'?'点击「局部编辑」，本地模拟会在选区叠加暖色。':'核对指令和模型后，点击「局部编辑」。';
 if(study&&!result&&(!original||operation!=='image.edit'))$('#guide-instruction').textContent='打开制作过程，查看素材、校样和交付稿。';
 $('[data-act="example-compare"]').hidden=!result;
}
function caseStudyMenu(){
 const scene=examples.find(s=>s.id===project.settings.scene);
 if(!scene||project.settings.caseStudy!==1||busy||revisionDraft||documentState.recovery)return;
 const images=new Map(project.objects.filter(o=>o.kind==='image').map(o=>[o.id,o]));
 const source=images.get('scene_art');
 const candidates=source?new Set(mergeOptions(project,source).map(o=>o.id)):new Set();
 const results=project.jobs.filter(j=>j.status==='success'&&candidates.has(j.resultId)&&images.has(j.resultId));
 const job=results.find(j=>j.resultId===activeSource)||results.at(-1);
 const result=images.get(job?.resultId);
 showCase({scene,openModal,toast,images,result,initial:result?3:0,
  related:[
    ['修改项目约束',contextDialog],
    scene.id==='poster'&&source?['试做海报扩画',()=>expandImage(source)]:null,
    result?['查看任务记录',()=>{closeModal();panel='open';tab='jobs';renderInspector();}]:null,
    scene.id==='market'?['打开动画与视频',()=>{closeModal();return mediaMenu();}]:['备份工作画布',exportProject],
  ],
  actions:[referenceMenu,()=>{
    const draft=images.get('scene_draft');
    if(draft)previewImage(draft);else toast('构图稿已从画布移除');
  },()=>{
    if(result)return compareVersion(result.id);
    if(!source){toast('校样原图已从画布移除');return;}
    closeModal();setActiveSource(source.id);selectObject(source.id);focusObject(source);requestPreview();
  },async art=>{
    if(art instanceof HTMLCanvasElement){
      downloadProjectFile({blob:await pngBlob(art),suffix:'.png'},(result?.mock?'Mock · ':'')+scene.deliverable);
    }else if(images.has('scene_proof'))saveImage(images.get('scene_proof'));
  }]});
}
function renderComposer(){
 renderChips();
 $('#composer').hidden=!expanded&&!busy;
 $('[data-act="composer"]').setAttribute('aria-expanded',String(expanded||!!busy));
 $('#mode').value=mode;
 const defined=MODELS.find(item=>item.id===model);
 const selected=defined||{id:model,operations:[]};
 renderModelPicker(defined);
 for(const option of $('#mode').options)option.disabled=option.value!=='auto'&&!selected.operations.includes(option.value);
 const source=getDisplayObject(activeSource);
 const operation=resolveOperation(mode,selected,source);
 renderExampleGuide(source,operation);
 let explore=$('#explore-candidates');
 if(!explore){
  explore=document.createElement('button');explore.id='explore-candidates';
  explore.className='text-btn';explore.textContent='多方案';
  explore.onclick=exploreImages;
  $('[data-act="request-preview"]').before(explore);
 }
 explore.hidden=!!(busy||revisionDraft||documentState.recovery||!operation.startsWith('image.')||
   !MODELS.some(m=>eligible(m,operation)));
 const count=editableAreas(source?.annotations||[]).length;
 const operationLabel=operation==='image.edit'&&hasInheritedEdit(source)?'继续编辑':operationLabels[operation];
 const target=$('.primary-chip');
 if(target&&operation==='image.edit'){
  const scope=document.createElement('span');
  scope.className='target-scope';
  scope.textContent=count?count+' 个编辑区':'未划定编辑区';
  target.querySelector('button').before(scope);
 }
 $('.ratio-wrap').hidden=selected.id==='mock'||!operation.startsWith('image.');
 $('#ratio').value=ratio;
 const incompatible=defined&&!selected.operations.includes(operation);
 $('#prompt').placeholder=operation==='image.edit'?'描述选区里需要修改的内容…':operation==='image.generate'?'描述主体、场景和画面风格…':'描述想要生成或整理的内容…';
 const modelStatus=$('#mock-label');
 modelStatus.textContent=selected.id==='mock'?'本地模拟':!defined?(vaultUnlocked()?'原渠道不可用，请重选':'请解锁原渠道'):
  selected.managed?`${selected.channelLabel} · ${incompatible?'任务类型不兼容':selected.ready
   ? modelAvailability(selected) : selected.blockedReason}`:
  selected.ready?`${selected.provider} · 余 ${selected.remaining} 次`:'未启用';
 if(operation==='video.generate')modelStatus.textContent+=' · 5 秒无声 · 720p';
 if(selected.id!=='mock'&&gatewayEvidence==='fixture')modelStatus.textContent='本地测试 · '+modelStatus.textContent;
 modelStatus.title=modelStatus.textContent;
 modelStatus.hidden=selected.id==='mock';
 $('#model').title=[$('#model').selectedOptions[0]?.text,modelStatus.textContent].join(' · ');
 const run=$('#run-button');
 run.innerHTML=`<span id="effective-operation">${busy?'停止':esc(operationLabel)}</span>${icon(busy?'stop':'send',18)}`;
 run.title=busy?'停止等待':revisionDraft?'先应用修订草稿':operationLabel+'（Ctrl+Enter）';
 run.setAttribute('aria-label',run.title);
 run.classList.toggle('running',!!busy);
 run.disabled=!busy&&!!(revisionDraft||documentState?.recovery);
 $('#job-progress').hidden=!busy;
 if(busy)$('#job-progress').innerHTML=`<div class="progress-line"></div><span>${esc(busy.event||'准备执行')}</span>`;
}
function renderInspector(){
 const el=$('#inspector');el.hidden=!panel;placeAnnotationMenu();
 $('.topbar [data-act="panel"]').setAttribute('aria-expanded',String(!!panel));
 if(!panel){renderFloating();return;}
 const image=getSelected().find(o=>o.kind==='image');
 const tabs=[['objects','对象','layers'],['jobs','任务','clock'],['versions','版本','copy'],...(image?[['image','图像','image']]:[])];
 if(tab==='image'&&!image)tab='objects';
 el.innerHTML=`<div class="inspector-head"><strong>工作台</strong>${btn('panel','x','关闭')}</div>
 <div class="inspector-tabs">${tabs.map(([id,label,ico])=>`<button data-tab="${id}" class="${tab===id?'active':''}">${icon(ico,14)} ${label}</button>`).join('')}</div>
 <div class="inspector-body">${inspectorContent(image)}</div>`;
 renderFloating();
}
function versionProvenance(version){
 const job=findEdit(project,version);
 const source=canvasVersion(project,job?.request.outpaintSourceId||job?.request.sourceId||version.sourceId);
 const donor=job?.request.operation==='image.merge'&&canvasVersion(project,job.request.referenceIds?.[0]);
 if(!source&&!version.sourceId)return '';
 const title=source?.title||'历史版本';
 return donor?`底图 ${title} · 合入 ${donor.title}`:`源自 ${title}`;
}
function canCompareVersion(image){
 return image.sourceId&&(!image.outpaintAreaId||findEdit(project,image));
}
function inspectorContent(image){
 if(tab==='objects')return project.objects.map(o=>`<button class="object-row ${selection.has(o.id)?'active':''}" data-focus="${attr(o.id)}">
 ${o.kind==='image'?`<img src="${attr(o.src)}" alt=""/>`:icon(o.kind==='frame'?'frame':o.kind==='note'?'note':'text',16)}
 <span>${esc(o.title||o.kind)}</span>${o.mock?'<small>MOCK</small>':''}</button>`).join('')||'<p class="muted">暂无对象</p>';
 if(tab==='jobs')return project.jobs.slice().reverse().map(j=>`<div class="job-row"><div>
 <strong>${esc(j.request.outpaintSourceId?'扩画':({ 'image.generate':'图像生成','image.edit':'局部编辑','video.generate':'图生视频','image.merge':'合并版本','image.position':'主体位置校正','text.generate':'文本卡片',diagram:'结构图',layout:'整理布局'})[j.request.operation]||j.request.operation)}</strong>
 <span class="job-status ${attr(j.status)}">${esc(({success:'已完成',cancelled:'已停止',running:'进行中',error:'失败',unknown:'状态未知',ready:'待放置','awaiting-result':'待取回'})[j.status]||'未知')}</span></div>
 <p>${esc(j.request.prompt)}</p><small>${esc(j.request.target?.upstreamModel||j.request.model)}${j.evidence==='fixture'?' · 本地测试':''}</small>
 ${j.error?`<p>${esc(j.error)}</p>`:''}
 <div class="row-actions"><button class="text-btn" data-job="${attr(j.id)}">详情</button>
 ${j.batchId&&j.status==='success'?`<button class="text-btn" data-batch-view="${attr(j.batchId)}">对比方案</button>`:''}
 ${j.request.operation==='video.generate'&&j.status==='success'?'<button class="text-btn" data-act="media">查看媒体</button>':''}
 ${['error','cancelled'].includes(j.status)?`<button class="text-btn" data-retry="${attr(j.id)}">恢复指令</button>`:''}
 ${j.boundaryConflict?`<button class="secondary-btn compact" data-boundary-original="${attr(j.id)}">查看模型原图</button>`:''}
 ${(['unknown','awaiting-result'].includes(j.status)||j.status==='error'&&j.billing&&!j.boundaryConflict||
   j.status==='cancelled'&&(j.billing||j.submissionPrepared))?`<button class="secondary-btn compact" data-recover="${attr(j.id)}">查询原任务</button>`:''}
 ${j.status==='ready'?`<button class="secondary-btn compact" data-place="${attr(j.id)}">放置结果</button>
 <button class="text-btn" data-copy-output="${attr(j.id)}">另存结果项目</button>`:''}</div>
 ${['unknown','ready','awaiting-result'].includes(j.status)?`<code class="task-id">${esc(j.request.id)}</code>`:''}</div>`).join('')||'<p class="muted">暂无任务</p>';
 if(tab==='versions')return orderedVersions(project).map(({object:o,number,record})=>`<div class="version-row">
 <button class="object-row ${selection.has(o.id)?'active':''}" data-version="${attr(o.id)}" ${selection.has(o.id)?'aria-current="true"':''}><img src="${attr(o.src)}" alt=""/>
 <span>${number?`<span class="version-number">V${number}</span> `:''}${esc(o.title)}${getObject(o.id)?'':' <small>归档</small>'}
 ${o.sourceId?`<small>${esc(versionProvenance(o))}</small>`:''}</span></button>
 ${canCompareVersion(o)?`<button class="text-btn" data-compare="${attr(o.id)}" title="${record?.createdAt?attr(new Date(record.createdAt).toLocaleString()):'编辑对照'}">对照</button>`:''}</div>`).join('')||'<p class="muted">暂无图像版本</p>';
 const annotations=image.annotations||[];
 const hasRegions=editableAreas(annotations).length>0;
 const preview=hasRegions&&coveragePreview?.id===image.id?coveragePreview:null;
 const counts=preview?.result;
 return `<div class="image-inspector"><strong>${esc(image.title)}</strong><small>${image.pixelWidth} × ${image.pixelHeight}</small>${btn('rename-image','edit','重命名图像')}</div>
 ${revisionDraft?'':`<div class="row-actions"><button class="secondary-btn compact" data-act="target-image">设为目标</button>
 ${canCompareVersion(image)?`<button class="secondary-btn compact" data-compare="${attr(image.id)}">编辑对照</button>`:''}
 ${correctionButton(image)}</div>`}
 <div class="section-label">图像选区<span class="count">${annotations.length}</span></div>
 <p class="selection-guide">${hasRegions?'仅修改编辑区。保护区优先，区外像素由本机保留。':'在图片上圈出要修改的范围。点和箭头只标明位置。'}</p>
 <div class="row-actions"><button class="secondary-btn compact" data-act="edit-image" data-region-action="append">添加编辑区</button>
 ${hasInheritedEdit(image)?'<button class="text-btn" data-act="replace-inherited">替换上轮范围</button>':''}
 <button class="secondary-btn compact" data-act="protect-region">添加保护区</button>
 ${hasRegions?`<button class="secondary-btn compact" data-act="selection-coverage" aria-pressed="${!!preview}">生效选区</button>`:''}</div>
 ${preview?`<div class="coverage-stats" role="status">${counts?`<span data-coverage-editable="${counts.editablePixels}"><i></i>${counts.editablePixels.toLocaleString()} 个生效像素</span><span data-coverage-overlap="${counts.overlappingPixels}"><i></i>${counts.overlappingPixels.toLocaleString()} 个重叠保护像素</span>`:esc(preview.error||'正在计算选区…')}</div>`:''}
 ${annotations.map((a,i)=>`<div class="region-row"><span class="region-type ${a.role==='protect'?'locked':''}">${i+1} · ${a.role==='protect'?'保护':editableAreas([a]).length?'编辑':'标注'}</span>
 <button class="object-row" data-region="${i}">${esc(a.intent||annotationTools.find(item=>item[0]===a.type)?.[2]||a.type)}</button>
 <button class="text-btn" aria-label="删除选区 ${i+1}" data-remove-region="${i}">${icon('trash',15)}</button></div>`).join('')}
 ${!revisionDraft&&editableAreas(annotations).length&&mergeOptions(project,image).length?'<button class="secondary-btn merge-trigger" data-act="merge">从历史版本合并选区</button>':''}`;
}
function render(){if(!project)return;$('#empty-canvas').hidden=!!project.objects.length||dismissedEmpty;$('#project-name').textContent=project.name;renderWorld();renderTools();renderComposer();renderInspector();renderMinimap();renderHint();const current=revisionDraft?.history||history;$('#app').querySelector('[data-act="undo"]').disabled=!current.canUndo;$('#app').querySelector('[data-act="redo"]').disabled=!current.canRedo;}
function worldPoint(e){const r=vp.getBoundingClientRect();return [(e.clientX-r.left-view.x)/view.z,(e.clientY-r.top-view.y)/view.z];}
function screenPoint(e){const r=vp.getBoundingClientRect();return [e.clientX-r.left,e.clientY-r.top];}
function zoomAt(factor,x,y){const nz=clamp(view.z*factor,.1,4);const wx=(x-view.x)/view.z,wy=(y-view.y)/view.z;view.x=x-wx*nz;view.y=y-wy*nz;view.z=nz;updateView();}
const contextMenu=$('#context-menu');
function hideContextMenu(focusCanvas=false){
 if(contextMenu.hidden)return;
 contextMenu.hidden=true;
 contextMenu.replaceChildren();
 if(focusCanvas)vp.focus({preventScroll:true});
}
$('#floating').addEventListener('click',e=>{
 const button=e.target.closest('[data-act="object-menu"]');
 if(!button)return;
 const rect=button.getBoundingClientRect();
 openContextMenu(true,rect.left,rect.bottom+8);
});
function showContextMenu(e){
 if(e.target.closest('#empty-canvas'))return;
 e.preventDefault();
 if(pointer||revisionDraft||documentState.recovery||tool==='annotate')return;
 const object=e.target.closest('[data-obj]');
 if(object&&!selection.has(object.dataset.obj))selectObject(object.dataset.obj);
 openContextMenu(!!object,e.clientX,e.clientY);
}
function openContextMenu(object,x,y){
 const selected=getSelected(),item=selected[0];
 if(object&&!item)return;
 const actions=object?[
  ...(selected.length>1?[['group','group','分组'],['layout','align','整理']]:
   item.kind==='image'?[
    ['preview-image','search','预览图片'],['edit-image','spark','绘制选区'],['choose-protect','protect','绘制保护区'],
    ['expand-image','fit','扩画'],['image-inspector','panel','检查图像'],['download-image','download','下载图片']
   ]:[['edit-object','edit',item.kind==='frame'?'重命名':'编辑对象']]),
  ['duplicate','copy','复制对象','Ctrl D'],['delete','trash','删除对象','Del']
 ]:[['empty-import','image','导入图片','I'],['fit','fit','适应全部对象'],['project-menu','folder','项目管理']];
 contextMenu.innerHTML=actions.map(([action,glyph,label,key])=>
  `<button role="menuitem" class="menu-row" data-act="${action}" ${action==='edit-image'&&hasInheritedEdit(item)?'data-region-action="replace-inherited"':''}>
   ${icon(glyph,16)}<span>${label}</span>${key?`<kbd>${key}</kbd>`:''}</button>`).join('');
 contextMenu.hidden=false;
 contextMenu.style.left=clamp(x,8,innerWidth-contextMenu.offsetWidth-8)+'px';
 contextMenu.style.top=clamp(y,8,innerHeight-contextMenu.offsetHeight-8)+'px';
 contextMenu.querySelector('button').focus({preventScroll:true});
}
vp.addEventListener('contextmenu',showContextMenu);
document.addEventListener('pointerdown',e=>{if(!contextMenu.contains(e.target))hideContextMenu();},true);
// Let delegated app actions read the clicked button before clearing the menu.
contextMenu.addEventListener('click',()=>{contextMenu.hidden=true;vp.focus({preventScroll:true});});
app.addEventListener('click',e=>{if(contextMenu.contains(e.target))queueMicrotask(()=>contextMenu.replaceChildren());});
contextMenu.addEventListener('keydown',e=>{
 const buttons=[...contextMenu.querySelectorAll('button')],i=buttons.indexOf(document.activeElement);
 if(e.key==='Escape'||e.key==='Tab'){e.preventDefault();hideContextMenu(true);}
 if(['ArrowDown','ArrowUp','Home','End'].includes(e.key)){
  e.preventDefault();
  const next=e.key==='Home'?0:e.key==='End'?buttons.length-1:(i+(e.key==='ArrowDown'?1:-1)+buttons.length)%buttons.length;
  buttons[next].focus();
 }
 e.stopPropagation();
});
// Keep native editing and copy menus available in text and diagnostics.
app.addEventListener('contextmenu',e=>{
 if(e.target.closest('button, .brand, .toolbar, .nav-controls, .mini-map, .frame-title, .object-label'))e.preventDefault();
});
app.addEventListener('dragstart',e=>{if(e.target.closest('img,svg,button'))e.preventDefault();});
vp.addEventListener('wheel',e=>{
 e.preventDefault();hideContextMenu();
 if(pointer)return;
 const [x,y]=screenPoint(e),unit=e.deltaMode===1?16:e.deltaMode===2?vp.clientHeight:1;
 const dx=e.deltaX*unit,dy=e.deltaY*unit;
 if(e.shiftKey||(!e.ctrlKey&&!e.metaKey&&dx)){
  view.x-=e.shiftKey&&!dx?dy:dx;view.y-=e.shiftKey&&!dx?0:dy;updateView();
 }else zoomAt(Math.exp(-dy*(e.ctrlKey ? .006 : .0015)),x,y);
 save();
},{passive:false});
function makeShape(kind,x,y,w,h){return {id:uid(),kind,x,y,w:Math.max(w,1),h:Math.max(h,1),title:kind==='frame'?'新分组':kind==='text'?'文本卡片':kind==='note'?'便签':kind==='arrow'?'箭头':kind==='stroke'?'自由绘图':kind==='rect'?'矩形':'椭圆',...(['text','note'].includes(kind)?{text:kind==='note'?'记录一个想法…':'双击编辑文本…'}:{})};}
function selectObject(id,shift=false){if(!shift)selection.clear();if(shift&&selection.has(id))selection.delete(id);else selection.add(id);const o=getObject(id);if(!targetPinned)activeSource=o?.kind==='image'?id:null;render();save();}
function selectCreated(object,pinned=false){
 selection=new Set([object.id]);
 if(object.kind==='image')setActiveSource(object.id,pinned);
}

function changeAreas(id,operation){
 if(revisionDraft){
  const image=revisionDraft.source;
  if(!image||image.id!==id)return false;
  try{
   applyAreas(image,operation);
   revisionDraft.history.commit(image.annotations);
   render();
   return true;
  }catch(error){toast(error.message);return false;}
 }
 return commit(candidate=>{
  const image=candidate.objects.find(object=>object.id===id);
  if(!image)return false;
  applyAreas(image,operation);
 });
}

vp.addEventListener('pointerdown',e=>{
 if(e.target.closest('#empty-canvas')||pointer||(e.button!==0&&e.button!==1))return;
 e.preventDefault();vp.focus();window.getSelection()?.removeAllRanges();showAnnotMenu=false;renderTools();
 const w=worldPoint(e),s=screenPoint(e),el=e.target.closest('[data-obj]'),o=el&&getDisplayObject(el.dataset.obj);
 const resize=e.target.closest('[data-resize]');
 if(space||tool==='hand'||e.button===1)pointer={type:'pan',start:s,view:{...view}};
 else if(tool==='annotate'){
  if(documentState.recovery||o?.kind!=='image'||(targetPinned&&o.id!==activeSource)){
   toast(documentState.recovery?'请先另存可编辑副本':'请在编辑目标上绘制选区');return;
  }
  selection=new Set([o.id]);setActiveSource(o.id,true);
  const p=normalizePoint(...w,o);
  const previous=replacingRegion?.area;
  const annotation={id:previous?.id||uid('anno'),intent:previous?.intent,referenceIds:previous?.referenceIds,
   type:annoTool,role:annoRole,color:annoRole==='protect'?'#9caefe':'#b7fa52',
   ...(annoTool==='point'?{x:p[0],y:p[1]}:['rect','ellipse'].includes(annoTool)
     ?{x:p[0],y:p[1],w:.001,h:.001}:{points:[p],...(annoTool==='brush'?{width:.045}:{})})};
  draft={annotation,targetId:o.id};
  pointer={type:'annot',id:o.id,start:p,operation:replacingRegion?'update':annotationOperation,regionId:previous?.id};
  render();
 }else if(tool==='select'){
  if(revisionDraft)return;
  if(resize&&o&&!documentState.recovery){
   pointer={type:'resize',id:o.id,corner:resize.dataset.resize,start:w,original:o,geometry:new Map()};
  }else if(o){
   if(e.shiftKey){if(selection.has(o.id))selection.delete(o.id);else selection.add(o.id);}
   else if(!selection.has(o.id))selection=new Set([o.id]);
   if(!targetPinned)activeSource=o.kind==='image'&&selection.has(o.id)?o.id:null;
   if(!documentState.recovery){
    const ids=new Set(descendants(project.objects,[...selection]));
    pointer={type:'drag',clickId:o.id,start:w,originals:project.objects.filter(obj=>ids.has(obj.id)),moved:false,geometry:new Map()};
   }
   render();save();
  }else{
   if(!e.shiftKey){selection.clear();if(!targetPinned)activeSource=null;}
   pointer={type:'marquee',start:s,worldStart:w,prior:new Set(selection)};render();
  }
 }else if(revisionDraft||documentState.recovery){
  toast('当前只能查看或标注草稿');return;
 }else if(['text','note'].includes(tool)){
  // Text and notes remain provisional until the edit dialog is confirmed.
  const obj=makeShape(tool,w[0],w[1],tool==='note'?240:270,tool==='note'?118:160);
  editObject(obj,{creating:true});return;
 }else if(['rect','ellipse','frame','stroke','arrow'].includes(tool)){
  const obj=makeShape(tool,w[0],w[1],1,1);
  if(['stroke','arrow'].includes(tool))obj.points=[[0,0],[0,0]];
  draft={object:obj,raw:[w]};pointer={type:'draw',start:w,kind:tool};renderWorld();
 }
 if(pointer){pointer.pointerId=e.pointerId;vp.setPointerCapture(e.pointerId);}
 renderFloating();
});
vp.addEventListener('pointermove',e=>{
 if(!pointer||e.pointerId!==pointer.pointerId)return;
 const w=worldPoint(e),s=screenPoint(e),p=pointer;
 if(p.type==='pan'){view.x=p.view.x+s[0]-p.start[0];view.y=p.view.y+s[1]-p.start[1];updateView();}
 if(p.type==='drag'){
  const dx=w[0]-p.start[0],dy=w[1]-p.start[1];
  if((Math.abs(dx)+Math.abs(dy))*view.z>2)p.moved=true;
  if(p.moved){
   vp.classList.add("moving");
   for(const original of p.originals){const o={...original,x:original.x+dx,y:original.y+dy};p.geometry.set(o.id,o);updateObjectGeometry(o);}
   renderLinks();
  }
 }
 if(p.type==='resize'){
  const a=p.original,dx=w[0]-p.start[0],dy=w[1]-p.start[1];
  if(Math.abs(dx)+Math.abs(dy)<.1&&!p.geometry.size)return;
  let nw=Math.max(40,a.w+(p.corner.includes('e')?dx:-dx)),nh=Math.max(30,a.h+(p.corner.includes('s')?dy:-dy));
  if(a.kind==='image'){const scale=Math.max(.15,nw/a.w);nw=a.w*scale;nh=a.h*scale;}
  const o={...a,x:p.corner.includes('w')?a.x+a.w-nw:a.x,y:p.corner.includes('n')?a.y+a.h-nh:a.y,w:nw,h:nh};
  p.geometry.set(a.id,o);updateObjectGeometry(o);renderLinks();
 }
 if(p.type==='marquee'){
  const b=rectFrom(p.start,s),el=$('#marquee');el.hidden=false;
  Object.assign(el.style,{left:b.x+'px',top:b.y+'px',width:b.w+'px',height:b.h+'px'});
  const wb=rectFrom(p.worldStart,w);
  selection=new Set([...p.prior,...project.objects.filter(o=>o.kind!=='frame'&&o.x>=wb.x&&o.y>=wb.y&&o.x+o.w<=wb.x+wb.w&&o.y+o.h<=wb.y+wb.h).map(o=>o.id)]);
  for(const [id,node] of objectNodes)node.classList.toggle('selected',selection.has(id));
 }
 if(p.type==='annot'){
  const o=getDisplayObject(p.id),a=draft.annotation,q=normalizePoint(...w,o);
  if(['rect','ellipse'].includes(a.type))Object.assign(a,rectFrom(p.start,q));
  else if(a.type==='arrow')a.points=[p.start,q];
  else if(a.type!=='point')a.points.push(q);
  const layer=objectNodes.get(o.id)?.querySelector('.annotation-layer');
  if(layer)layer.innerHTML=annotationMarkup([...currentAreas(o),a],o);
 }
 if(p.type==='draw'){
  const o=draft.object;
  if(['stroke','arrow'].includes(p.kind)){
   if(p.kind==='arrow')draft.raw=[p.start,w];else draft.raw.push(w);
   const pts=draft.raw,x=Math.min(...pts.map(q=>q[0])),y=Math.min(...pts.map(q=>q[1]));
   o.x=x;o.y=y;o.w=Math.max(1,Math.max(...pts.map(q=>q[0]))-x);o.h=Math.max(1,Math.max(...pts.map(q=>q[1]))-y);
   o.points=pts.map(q=>[(q[0]-x)/o.w,(q[1]-y)/o.h]);
  }else Object.assign(o,rectFrom(p.start,w),{w:Math.max(1,Math.abs(w[0]-p.start[0])),h:Math.max(1,Math.abs(w[1]-p.start[1]))});
  // Only the provisional shape changes during this gesture.
  const node=objectNodes.get(o.id);
  if(node){
   node.outerHTML=objectHTML(o,true);
   objectNodes.set(o.id,world.lastElementChild);
  }
 }
});
function cancelPointer(redraw=true){
 vp.classList.remove('moving');
 const captured=pointer?.pointerId;
 pointer=null;draft=null;$('#marquee').hidden=true;
 if(captured!==undefined&&vp.hasPointerCapture(captured))vp.releasePointerCapture(captured);
 if(redraw&&project)render();
}
function finishPointer(event){
 const p=pointer,gesture=draft;
 if(!p||event.pointerId!==p.pointerId)return;
 cancelPointer(false);
 if(p.type==='annot'){
  const area=gesture.annotation;
  const valid=area.type==='point'||(['rect','ellipse'].includes(area.type)
   ?area.w>.008&&area.h>.008:area.points?.length>(area.type==='lasso'?2:1));
  if(!valid){render();return;}
  if(p.operation==='update')setTool('select');
  const operation=p.operation==='replace-inherited'&&['point','arrow'].includes(area.type)?'append':p.operation;
  if(changeAreas(p.id,{operation,id:p.regionId,area}))annotationOperation='append';
  renderHint();return;
 }
 if(p.type==='draw'){
  const object=gesture.object;
  if(object.w<=5&&object.h<=5){render();return;}
  commit(candidate=>{
   if(object.kind==='frame')for(const child of candidate.objects){
    if(child.kind!=='frame'&&child.x>=object.x&&child.y>=object.y&&child.x+child.w<=object.x+object.w&&child.y+child.h<=object.y+object.h)child.parent=object.id;
   }
   candidate.objects.push(object);
  },{after:()=>{
   selectCreated(object);
   if(object.kind!=='stroke')setTool('select');
  }});
  return;
 }
 if(p.geometry?.size){
  lastObjectClick=null;
  commit(candidate=>{
   for(const object of candidate.objects){
    const geometry=p.geometry.get(object.id);
    if(geometry){const {x,y,w,h}=geometry;Object.assign(object,{x,y,w,h});}
   }
  });
  return;
 }
 render();save();activateObject(event,p);
}
vp.addEventListener('pointerup',finishPointer);
vp.addEventListener('pointercancel',event=>{if(pointer?.pointerId===event.pointerId)cancelPointer();});
vp.addEventListener('lostpointercapture',event=>{if(pointer?.pointerId===event.pointerId)cancelPointer();});
// A render replaces object nodes after selection. Pair clicks by object ID
// so a second click stays reliable across those DOM changes.
let lastObjectClick;
function activateObject(event,gesture){
 const id=gesture.clickId;
 if(!id||gesture.moved||event.shiftKey||selection.size!==1||!selection.has(id)){
  lastObjectClick=null;
  return;
 }
 const current={id,x:event.clientX,y:event.clientY,time:event.timeStamp};
 const previous=lastObjectClick;
 lastObjectClick=current;
 if(previous?.id!==id||current.time-previous.time>430||
    Math.hypot(current.x-previous.x,current.y-previous.y)>5)return;
 lastObjectClick=null;
 const object=getObject(id);
 if(object?.kind==='image')previewImage(object);
 else if(object&&['text','note','frame','rect','ellipse'].includes(object.kind))editObject(object);
}
function saveImage(image){
 if(!image||!safeImage(image.src))return;
 const ext=image.src.endsWith('.svg')?'svg':assetForURL(image.src)?.blob.type.split('/')[1]||
  image.src.match(/^data:image\/([a-z]+);/)?.[1]||image.src.match(/\.(png|jpe?g|webp)$/i)?.[1]||'png';
 downloadSrc(image.src,(image.title||'image')+'.'+ext);
}
function previewImage(image){
 if(!image||!safeImage(image.src))return;
 if(!openModal(image.title||'图像预览',`
  <div class="image-view" tabindex="0" aria-label="图像预览，可滚轮缩放或拖动">
   <img alt="${attr(image.title||'图片')}" draggable="false" src="${attr(image.src)}"/>
  </div>
  <div class="preview-foot">
   <span>${image.mock?'MOCK · ':''}${image.pixelWidth} × ${image.pixelHeight}</span>
   <button class="text-btn" data-zoom="fit">适应窗口</button>
   <button class="text-btn" data-zoom="1">原始尺寸</button>
   <button class="icon-btn" data-zoom="out" aria-label="缩小">${icon('minus',16)}</button>
   <output></output>
   <button class="icon-btn" data-zoom="in" aria-label="放大">${icon('plus',16)}</button>
   <button class="secondary-btn compact" id="preview-download">${icon('download',16)} 下载原图</button>
  </div>`,true))return;
 const pane=$('.image-view'),img=pane.querySelector('img'),bar=$('.preview-foot');
 const fit=()=>Math.min(pane.clientWidth/image.pixelWidth,pane.clientHeight/image.pixelHeight);
 let zoom=fit(),drag;
 function scale(next,x=pane.clientWidth/2,y=pane.clientHeight/2){
  const before=img.getBoundingClientRect(),r=pane.getBoundingClientRect();
  const u=(x+r.left-before.left)/before.width,v=(y+r.top-before.top)/before.height;
  zoom=clamp(next,Math.min(fit(),.05),Math.max(fit(),8));
  img.style.width=image.pixelWidth*zoom+'px';img.style.height=image.pixelHeight*zoom+'px';
  pane.scrollLeft=u*image.pixelWidth*zoom-x;pane.scrollTop=v*image.pixelHeight*zoom-y;
  bar.querySelector('output').value=Math.round(zoom*100)+'%';
 }
 img.style.width=image.pixelWidth*zoom+'px';img.style.height=image.pixelHeight*zoom+'px';
 scale(zoom);
 img.addEventListener('error',()=>toast('无法打开这张图片'));
 bar.addEventListener('click',e=>{
  const action=e.target.closest('[data-zoom]')?.dataset.zoom;
  if(action)scale(action==='fit'?fit():action==='1'?1:zoom*(action==='in'?1.25:.8));
 });
 $('#preview-download').onclick=()=>saveImage(image);
 pane.addEventListener('wheel',e=>{
  e.preventDefault();
  const r=pane.getBoundingClientRect();
  scale(zoom*Math.exp(-e.deltaY*.002),e.clientX-r.left,e.clientY-r.top);
 },{passive:false});
 pane.addEventListener('pointerdown',e=>{
  if(e.button!==0||drag)return;
  drag={x:e.clientX+pane.scrollLeft,y:e.clientY+pane.scrollTop,id:e.pointerId};
  pane.setPointerCapture(e.pointerId);
 });
 pane.addEventListener('pointermove',e=>{
  if(drag?.id!==e.pointerId)return;
  pane.scrollLeft=drag.x-e.clientX;pane.scrollTop=drag.y-e.clientY;
 });
 pane.addEventListener('lostpointercapture',()=>{drag=null;});
}
let modalOrigin,closeProviderSettings;
function canCloseModal(){if(closeProviderSettings&&!closeProviderSettings())return false;closeProviderSettings=null;return true;}
function openModal(title,body,wide=false,headerAction=''){
 if(!canCloseModal())return false;
 hideContextMenu();
 if(pointer)cancelPointer();
 if(!$('#modal-root').children.length)modalOrigin=document.activeElement;
 const close=btn('close-modal','x','关闭');
 $('#modal-root').innerHTML=`<div class="modal-backdrop" data-act="close-modal">
 <section class="modal ${wide?'wide':''}" role="dialog" aria-modal="true" aria-label="${attr(title)}">
 <div class="modal-head"><h2>${esc(title)}</h2>
 ${headerAction?`<div class="modal-head-actions">${headerAction}${close}</div>`:close}</div>
 <div class="modal-body">${body}</div></section></div>`;
 $('.modal-head [data-act="close-modal"]').focus();
 return true;
}
function closeModal(){if(!$('#modal-root').children.length||!canCloseModal())return;pendingText=null;importRescue=null;$('#modal-root').innerHTML='';if(modalOrigin?.isConnected)modalOrigin.focus();else vp.focus({preventScroll:true});}
let pendingText=null;
function editObject(o,{creating=false}={}){pendingText=creating?o:null;openModal(o.kind==='frame'?'编辑分组':'编辑对象',`<form id="edit-form" data-id="${attr(o.id)}"><label for="edit-title">标题</label><input id="edit-title" value="${attr(o.title||'')}" maxlength="120"/>${o.kind!=='frame'&&o.kind!=='image'?`<label for="edit-text">内容</label><textarea id="edit-text" rows="6">${esc(o.text||'')}</textarea>`:''}<div class="modal-actions"><button type="button" class="secondary-btn" data-act="close-modal">取消</button><button class="primary-btn" type="submit">保存修改</button></div></form>`);$('#edit-title').focus();}
async function projectMenu(){
 const current=project;
 let projects=[],drafts=[];
 try{projects=await listProjects();drafts=await listDrafts();}catch{toast('项目列表暂不可用');}
 if(current!==project)return;
 openModal('项目管理',`<form id="rename-form"><label for="rename">项目名称</label><div class="input-row">
 <input id="rename" value="${attr(project.name)}" maxlength="120"/><button class="primary-btn" type="submit">保存</button></div></form>
 <div class="menu-divider"></div>
 <button class="menu-row" data-act="new-project">${icon('plus',18)} 新建空白画布</button>
 ${project.settings.caseStudy===1?'<button class="menu-row" data-act="case-study">查看本案制作过程</button>':''}
 <button class="menu-row" data-act="restore-demo">${icon('grid',18)} 打开新的示例</button>
 <button class="menu-row" data-act="import-project">${icon('upload',18)} 导入项目副本</button>
 <button class="menu-row" data-act="export">${icon('download',18)} 导出当前项目</button>
 ${documentState.recovery?'<button class="menu-row" data-act="current-project">打开最新保存稿</button>':`<button class="menu-row" data-act="checkpoint">${icon('clock',18)} 浏览上次保存检查点</button>`}
 ${documentState.recovery?`<p class="recovery-note">${esc(documentState.recovery)}</p>`:''}
 ${documentState.recovery&&!documentState.failedId?`<button class="menu-row" data-act="rescue-copy">${icon('copy',18)} ${exceedsProjectLimits(project)?'另存选中对象':'另存可编辑副本'}</button>`:''}
 ${drafts.map(item=>`<button class="menu-row" data-recovery-draft="${attr(item.key)}">从恢复草稿另存 · ${esc(item.name)}</button>`).join('')}
 ${projects.filter(item=>item.id!==project.id).map(item=>`<button class="menu-row" data-project="${attr(item.id)}">${icon('folder',18)} ${esc(item.name)}</button>`).join('')}`);
}
const modelChanges=typeof BroadcastChannel==='undefined'?null:new BroadcastChannel('zeno-model-catalog');
async function updateModels(announce=false){
 const available=await refreshModels(MODELS);
 if(project)renderComposer();
 if(announce)modelChanges?.postMessage('changed');
 return available;
}
modelChanges?.addEventListener('message',()=>void updateModels().catch(()=>{}));
window.addEventListener('focus',()=>void updateModels().catch(()=>{}));
function settingsMenu(options={}){
 const storage='<button type="button" class="secondary-btn compact" data-act="storage" aria-haspopup="dialog">数据与存储</button>';
 if(!openModal('模型','<div id="provider-settings" class="mh-settings"></div>',true,storage))return;
 closeProviderSettings=mountProviderSettings($('#provider-settings'),{...options,onChange:(announce)=>updateModels(announce).catch(()=>{}),
  onChoose:id=>{setModel(id);closeModal();}});
}
function modelSetup(){
 openModal('本机模型配置',`<p>在运行 Zeno Canvas 的 PowerShell 终端设置模型 Key 和已授权的调用次数，然后重启网关。</p>
 <pre class="json-view">ARK_API_KEY
OPENAI_API_KEY
ZENO_MAX_PAID_CALLS
ZENO_MODEL_CALL_LIMITS</pre><p>OpenAI 模型另需设置相应预算预留。详细步骤见工程的 <code>docs/DEPLOYMENT.md</code>。</p>
 <div class="modal-actions"><button class="secondary-btn" data-act="settings">返回模型</button></div>`);
}
function referenceMenu(){openModal('引用画布对象',`<button class="text-btn" data-act="creative-context">项目风格与约束</button><div class="reference-list">${project.objects.map(o=>`<label class="reference-row"><input type="checkbox" data-ref-check="${attr(o.id)}" ${(explicitRefs.has(o.id)||(!targetPinned&&selection.has(o.id)))?'checked':''}/>${o.kind==='image'?`<img src="${safeImage(o.src)?attr(o.src):''}" alt=""/>`:icon(o.kind==='frame'?'frame':o.kind==='note'?'note':'text',18)}<span>${esc(o.title||o.kind)}</span></label>`).join('')||'<p class="muted">画布中暂无对象</p>'}</div><div class="modal-actions"><button class="primary-btn" data-act="close-modal">完成</button></div>`);}
function requestNow(){
 const canvasObjects=revisionDraft?.source?[revisionDraft.source]:project.objects;
 return buildRequest({prompt:prompt.trim(),mode,model,objects:contexts(),canvasObjects,sourceId:activeSource,ratio,explicit:true,creativeContext:effectiveContext()});
}
function planRequest(request,source){
 const selected=MODELS.find(item=>item.id===request.model);
 if(selected?.managed)request.target={channelLabel:selected.channelLabel,host:selected.host,upstreamModel:selected.upstreamModel,
  profileId:selected.profileId,revision:selected.routeRevision};
 return buildOperationPlan(request,selected,source,{guideSelection:true});
}
function planNow(){
 const request=requestNow();
 return planRequest(request,getDisplayObject(request.sourceId));
}
let previewReq=null;
function requestPreview(request,billing){
 const plan=request?null:planNow();
 const req=request||plan.request;
 previewReq=req;
 const images=[...new Set([req.sourceId,...(req.referenceIds||[])].filter(Boolean))]
  .map(id=>canvasVersion(project,id)).filter(image=>image&&safeImage(image.src));
 const compiled=plan?.providerPrompt||(req.planVersion===1&&req.model!=='mock'&&req.context
   ?providerPrompt({...req,bindings:req.plan?.bindings},req.target?.profileId||req.model):'');
 openModal('请求预览',`<div class="request-scope">${esc(operationLabels[req.operation]||req.operation)}
 ${req.sourceId?` · ${esc(canvasVersion(project,req.sourceId)?.title||'图像')}`:''}
 ${req.operation==='image.edit'?` · ${editableAreas(req.annotations||[]).length} 个编辑区`:''}</div>
 ${req.target?`<p class="request-route">${esc(req.target.channelLabel)} · ${esc(req.target.host)}
 · ${(req.referenceIds?.length||0)+(req.sourceId?1:0)} 张图片</p>`:''}
 ${plan?.error?`<p class="request-error" role="status">${esc(plan.error)}</p>`:''}
 <section class="request-brief">
  <div>${images.map(image=>`<img src="${attr(image.src)}" alt="${attr(image.title)}">`).join('')}</div>
  <p>${esc(req.prompt)}</p>
  <small>${req.model==='mock'?'Canvas Mock · 在本机模拟，不会发送给外部模型':esc(req.target?.upstreamModel||req.model)}
  · ${req.referenceIds?.length||0} 张参考图 · ${req.annotations?.filter(a=>a.role==='protect').length||0} 个保护区${req.canvasGuide?(req.outpaintGuideReference?' · 独立草图参考':' · 已叠入 '+esc(req.canvasGuide.count)+' 项草图'):''}${req.selectionGuidance?.guideId?' · 含有效选区引导图':req.selectionGuidance?' · 参考图已满或请求过长，使用坐标提示':''}</small>
 </section>
 <details><summary>请求数据 · JSON</summary><pre class="json-view">${esc(JSON.stringify(req,null,2))}</pre></details>
 ${compiled?`<details><summary>发送给模型的完整文字</summary><pre class="json-view small">${esc(compiled)}</pre></details>`:''}
 ${billing?`<details><summary>调用用量</summary><p>${billing.estimated != null ?
  '本机预留 '+esc(money(billing.estimated,billing.currency))+' · ' : ''}实际费用未知</p></details>`:''}
 <div class="modal-actions wrap"><button class="secondary-btn" data-act="copy-request">复制 JSON</button>
 <button class="secondary-btn" data-act="download-request">下载 JSON</button>
 ${editableAreas(req.annotations||[]).length?'<button class="secondary-btn" data-act="download-mask">导出蒙版 PNG</button>':''}
 ${req.annotations?.length?'<button class="secondary-btn" data-act="download-markup">导出标注图 PNG</button>':''}</div>`,true);
 if(req.canvasGuide){
  const thumb=$('.request-brief img');
  if(thumb)void thumb.decode().then(()=>{
   if(!thumb.isConnected)return;
   const guide=guidedImage(thumb,req);
   if(guide!==thumb){
    if(req.outpaintGuideReference){
     const reference=new Image();
     reference.alt='扩画位置草图';
     reference.src=guide.toDataURL('image/png');
     thumb.parentElement.append(reference);
    }else thumb.src=guide.toDataURL('image/png');
   }
  }).catch(()=>toast('无法显示草图预览'));
 }
 if(req.selectionGuidance?.guideId){
  const thumb=$('.request-brief img');
  if(thumb)void thumb.decode().then(()=>{
   if(!thumb.isConnected)return;
   const guide=new Image();
   guide.alt='有效选区引导，绿色可编辑，暗色保留';
   guide.src=editGuideImage(thumb,req.annotations).toDataURL('image/png');
   thumb.parentElement.append(guide);
  }).catch(()=>toast('无法显示选区引导图'));
 }
}
function helpMenu(){openModal('Zeno Canvas 使用指南',`<div class="help-grid">${toolbar.map(([t,i,l,k])=>`<div>${icon(i,17)}<span>${esc(l)}</span><kbd>${k}</kbd></div>`).join('')}<div>${icon('hand',17)}<span>临时平移</span><kbd>Space</kbd></div><div>${icon('undo',17)}<span>撤销 / 重做</span><kbd>Ctrl Z / ⇧Z</kbd></div><div>${icon('send',17)}<span>执行任务</span><kbd>Ctrl Enter</kbd></div><div>${icon('trash',17)}<span>删除选中</span><kbd>Delete</kbd></div></div><p class="muted">拖入图片或按 Ctrl+V 粘贴图片；双击文本编辑，双击图片预览。右键可打开快捷操作。点击「绘制选区」圈出修改范围，点击「保留」保护细节。滚轮缩放，空格拖拽平移。</p>${docsLink}`);}
function download(data,name,type){const url=URL.createObjectURL(new Blob([data],{type}));const a=document.createElement('a');a.href=url;a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(url),2000);}
function downloadSrc(src,name){const a=document.createElement('a');a.href=src;a.download=name;a.click();}
async function exportAnnotation(kind){const req=previewReq||requestNow();const o=canvasVersion(project,req.sourceId);if(!o?.src||!req.annotations?.length){toast('当前请求没有可导出的图片标注');return;}if(kind==='mask'&&!editableAreas(req.annotations).length){toast('当前请求没有可导出的编辑区');return;}try{const im=await loadImage(o.src);const c=kind==='mask'?selectionMask(req.annotations,im.naturalWidth,im.naturalHeight):rasterizeAnnotations(req.annotations,im.naturalWidth,im.naturalHeight,kind);c.toBlob(blob=>{if(blob){const url=URL.createObjectURL(blob);downloadSrc(url,`${kind}-${o.id}.png`);setTimeout(()=>URL.revokeObjectURL(url),2000);}});}catch(e){toast(e.message);}}
function downloadProjectFile(file,name){
 const url=URL.createObjectURL(file.blob);
 downloadSrc(url,name.replace(/[\\/:*?"<>|]/g,'-')+file.suffix);
 setTimeout(()=>URL.revokeObjectURL(url),30_000);
}
async function exportProject(){
 const snapshot=documentSnapshot();
 const state=documentState;
 try{
  const file=await exportBundle(snapshot);
  downloadProjectFile(file,snapshot.name);
  toast(file.hasMedia?'项目备份已生成，包含动画与视频':'项目备份已生成');
 }catch(error){
  if(!error.canvasFile){toast(error.message||'无法导出项目');return;}
  if(documentState!==state)return;
  if(!openModal('完整备份暂不可用',`<p>未能读取「${esc(snapshot.name)}」的动画与视频。可先下载当前画布、图片和编辑记录。恢复本机存储连接后，再导出含媒体的完整项目。</p>
   <div class="modal-actions"><button class="secondary-btn" data-act="close-modal">取消</button>
   <button class="primary-btn" data-act="export-canvas-only">仅导出画布</button></div>`))return;
  $('[data-act="export-canvas-only"]').onclick=()=>{
   downloadProjectFile(error.canvasFile,snapshot.name+' · 仅画布');
   closeModal();toast('画布副本已生成');
  };
 }
}
function openProject(p,{revision=0,recovery=null,legacy=false,activate=false,failedId=null,session=null}={}){
 lastObjectClick=null;
 cancelPointer(false);
 revisionDraft=null;
 project=p;
 documentState=session?.state||{id:p.id,revision,recovery,legacy,activate,failedId,changed:0,saved:0};
 coveragePreview=null;
 dismissedEmpty=false;
 history=session?.history||makeHistory(project,30);
 // A checkpoint preview temporarily shares the tab with the head's undo state.
 if(!checkpointSession&&!session)retainAssetURLs(project);
 copyBuffer=session?.clipboard||null;
 const workspace=session?.workspace||readWorkspace(p.id)||project.settings.workspace;
 selection=new Set(session?.selection||[]);
 explicitRefs=new Set(Array.isArray(workspace?.explicitRefs)?workspace.explicitRefs:[]);
 activeSource=typeof workspace?.activeSource==='string'?workspace.activeSource:
  workspace?.activeSource===null?null:getObject('source')?.id||null;
 targetPinned=!!workspace?.targetPinned;
 if(!session&&getObject(activeSource))selection.add(activeSource);
 prompt=typeof workspace?.prompt==='string'?workspace.prompt:activeSource?'将圈选的沙发改为浅米色布艺，其他保持不变。':'';
 mode=modes.some(item=>item[0]===workspace?.mode)?workspace.mode:'auto';
 model=typeof workspace?.model==='string'&&workspace.model?workspace.model:'mock';
 ratio=['auto','1:1','16:9','9:16'].includes(workspace?.ratio)?workspace.ratio:'auto';
 expanded=workspace?.expanded??!!activeSource;
 $('#prompt').value=prompt;
 panel=session?.panel||'';tab=session?.tab||'objects';closeModal();setTool('select');render();
 const stored=workspace?.view;
 if(stored&&[stored.x,stored.y,stored.z].every(Number.isFinite)&&stored.z>=.1&&stored.z<=4){view={...stored};updateView();}
 else fitAll();
 saveStatus(recovery?'只读恢复':'本地保存',recovery?'error':'');
 if(recovery)toast(recovery);
}
async function newProject(p,existing=false,{restoreAssets=false,previous=false,useDefault=false,media}={}){
 if(switching)return;
 if(busy){toast('请先停止运行中的任务');return;}
 switching=true;
 try{
  await persist();
  if(existing){
   const entry=await loadProjectEntry(p,{previous});
   if(!entry)throw Error('项目无法读取');
   if(previous){
    if(revisionDraft)cancelRevision();
    checkpointSession={state:documentState,history,workspace:{...workspace(),view:{...view}},selection:[...selection],
     clipboard:copyBuffer,panel,tab};
    openProject(entry.project,entry);
   }else{
    await activateProject(entry.project.id);
    const savedSession=checkpointSession;
    const session=savedSession?.state.id===entry.project.id&&savedSession.state.revision===entry.revision&&!entry.recovery
     ?savedSession:null;
    checkpointSession=null;
    openProject(entry.project,{...entry,session});
   }
  }else{
   const copy={...p,id:uid('project'),jobs:p.jobs.map(job=>job.status==='running'?{...job,status:'error',error:'导入副本中断的任务，可恢复指令'}:job)};
   if(useDefault)copy.settings={...copy.settings,workspace:{...copy.settings.workspace,model:localDefaultModel,ratio:MODELS.find(m=>m.id===localDefaultModel)?.defaultRatio||'auto'}};
   const recovery=exceedsProjectLimits(copy)?'项目超出当前编辑上限，已打开只读副本。可导出原项目或拆分后继续。':null;
   if(recovery&&media)throw Error('项目超出编辑上限，无法完整导入媒体包。原文件保持不变。');
   if(recovery){checkpointSession=null;openProject(copy,{recovery});}
   else{
    const saved=await saveProject(copy,{restoreAssets,media});
    const entry=restoreAssets?await loadProjectEntry(saved.id,{strict:true}):{project:copy,revision:saved.revision};
    if(!entry||entry.recovery)throw Error('未能重新读取备份，保留当前项目。');
    await activateProject(saved.id);
    checkpointSession=null;
    openProject(entry.project,entry);
   }
  }
  void resumePending();
 }catch(error){toast(error.message||'无法打开项目');}
 finally{switching=false;}
}
async function importImages(files,position){const state=documentState;const allowed=[...files].filter(f=>['image/png','image/jpeg','image/webp','image/gif'].includes(f.type));if(!allowed.length){toast('请选择 PNG、JPEG、WebP 或 GIF 图片');return;}if(state.recovery||revisionDraft||allowed.length+project.objects.length>MAX_OBJECTS){toast('此项目只读或已达到对象上限');return;}let ids=[];const objects=[];let pos=position||[(-view.x+vp.clientWidth/2)/view.z-150,(-view.y+vp.clientHeight/2-100)/view.z-100];for(const [i,f] of allowed.entries()){try{if(f.size>16*1024*1024)throw Error('单张图片不能超过 16 MB');const {src}=await addAsset(f);const im=await loadImage(src);if(im.naturalWidth*im.naturalHeight>40e6)throw Error('图片像素过大');const w=Math.min(380,Math.max(100,im.naturalWidth));const o={id:uid('img'),kind:'image',title:f.name.replace(/\.[^.]+$/,''),src,pixelWidth:im.naturalWidth,pixelHeight:im.naturalHeight,x:pos[0]+i*32,y:pos[1]+i*32,w,h:Math.max(1,w*im.naturalHeight/im.naturalWidth),annotations:[]};if(documentState!==state)return;knownCanvasImage(o);objects.push(o);ids.push(o.id);}catch(e){toast(e.message||'图片导入失败');}}
 if(documentState!==state||switching)return;
 if(ids.length&&commit(candidate=>{candidate.objects.push(...objects);},{after:()=>{
  selection=new Set(ids);if(!targetPinned)activeSource=ids.at(-1);setTool('select');
 }})){toast(`已导入 ${ids.length} 张图片`);return ids;}
}
function duplicateObjects(){
 if(selection.size)placeCopies(selectedTree(),24);
}
function selectedTree(){
 const roots=[...selection];
 const ids=new Set(descendants(project.objects,roots));
 return {roots,objects:project.objects.filter(o=>ids.has(o.id))};
}
function placeCopies({roots,objects},offset){
 if(project.objects.length+objects.length>MAX_OBJECTS){toast('复制后将超过 2,000 个对象，本次未复制。');return;}
 const map=new Map(objects.map(o=>[o.id,uid()]));
 const copies=objects.map(o=>({...clone(o),id:map.get(o.id),x:o.x+offset,y:o.y+offset,
  title:(o.title||o.kind)+' 副本',parent:map.get(o.parent)}));
 commit(candidate=>{candidate.objects.push(...copies);},{after:()=>{selection=new Set(roots.map(id=>map.get(id)));}});
}
function deleteSelected(){
 if(!selection.size)return;
 const ids=[...selection];
 commit(candidate=>{
  for(const image of candidate.objects.filter(object=>selection.has(object.id)))rememberVersion(candidate,image,{updateDraft:true});
  deleteObjects(candidate,ids);
 },{after:()=>{
  selection.clear();
  explicitRefs=new Set([...explicitRefs].filter(id=>getObject(id)||canvasVersion(project,id)));
 }});
}
function taskAssets(request) {
 const ids=new Set([request.sourceId,request.outpaintSourceId,...(request.referenceIds||[])]);
 return [...ids].map(id=>canvasVersion(project,id)).filter(Boolean);
}
function sameTaskSource(a,b){
 if(!a.outpaintSourceId&&!b.outpaintSourceId)return a.sourceId===b.sourceId;
 return a.outpaintSourceId===b.outpaintSourceId&&a.outpaintSettings?.side===b.outpaintSettings?.side&&
  a.outpaintSettings?.amount===b.outpaintSettings?.amount&&JSON.stringify(a.canvasGuide?.paths)===JSON.stringify(b.canvasGuide?.paths);
}
let checkingModel=false;
async function run(outpaint){
 if(busy){busy.controller.abort();return;}
 if(switching||checkingModel)return;
 if(documentState.recovery){toast('请先另存可编辑副本');return;}
 if(revisionDraft){toast('请先应用或取消修订草稿');return;}
 if(!outpaint&&!prompt.trim()){showComposer();toast('请输入任务指令');return;}
 const plan=outpaint?planRequest(outpaint.request,outpaint.input):planNow();
 const req=plan.request;
 const clickedModel=MODELS.find(item=>item.id===req.model);
 let selected=clickedModel;
 if(req.model!=='mock'){
  const documentAtClick=documentState;
  const projectAtClick=project;
  const inputAtClick=JSON.stringify([workspace(),[...selection]]);
  checkingModel=true;
  let available;
  try{available=await updateModels();}catch{toast('本机网关暂不可用');return;}
  finally{checkingModel=false;}
  if(outpaint&&!outpaint.current())return;
  if(documentAtClick!==documentState||projectAtClick!==project||switching||busy||revisionDraft||
   inputAtClick!==JSON.stringify([workspace(),[...selection]])){
   toast('指令或画布已变更，请核对后重新执行。');
   return;
  }
  if(!available){toast('模型会话已变更，请核对后重新执行。');return;}
  selected=available.find(item=>item.id===req.model);
  if(selected?.managed&&(clickedModel?.routeRevision!==selected.routeRevision||
    clickedModel?.grantId!==selected.grantId||clickedModel?.canvasAccess!==selected.canvasAccess)){
   toast('渠道或授权已变更，请核对后重新执行。');
   return;
  }
 }
 if(!selected){if(!outpaint&&!vaultUnlocked()&&req.model.startsWith('m-'))settingsMenu();toast('原渠道不可用，请解锁或重新选择');return;}
 if(plan.error){toast(plan.error);return;}
 if(!selected.ready||selected.managed&&!selected.createOperations?.includes(req.operation)){
  if(!outpaint){
   if(selected.managed)settingsMenu({bindingId:selected.id,page:selected.grantId?'grants':'channels'});
   else settingsMenu();
  }
  toast(selected.blockedReason||'请选择已启用且已授权此操作的模型');return;
 }
 if(project.objects.length>=MAX_OBJECTS&&!['layout','video.generate'].includes(req.operation)){toast('项目已达到对象上限，请先移除对象');return;}
 if(outpaint){
  const versions=project.versions||{};
  const required=Object.hasOwn(versions,outpaint.source.id)?2:3;
  if(Object.keys(versions).length+required>MAX_VERSIONS){
   toast('项目版本空间不足，无法保存本次扩画。');return;
  }
 }
 if(req.model!=='mock'){
  const unfinished=project.jobs.some(job=>['unknown','ready','awaiting-result'].includes(job.status)&&job.request.model===req.model&&
   sameTaskSource(job.request,req)&&job.request.operation===req.operation&&job.request.prompt===req.prompt);
  if(unfinished){panel='open';tab='jobs';renderInspector();toast('相同指令已有待处理的任务，请先查询或放置原任务结果。');return;}
  if(selected.remaining<=0){toast('网关授权调用次数已用完');return;}
  if(req.operation==='image.edit'){
   const target=outpaint?.input||getObject(req.sourceId);
   const mask=selectionMask(req.annotations,target.pixelWidth,target.pixelHeight);
   const rgba=mask.getContext('2d').getImageData(0,0,mask.width,mask.height).data;
   mask.width=0;
   if(!rgba.some((value,index)=>index%4===3&&value)){toast('编辑区已被完全保护');return;}
  }
  if(!selected.managed){
   const scope=req.operation==='image.edit'
    ?`「${(outpaint?.source||getObject(req.sourceId)).title||'图像'}」 · ${plan.areaCount} 个编辑区，保护其余像素。\n`:'';
   const reserve=money(selected.reserve,selected.currency);
   if(!confirm(`${operationLabels[req.operation]}\n${scope}将向 ${selected.provider} 发送指令和 ${req.referenceIds.length+(req.sourceId?1:0)} 张图片。\n本机预留 ${reserve}，实际费用以供应商账单为准。继续？`))return;
  }
 }
 const snapshot=clone(outpaint?[outpaint.input,outpaint.source]:taskAssets(req));
 if(outpaint)closeModal();
 await performJob({id:uid('job'),createdAt:Date.now(),request:req,status:'running'},snapshot,false,selected);
}
function auditResult(record,output,assets,follow){
 const saved={...record,status:'success',error:undefined,output:undefined};
 delete saved.output;
 return commit(candidate=>{
  if(!availableResultSpace(candidate,output))return false;
  for(const image of assets)rememberVersion(candidate,image);
  const object=insertResult(candidate,materializeResult(output),record.request);
  if(record.batchId&&object?.kind==='image'){
   object.title=(record.evidence==='fixture'?'Fixture · ':'')+record.request.target.channelLabel+' · 方案 '+record.candidate;
   rememberVersion(candidate,object,{updateDraft:true});
  }
  saved.resultId=object?.id||null;
  upsertJob(candidate,saved);
  return object||null;
 },{background:true,after:object=>{
  if(!object||!follow||revisionDraft||pointer||$('.modal'))return;
  selectCreated(object,hasInheritedEdit(object));
  if(object.kind==='image')mode=hasInheritedEdit(object)?'image.edit':'auto';
  if(record.request.outpaintSourceId){
   model=record.request.model;ratio='auto';expanded=true;explicitRefs.clear();
   prompt=record.request.outpaintSettings?.instruction||record.request.prompt;
   $('#prompt').value=prompt;
  }
  setTool('select');
  // The committed document is now selected; render again after positioning.
  focusObject(object);
 }});
}
function acceptResult(record,result,assets,follow){
 const output=pendingResult(result,record.request);
 if(output.image)knownCanvasImage(output.image);
 const audit={...record,status:'ready',resultId:null,
  note:result.note,precision:result.precision,providerRequestId:result.providerRequestId,
  billing:result.billing||record.billing,evidence:result.evidence,durationMs:Date.now()-record.createdAt};
 if(auditResult(audit,output,assets,follow)){
  toast(result.note||'已添加到画布');return;
 }
 const held={...audit,output,error:'结果已取回。请释放画布或版本空间，再放置结果。'};
 const staged=commit(candidate=>{
  for(const image of assets)rememberVersion(candidate,image);
  upsertJob(candidate,held);
 },{background:true,undoable:false});
 if(!staged){
  const fallback={...audit,status:'awaiting-result',error:'结果超出项目可保存容量。可查询原任务，释放空间后重新取回。'};
  commit(candidate=>upsertJob(candidate,fallback),{background:true,undoable:false});
  toast(fallback.error);
 }else{
  panel='open';tab='jobs';renderInspector();toast(held.error);
 }
}
function placeReady(job){
 if(busy||revisionDraft||!job?.output)return;
 const assets=taskAssets(job.request);
 if(!auditResult(job,job.output,assets,true)){
  toast('项目空间不足，请释放空间或另存结果项目。');return;
 }
 toast('已放置原任务结果');
}
async function copyReady(job){
 if(busy||revisionDraft||!job?.output)return;
 const assets=taskAssets(job.request).map(object=>({...clone(object),parent:undefined}));
 const objects=assets.filter(object=>!object.outpaintInput);
 const snapshot={...emptyProject(),name:project.name+' · 任务结果',objects,jobs:[clone(job)],
  settings:{...project.settings,workspace:{...workspace(),activeSource:job.request.outpaintSourceId||job.request.sourceId}}};
 for(const asset of assets)if(asset.outpaintInput)rememberVersion(snapshot,asset);
 const current=documentState;
 await newProject(snapshot);
 if(documentState!==current)placeReady(project.jobs.find(record=>record.id===job.id));
}
function compareCandidates(id){
 const options=project.jobs.filter(j=>j.batchId===id&&j.status==='success')
  .sort((a,b)=>a.candidate-b.candidate).slice(0,4)
  .map(job=>({job,image:canvasVersion(project,job.resultId)})).filter(item=>item.image);
 if(!options.length){toast('暂无可查看的方案');return;}
 openModal('对比方案',`<div class="candidate-grid">${options.map(({job,image},i)=>`
  <section><div class="candidate-caption">方案 ${String(job.candidate??i+1).padStart(2,'0')}${job.evidence==='fixture'?'<span>本地测试</span>':''}</div><button data-zoom-candidate="${i}"><img alt="${esc(image.title)}" src="${attr(image.src)}"/></button>
  <strong>${esc(job.request.target?.channelLabel||image.title)}</strong><small>${esc(job.request.target?.upstreamModel)} · ${image.pixelWidth} × ${image.pixelHeight}</small>
  <button class="secondary-btn" data-pick-candidate="${i}">选择此方案</button></section>`).join('')}</div>`,true);
 $('.candidate-grid').onclick=e=>{
  const button=e.target.closest('button');
  if(!button)return;
  if(button.hasAttribute('data-zoom-candidate'))previewImage(options[button.dataset.zoomCandidate].image);
  else{closeModal();pickVersion(options[button.dataset.pickCandidate].image.id);}
 };
}
function exploreImages(){
 if(busy||revisionDraft||switching||checkingModel||documentState.recovery)return;
 if(!prompt.trim()){toast('请输入任务指令');return;}
 const current=project;
 const snapshot=()=>JSON.stringify([workspace(),[...selection]]);
 const intent=snapshot();
 const input={prompt:prompt.trim(),mode:requestNow().operation,objects:clone(contexts()),sourceId:activeSource,
  canvasObjects:project.objects,creativeContext:effectiveContext(),ratio};
 chooseCandidates({models:MODELS,input,openModal,esc,onStart:async(entries,root)=>{
  const catalog=await updateModels();
  if(!root.isConnected)return;
  if(busy||switching||checkingModel||revisionDraft||project!==current||snapshot()!==intent)
    throw Error('画布或指令已变化，请重新选择方案');
  if(project.objects.length+entries.length>MAX_OBJECTS)throw Error('画布空间不足，请先移除对象');
  for(const entry of entries){
   const next=catalog?.find(m=>m.id===entry.model.id);
   if(!next||!eligible(next,input.mode)||next.routeRevision!==entry.model.routeRevision||
      next.grantId!==entry.model.grantId||next.reserve!==entry.model.reserve||
      entries.filter(e=>e.model.id===next.id).length>next.remaining)throw Error('授权或配置已改变，请重新选择方案');
   if(project.jobs.some(j=>['unknown','ready','awaiting-result'].includes(j.status)&&j.request.model===next.id&&
      j.request.operation===input.mode&&j.request.prompt===input.prompt&&j.request.sourceId===entry.request.sourceId))
     throw Error('请先处理相同指令的待取回任务');
   entry.model=next;
  }
  const budgetError=candidateBudgetError(entries);
  if(budgetError)throw Error(budgetError);
  for(const entry of entries)entry.assets=clone(taskAssets(entry.request));
  closeModal();
  const group={id:uid('batch'),controller:new AbortController(),event:'准备 '+entries.length+' 个方案'};
  busy=group;renderComposer();
  let finished=0;
  try{
   await dispatchCandidates(entries,group.controller.signal,async entry=>{
    const {model:target,request,assets}=entry;
    await performJob({id:uid('job'),batchId:group.id,candidate:entries.indexOf(entry)+1,
     createdAt:Date.now(),request,status:'running'},assets,false,target,group);
    group.event='已处理 '+(++finished)+' / '+entries.length+' 个方案';renderComposer();
   });
  }catch(error){toast(error.message);}
  finally{
   busy=null;panel='open';tab='jobs';render();
   if(!pointer&&!revisionDraft&&!$('.modal')&&!$('dialog[open]'))fitAll();
   void updateModels().catch(()=>{});
  }
 }});
}
async function performJob(initial,objects,recovering=false,selected,group){
 const job=clone(initial);
 const controller=group?.controller||new AbortController();
 const req=job.request;
 const paid=req.model!=='mock';
 const workspaceAtStart=JSON.stringify(workspace());
 const selectionAtStart=[...selection].join(',');
 busy=group||{controller,video:req.operation==='video.generate',event:recovering?'恢复执行记录':'准备执行',id:job.id};
 renderComposer();
 const options={objects,signal:controller.signal,assetOutput:true,selected,onEvent:event=>{
  if(busy?.id===job.id){busy.event=event;renderComposer();}
 },onSubmitted:async({fit})=>{
  job.fit=fit;
  job.submissionPrepared=true;
  if(!commit(candidate=>{
   for(const image of objects)rememberVersion(candidate,image);
   upsertJob(candidate,job);
  },{background:true,undoable:false}))throw Error('无法保存任务记录，未提交请求');
  await persist();
 }};
 try{
  const result=recovering?await recoverRemote(req,{...options,fit:job.fit}):await executeRequest(req,options);
  controller.signal.throwIfAborted();
  if(result.type==='image'&&result.src.startsWith('data:'))result.src=(await readInlineAsset(result.src)).src;
  controller.signal.throwIfAborted();
  const follow=!group&&workspaceAtStart===JSON.stringify(workspace())&&selectionAtStart===[...selection].join(',');
  if(result.type==='video'){
   const record={...job,billing:result.billing,evidence:result.evidence,
    providerRequestId:result.providerRequestId,durationMs:Date.now()-job.createdAt,error:undefined};
   try{
    await saveGeneratedVideo(project.id,new File([result.blob],'video.mp4',{type:'video/mp4'}),req.id);
    record.status='success';
   }catch(error){
    record.status='awaiting-result';
    record.error='视频已生成，但无法保存到媒体库。可查询原任务。'+error.message;
   }
   commit(candidate=>upsertJob(candidate,record),{background:true,undoable:false});
   panel='open';tab='jobs';toast(record.error||'视频已保存到动画与视频');
  }else acceptResult(job,result,objects,follow);
 }catch(error){
  const cancelled=error.name==='AbortError';
  const boundaryConflict=error.code==='edit_boundary_conflict';
  Object.assign(job,{status:error.name==='AdmissionUnknown'?'unknown':cancelled?'cancelled':'error',
    error:cancelled?(paid?'本地已停止等待，远端执行与费用未知':'已停止'):(error.message||'执行失败'),
    billing:error.billing||job.billing,durationMs:Date.now()-job.createdAt,
    ...(boundaryConflict&&{boundaryConflict,providerRequestId:error.providerRequestId,evidence:error.evidence})});
  commit(candidate=>{
   if(req.outpaintSourceId)for(const image of objects)rememberVersion(candidate,image);
   upsertJob(candidate,job);
  },{background:true,undoable:false});
  if(boundaryConflict){panel='open';tab='jobs';}
  toast(job.error);
 }finally{
  if(!group){
   busy=null;renderComposer();renderInspector();
   if(paid)void refreshModels(MODELS).then(renderComposer).catch(()=>{});
  }
 }
}
function redrawRegion(){
 const form=$('#region-form');
 const object=form&&getDisplayObject(form.dataset.id);
 const annotation=form&&readRegionDraft(form,object);
 if(!annotation)return;
 closeModal();selection=new Set([object.id]);
 beginAnnotation(annotation.role||'edit');
 replacingRegion={area:annotation};
 annoTool=annotation.type;
 showAnnotMenu=false;render();
}
function beginAnnotation(role,operation='append'){
 replacingRegion=null;
 const image=getSelected().find(o=>o.kind==='image')||getDisplayObject(activeSource);
 if(!image){toast('请先选中一张图片');return;}
 if(documentState.recovery){toast('请先另存可编辑副本');return;}
 annotationOperation=operation;
 setActiveSource(image.id,true);
 if(role==='protect'&&['point','arrow'].includes(annoTool))annoTool='rect';
 annoRole=role;mode='image.edit';expanded=true;
 setTool('annotate');renderComposer();placeAnnotationMenu();save();
}
function editRegion(object,index){
 const area=currentAreas(object)[index];
 if(!area)return;
 const referenceOptions=availableVersions(project).filter(o=>o.id!==object.id);
 openModal('编辑选区',`<form id="region-form" data-id="${attr(object.id)}" data-region-id="${attr(area.id)}">
 <label for="region-intent">区域指令</label><input id="region-intent" maxlength="160" value="${attr(area.intent||'')}"/>
 ${['point','arrow'].includes(area.type)?'':`<label for="region-role">用途</label><select id="region-role">
 <option value="edit" ${area.role!=='protect'?'selected':''}>编辑区</option><option value="protect" ${area.role==='protect'?'selected':''}>保护区</option></select>`}
 <label>区域参考图</label><div class="reference-list">${referenceOptions.map(o=>`<label class="reference-row">
 <input type="checkbox" name="region-ref" value="${attr(o.id)}" ${area.referenceIds?.includes(o.id)?'checked':''}/>
 <img src="${attr(o.src)}" alt=""/>${esc(o.title)}</label>`).join('')||'<p class="muted">暂无参考图</p>'}</div>
 <div class="modal-actions"><button type="button" class="secondary-btn" data-act="redraw-region">重画形状</button><button class="primary-btn" type="submit">保存选区</button></div></form>`);
}
function pickVersion(id){
 if(revisionDraft)cancelRevision();
 const visible=getObject(id);
 if(visible){setActiveSource(id,true);selectObject(id);focusObject(visible);save();return;}
 const original=canvasVersion(project,id);
 if(!original)return;
 openModal('归档版本',`<figure class="archived-version"><img src="${attr(original.src)}" alt="${attr(original.title)}"/>
 <figcaption>${esc(original.title)} · 只读</figcaption></figure>
 <div class="modal-actions"><button class="secondary-btn" data-act="close-modal">关闭</button>
 <button class="primary-btn" data-restore-version="${attr(id)}">恢复为分支</button></div>`);
}
function adjacentPosition(){
 const edge=bounds(project.objects);
 return {x:project.objects.length?edge.x+edge.w+65:70,y:project.objects.length?edge.y+26:50};
}
function expandImage(image,retry){
 if(image?.kind!=='image')return;
 if(busy||checkingModel||switching||revisionDraft||documentState.recovery){toast('请先结束当前操作，再扩画');return;}
 if(!openModal('扩画',`<form id="expand-form"><fieldset>
  <div class="expand-layout"><div class="expand-options">
   <label>扩画方向<select name="side"><option value="right">向右</option><option value="left">向左</option><option value="top">向上</option><option value="bottom">向下</option></select></label>
   <label>增加幅度<select name="amount"><option value=".10">10%</option><option value=".25" selected>25%</option><option value=".50">50%</option><option value="1">100%</option></select></label>
   <label>编辑模型<select name="editModel"></select></label>
   <p class="muted" id="expand-dimensions" role="status"></p>
   <p class="muted" id="expand-drawing-hint">可在整张图上画草图，标出主体的位置和大小。斜纹是新增画幅。留空会自然延伸画面。</p>
  </div>
  <div class="expand-preview"><img src="${attr(image.src)}" alt="原图在扩画中的位置"><div class="expand-strip" aria-hidden="true"></div><canvas aria-label="在整张预览图上画草图" aria-describedby="expand-drawing-hint"></canvas></div>
  </div>
  <div class="expand-tools"><div class="expand-draw-tools" role="group" aria-label="扩画绘图工具">
   ${[['stroke','pen','画笔'],['ellipse','circle','椭圆'],['rect','square','矩形']].map(([id,symbol,label])=>
    `<button type="button" class="secondary-btn compact" data-sketch-tool="${id}" aria-pressed="${id==='stroke'}">${icon(symbol,15)} ${label}</button>`).join('')}
  </div><button type="button" class="secondary-btn compact" data-undo-sketch>撤销一笔</button></div>
  <label>扩画要求（可选）<input name="instruction" maxlength="1600" placeholder="例如：沿着草图画一艘白帆船"></label>
  <div class="modal-actions"><button type="button" class="secondary-btn" data-act="close-modal">取消</button>
  <button type="button" class="text-btn" value="prepare">仅创建底图</button>
  <button type="submit" class="primary-btn" value="generate">生成扩画</button></div>
 </fieldset></form>`,true))return;
 const form=$('#expand-form'), preview=form.querySelector('.expand-preview'), photo=preview.querySelector('img');
 const side=form.elements.side, amount=form.elements.amount;
 const generate=form.querySelector('[value=generate]'), prepare=form.querySelector('[value=prepare]'), dimensions=$('#expand-dimensions');
 const picker=form.elements.editModel;
 if(retry){
  side.value=retry.side;
  amount.value=[...amount.options].find(option=>Number(option.value)===retry.amount)?.value||amount.value;
  form.elements.instruction.value=retry.instruction;
 }
 for(const option of $('#model').options){
  const item=MODELS.find(m=>m.id===option.value);
  if(item?.ready&&item.remaining!==0&&(item.managed?item.createOperations:item.operations)?.includes('image.edit'))
   picker.add(new Option(option.text,item.id));
 }
 const preferred=retry?.model||model;
 picker.value=[...picker.options].some(o=>o.value===preferred)?preferred:'mock';
 picker.onchange=()=>{generate.textContent=picker.value==='mock'?'本地模拟扩画':'生成扩画';};
 picker.onchange();
 const sketch=outpaintSketch(preview.querySelector('canvas'),form.querySelector('[data-undo-sketch]'),
  form.querySelector('.expand-draw-tools'),retry?.paths);
 const state=documentState;
 const update=()=>{
  const layout=expansion(image.pixelWidth,image.pixelHeight,side.value,Number(amount.value));
  const {width,height,imageX,imageY}=layout;
  const scale=Math.min(1,800/width,Math.max(180,Math.min(390,innerHeight*.45))/height);
  preview.style.width=Math.round(width*scale)+'px';
  preview.style.aspectRatio=width+'/'+height;
  photo.style.left=100*imageX/width+'%';
  photo.style.top=100*imageY/height+'%';
  photo.style.width=100*image.pixelWidth/width+'%';
  photo.style.height=100*image.pixelHeight/height+'%';
  sketch.update(layout);
  prepare.disabled=generate.disabled=width*height>40e6;
  dimensions.textContent=prepare.disabled?'扩画后超过像素上限，请减小幅度。':
   `${image.pixelWidth} × ${image.pixelHeight} → ${width} × ${height} 像素`;
  return layout;
 };
 side.onchange=amount.onchange=update;
 update();
 async function finish(runNow){
  if(prepare.disabled||form.querySelector('fieldset').disabled)return;
  const layout=update(), direction=side.selectedOptions[0].text;
  const {width,height,strip}=layout;
  const current=()=>form.isConnected&&state===documentState&&canvasVersion(project,image.id)?.src===image.src;
  form.querySelector('fieldset').disabled=true;
  try{
   const original=await loadImage(image.src);
   if(!current())return;
   if(original.naturalWidth!==image.pixelWidth||original.naturalHeight!==image.pixelHeight)throw Error('原图尺寸已变更，请重新导入');
   const strokes=sketch.strokes;
   const blob=await expandedImage(original,layout);
   if(!current())return;
   const {src}=await addAsset(blob);
   if(!current())return;
   const displayWidth=image.w*width/image.pixelWidth;
   const draft={
    id:uid('img'),kind:'image',title:`${(image.title||'图片').slice(0,104)} · 扩画底图`,src,
    ...adjacentPosition(),w:displayWidth,h:displayWidth*height/width,pixelWidth:width,pixelHeight:height,
    sourceId:image.id,
    outpaintSketchPaths:strokes,
    annotations:[{id:uid('anno'),type:'rect',role:'edit',
     intent:`${direction}扩画，重绘新增的整条区域。沿接缝延续原图的背景、透视、图案与光影。${strokes.length?sketchIntent:'如要求添加主体，请将完整主体安排在新增区域内。'}`,
     x:strip.x/width,y:strip.y/height,w:strip.w/width,h:strip.h/height}],
   };
   draft.outpaintAreaId=draft.annotations[0].id;
   draft.annotations.push(...sketchEditAreas(strokes,draft.annotations[0],width,height));
   const instruction=form.elements.instruction.value.trim();
   const description=instruction||`${direction}延续原图的背景、透视和光线，填满新增区域，让边缘自然衔接。${strokes.length?'将草图按其位置、比例与轮廓细化为符合原画风格的内容。':'延续已有场景，避免引入新的独立主体或文字。'}`;
   if(runNow){
    draft.outpaintInput=true;
    const request=buildRequest({prompt:description,mode:'image.edit',model:picker.value,objects:[draft],
     canvasObjects:[draft],sourceId:draft.id,explicit:true,creativeContext:effectiveContext(draft)});
    request.outpaintSourceId=image.id;
    request.outpaintSettings={side:side.value,amount:Number(amount.value),instruction};
    await run({request,input:draft,source:image,current});
    return;
   }
   if(commit(candidate=>{candidate.objects.push(draft);},{after:()=>{
    selectCreated(draft,true);
    mode='image.edit';ratio='auto';expanded=true;
    model=picker.value;
    explicitRefs.clear();
    prompt=description;
    $('#prompt').value=prompt;
   }})){
    closeModal();
    focusObject(draft);
    $('#prompt').focus();
   }
  }catch(error){if(current())toast(error.message);}
  finally{if(form.isConnected){form.querySelector('fieldset').disabled=false;update();}}
 }
 prepare.onclick=()=>void finish(false);
 form.onsubmit=event=>{event.preventDefault();void finish(true);};
}
function restoreVersion(id){
 const original=canvasVersion(project,id);
 if(!original)return;
 const branch={...clone(original),...adjacentPosition(),id:uid('img'),parent:undefined,
  restoredFrom:id,title:(original.title||'图像')+' · 分支'};
 if(commit(candidate=>{candidate.objects.push(branch);},{after:()=>selectCreated(branch,true)})){
  closeModal();focusObject(branch);save();
 }
}
function correctionFor(image){
 if(!image)return;
 let record=findEdit(project,image);
 if(record?.request.operation==='image.position'){
  const original=record.request.outpaintPlacement?.sourceRequestId;
  record=project.jobs.find(job=>job.status==='success'&&job.request.id===original);
 }
 const request=record?.request,source=canvasVersion(project,request?.sourceId);
 const guide=correctionGuide(source,request);
 if(guide&&source.pixelWidth===image.pixelWidth&&source.pixelHeight===image.pixelHeight)return {source,request,...guide};
}
function correctionButton(image){
 return correctionFor(image)?`<button class="secondary-btn compact" data-correct-position="${attr(image.id)}">校正主体位置</button>`:'';
}
function correctPosition(id){
 if(documentState.recovery||revisionDraft||busy){toast('请先结束当前操作或另存可编辑副本');return;}
 const result=canvasVersion(project,id),setup=correctionFor(result);
 if(!setup){toast('此结果缺少单个矩形或椭圆扩画草图');return;}
 const state=documentState;
 if(!openModal('校正主体位置',correctionForm,true))return;
 void mountCorrection($('#placement-form'),{...setup,result,onSave:(output,crop)=>{
  if(documentState!==state||canvasVersion(project,id)?.src!==result.src)throw Error('当前版本已改变，请重新打开');
  const record={id:uid('job'),createdAt:Date.now(),request:{
   version:1,id:uid('req'),operation:'image.position',model:'本地校正',sourceId:id,referenceIds:[],
   annotations:clone(setup.request.annotations),prompt:'将手动框选的主体放回扩画草图位置',
   outpaintPlacement:{sourceRequestId:setup.request.id,crop:{...crop},target:{...setup.target}}
  }};
  closeModal();
  acceptResult(record,{type:'image',...output,sourceId:id,note:'已保存主体位置校正版本'},[result,setup.source],true);
 }});
}
async function compareVersion(id){
 const result=canvasVersion(project,id);
 const record=findEdit(project,result);
 const source=canvasVersion(project,result?.outpaintInputId||result?.sourceId);
 if(!source||!result){toast('该版本缺少源图');return;}
 const annotations=record?.request.annotations||[];
 const image=(src,label)=>`<img src="${attr(src)}" alt="${label}"/>`;
 openModal('编辑对照',`<div id="compare-view"><div class="compare-controls" aria-label="对照工具">
 <button class="secondary-btn compact" data-compare-view="fit">适应</button>
 <button class="secondary-btn compact" data-compare-view="actual">1:1</button>
 <button class="secondary-btn compact" data-compare-view="region">定位编辑区</button>
 <button class="secondary-btn compact" data-compare-view="overlay" aria-pressed="true">差异叠加</button>
 ${record&&record.request.operation!=='image.position'?`<button class="secondary-btn compact" data-compare-view="revise">修订选区</button>`:''}
 ${correctionButton(result)}
 <output aria-label="对照缩放"></output></div><div class="compare-grid">
 <figure><figcaption>${result.outpaintInputId?'扩画底图':'源图'}</figcaption><div class="compare-viewport" tabindex="0"><div class="compare-stage">${image(source.src,'编辑前')}</div></div></figure>
 <figure><figcaption>${result.mock?'Mock 结果':'当前版本'}</figcaption><div class="compare-viewport" tabindex="0"><div class="compare-stage">${image(result.src,'编辑后')}</div></div></figure>
 <figure><figcaption>差异 <span class="compare-legend">橙色变化 · 蓝紫色保护</span></figcaption><div class="compare-viewport" tabindex="0">
 <div id="diff-preview" class="compare-stage">${image(result.src,'编辑后')}</div></div></figure>
 </div><div class="compare-stats" id="compare-stats" role="status">计算像素差异…</div></div>`,true);
 const preview=$('#diff-preview');
 wireCompareView($('#compare-view'),{width:result.pixelWidth,height:result.pixelHeight,annotations,onRevise:()=>{
  closeModal();
  restoreIntent(record);
 }});
 try{
  const metrics=await inspectImages(source,result.src,annotations);
  if(!preview.isConnected)return;
  preview.insertAdjacentHTML('beforeend',`<img class="diff-overlay" src="${metrics.diffSrc}" alt="橙色为变化像素，蓝紫色为保护区域"/>`);
  $('#compare-stats').textContent=`${metrics.changed.toLocaleString()} 个变化像素${metrics.protectedPixels?` · ${metrics.protectedPixels.toLocaleString()} 个保护像素 · ${metrics.protectedChanges} 个保护像素变化`:''}`;
 }catch(error){if(preview.isConnected)$('#compare-stats').textContent=error.message;}
}
function mergeDialog(){
 const base=getSelected().find(o=>o.kind==='image');
 if(!base||!editableAreas(base.annotations||[]).length)return;
 const donors=mergeOptions(project,base);
 const labels=new Map(orderedVersions(project).map(({object,number})=>[object.id,number?`V${number} · ${object.title}`:object.title]));
 if(!donors.length){toast('当前选区没有同尺寸的关联版本可合并');return;}
 openModal('合并版本选区',`<form id="merge-form" data-id="${attr(base.id)}"><label for="merge-donor">选区内采用的版本</label>
 <select id="merge-donor">${donors.map(donor=>`<option value="${attr(donor.id)}">${esc(labels.get(donor.id))}</option>`).join('')}</select>
 <p class="muted">选区内覆盖为所选版本的像素，选区之外及保护区保留当前版本。</p>
 <div class="modal-actions"><button type="submit" class="primary-btn">创建合并版本</button></div></form>`);
}
async function mergeVersion(baseId,donorId){
 if(documentState.recovery||revisionDraft){toast('请先应用草稿或另存可编辑副本');return;}
 if(busy){toast('请等待当前任务结束');return;}
 const base=getObject(baseId);
 const donor=base&&mergeOptions(project,base).find(object=>object.id===donorId);
 if(!donor){toast('源版本已不可用');return;}
 const controller=new AbortController();
 const record={id:uid('job'),createdAt:Date.now(),request:{
  version:1,id:uid('req'),operation:'image.merge',model:'local-merge',sourceId:base.id,
  referenceIds:[donor.id],annotations:clone(base.annotations),prompt:'从 '+donor.title+' 合并所选区域'
 }};
 const startSelection=[...selection].join(',');
 busy={controller,id:record.id,event:'正在合并选区'};
 closeModal();renderComposer();
 try{
  const output=await composeSelection(base,donor.src,record.request.annotations,undefined,{assetOutput:true});
  controller.signal.throwIfAborted();
  acceptResult(record,{type:'image',...output,sourceId:base.id,note:'已创建合并版本'},
   [base,donor],startSelection===[...selection].join(','));
 }catch(error){toast(error.name==='AbortError'?'已停止合并':error.message);}
 finally{busy=null;renderComposer();renderInspector();}
}

function centerZoom(f){zoomAt(f,vp.clientWidth/2,vp.clientHeight/2);save();}
app.addEventListener('click',e=>{
 const correction=e.target.closest('[data-correct-position]');if(correction){correctPosition(correction.dataset.correctPosition);return;}
 const t=e.target.closest('button[data-tool]');if(t){if(t.dataset.tool==='image')$('#image-input').click();else if(t.dataset.tool==='annotate'&&tool==='annotate'){showAnnotMenu=!showAnnotMenu;renderTools();}else if(t.dataset.tool==='annotate')beginAnnotation('edit');else setTool(t.dataset.tool);return;}
 const an=e.target.closest('[data-anno]');if(an){annoTool=an.dataset.anno;tool='annotate';showAnnotMenu=false;renderTools();renderHint();vp.dataset.tool=tool;return;}
 const ref=e.target.closest('[data-remove-ref]');if(ref){selection.delete(ref.dataset.removeRef);explicitRefs.delete(ref.dataset.removeRef);if(activeSource===ref.dataset.removeRef)setActiveSource(null);render();save();return;}
 const focus=e.target.closest('[data-focus]');if(focus){selectObject(focus.dataset.focus);focusObject(getObject(focus.dataset.focus));return;}
 const tb=e.target.closest('[data-tab]');if(tb){tab=tb.dataset.tab;renderInspector();return;}
 const batch=e.target.closest('[data-batch-view]');if(batch){compareCandidates(batch.dataset.batchView);return;}
 const j=e.target.closest('[data-job]');if(j){const job=project.jobs.find(x=>x.id===j.dataset.job);if(job)requestPreview(job.request,job.billing);return;}
 const draftButton=e.target.closest('[data-recovery-draft]');
 if(draftButton){void recoverDraft(draftButton.dataset.recoveryDraft).then(entry=>entry&&newProject(entry.project)).catch(e=>toast(e.message));return;}
 const sc=e.target.closest('[data-project]');if(sc){void newProject(sc.dataset.project,true);return;}
 const region=e.target.closest('[data-region]');if(region){editRegion(getSelected().find(o=>o.kind==='image'),Number(region.dataset.region));return;}
 const removed=e.target.closest('[data-remove-region]');if(removed){
  const image=getSelected().find(o=>o.kind==='image');
  const area=currentAreas(image)[Number(removed.dataset.removeRegion)];
  if(area)changeAreas(image.id,{operation:'remove',id:area.id});
  return;
 }
 const restore=e.target.closest('[data-restore-version]');
 if(restore){restoreVersion(restore.dataset.restoreVersion);return;}
 const place=e.target.closest('[data-place]');
 if(place){placeReady(project.jobs.find(job=>job.id===place.dataset.place));return;}
 const copy=e.target.closest('[data-copy-output]');
 if(copy){void copyReady(project.jobs.find(job=>job.id===copy.dataset.copyOutput));return;}
 const version=e.target.closest('[data-version]');if(version){pickVersion(version.dataset.version);return;}
 const compare=e.target.closest('[data-compare]');if(compare){void compareVersion(compare.dataset.compare);return;}
 const boundary=e.target.closest('[data-boundary-original]');
 if(boundary){
  const job=project.jobs.find(item=>item.id===boundary.dataset.boundaryOriginal&&item.boundaryConflict);
  if(job)void showBoundaryOriginal(job);
  return;
 }
 const recover=e.target.closest('[data-recover]');
 if(recover){const job=project.jobs.find(item=>item.id===recover.dataset.recover);if(job&&!busy)void performJob(job,clone(taskAssets(job.request)),true);return;}
 const retry=e.target.closest('[data-retry]');if(retry){retryJob(project.jobs.find(job=>job.id===retry.dataset.retry));return;}
 const a=e.target.closest('[data-act]');if(!a||a.matches(':disabled'))return;if(a.classList.contains('modal-backdrop')&&e.target!==a)return;switch(a.dataset.act){
  case 'examples':case 'empty-examples':showScenes({openModal,newProject,toast});break;
  case 'case-study':caseStudyMenu();break;
  case 'dismiss-example-guide':commit(p=>{delete p.settings.exampleGuide;},{undoable:false});$('#prompt').focus();break;
  case 'example-compare':void compareVersion(activeSource);break;
  case 'retry-save':void persist().catch(()=>{});break;
  case 'gallery':libraryMenu();break;
  case 'media':void mediaMenu().catch(error=>toast(error.message));break;
  case 'animate':videoMenu();break;
  case 'open-local-media':closeModal();void mediaMenu().catch(error=>toast(error.message));break;
  case 'use-video':{
   const target=getObject(a.dataset.image);
   if(!target||target.kind!=='image'||revisionDraft){toast('请先选中首帧图片并退出修订');break;}
   closeModal();selection=new Set([target.id]);explicitRefs=new Set([target.id]);
   setActiveSource(null,true);mode='video.generate';setModel(a.dataset.model);
   showComposer();$('#prompt').select();save();break;
  }
  case 'storage':void storagePanel({openModal,esc}).catch(e=>toast(e.message));break;case 'project-menu':projectMenu();break;case 'settings':settingsMenu();break;case 'help':helpMenu();break;case 'panel':panel=panel?'':'open';renderInspector();if(panel)focusObject(getSelected()[0]);break;case 'export':exportProject();break;case 'empty-import':$('#image-input').click();break;case 'dismiss-empty':dismissedEmpty=true;$('#empty-canvas').hidden=true;break;case 'model-setup':modelSetup();break;case 'close-modal':closeModal();break;case 'new-project':newProject(emptyProject(),false,{useDefault:true});break;case 'restore-demo':newProject(demoProject(),false,{useDefault:true});break;case 'import-project':if(busy){toast('请先停止运行中的任务');break;}$('#project-input').click();break;case 'composer':showComposer(!expanded);save();break;
  case 'rescue-copy':{
   const snapshot=documentSnapshot();
   if(exceedsProjectLimits(snapshot)){
    const objects=getSelected();
    if(!objects.length||objects.length>MAX_OBJECTS){toast('请选择至多 2,000 个要救援的对象');break;}
    const ids=new Set(objects.map(object=>object.id));
    const copy={...snapshot,objects:objects.map(object=>({...object,parent:ids.has(object.parent)?object.parent:undefined})),jobs:[],versions:{},relations:[]};
    if(exceedsProjectLimits(copy)){toast('所选对象仍超出可编辑上限，完整档案可从原项目导出。');break;}
    void newProject({...copy,name:project.name+' · 救援对象'});
   }else void newProject({...snapshot,name:project.name+' · 恢复副本'});
   break;
  }
  case 'image-inspector':panel='open';tab='image';renderInspector();focusObject(getSelected()[0]);break;
  case 'expand-image':expandImage(getSelected()[0]);break;
  case 'rename-image':{const image=getSelected().find(o=>o.kind==='image');if(image)editObject(image);break;}
  case 'creative-context':contextDialog();break;
  case 'target-image':{const image=getSelected().find(o=>o.kind==='image');if(image){setActiveSource(image.id,true);render();save();}break;}
  case 'choose-tool':showAnnotMenu=!showAnnotMenu;renderTools();break;
  case 'choose-edit':beginAnnotation('edit',annotationOperation);break;
  case 'choose-protect':case 'protect-region':beginAnnotation('protect');break;
  case 'empty-prompt':{
   if(!MODELS.find(m=>m.id===model)?.operations.includes('image.generate')){
    showComposer();toast('请先选择支持整图生成的模型');break;
   }
   mode='image.generate';dismissedEmpty=true;render();showComposer();save();break;
  }
  case 'selection-coverage':void toggleCoverage();break;
  case 'redraw-region':redrawRegion();break;
  case 'merge':mergeDialog();break;
  case 'undo':undoRedo('undo');break;case 'redo':undoRedo('redo');break;
  case 'zoom-in':centerZoom(1.2);break;
  case 'zoom-out':centerZoom(1/1.2);break;
  case 'zoom-reset':centerZoom(1/view.z);break;
  case 'fit':fitAll();save();break;
  case 'reference-menu':referenceMenu();break;case 'add-reference':for(const id of selection)explicitRefs.add(id);renderChips();save();toast('已固定引用');break;case 'edit-image':beginAnnotation('edit',a.dataset.regionAction);break;
  case 'replace-inherited':beginAnnotation('edit','replace-inherited');break;
  case 'exit-annot':if(revisionDraft)cancelRevision();else{cancelPointer();setTool('select');}break;
  case 'cancel-revision':cancelRevision();break;
  case 'apply-revision':applyRevision();break;
  case 'checkpoint':void newProject(project.id,true,{previous:true});break;
  case 'current-project':void newProject(documentState.failedId||project.id,true);break;
  case 'import-readable':{
   const copy=importRescue;closeModal();
   if(copy)void newProject(copy,false,{restoreAssets:true});
   break;
  }
  case 'clear-annotations':{
   const ids=getSelected().filter(o=>o.kind==='image'&&o.annotations?.length).map(o=>o.id);
   if(!ids.length){toast('当前图片没有标注');break;}
   if(revisionDraft)changeAreas(ids[0],{operation:'clear'});
   else commit(candidate=>{for(const image of candidate.objects.filter(o=>ids.includes(o.id)))applyAreas(image,{operation:'clear'});});
   setTool('select');break;
  }
  case 'go-source':{const id=getSelected()[0]?.sourceId;if(id){setActiveSource(null);pickVersion(id);}break;}case 'edit-object':if(getSelected()[0])editObject(getSelected()[0]);break;case 'preview-image':previewImage(getSelected()[0]);break;
  case 'download-image':saveImage(getSelected()[0]);break;
  case 'duplicate':duplicateObjects();break;case 'delete':deleteSelected();break;case 'group':commit(candidate=>groupObjects(candidate,[...selection])||false,{after:id=>{selection=new Set([id]);}});break;
  case 'ungroup':commit(candidate=>deleteObjects(candidate,[[...selection][0]]),{after:()=>selection.clear()});break;
  case 'layout':commit(candidate=>arrangeObjects(candidate,[...selection]));break;
  case 'request-preview':requestPreview();break;case 'copy-request':navigator.clipboard?.writeText(JSON.stringify(previewReq,null,2)).then(()=>toast('已复制请求')).catch(()=>toast('无法复制，请下载 JSON'));break;case 'download-request':download(JSON.stringify(previewReq,null,2),'canvas-request.json','application/json');break;case 'download-mask':exportAnnotation('mask');break;case 'download-markup':exportAnnotation('markup');break;case 'run':run();break;
 }
});
function libraryMenu(){
 const marks=sketchShapes(getSelected());
 showLibrary({project,openModal,esc,closeModal,pick:pickVersion,
  toggle:ids=>commit(candidate=>{candidate.settings.favorites=ids;}),
  refer:id=>{explicitRefs.add(id);showComposer();save();},
  applyPrompt:value=>{prompt=value;$('#prompt').value=value;showComposer();save();},
  sketch:marks.length?async()=>{
   const state=documentState;
   try{
    const file=await renderSketch(marks);
    if(state!==documentState)return;
    const ids=await importImages([file]);
    const image=ids&&getObject(ids[0]);
    if(!image||state!==documentState)return;
    explicitRefs.add(image.id);setActiveSource(null,true);mode='image.generate';
    showComposer();save();toast('已引用草图，原始笔画保留在画布上');
   }catch(error){toast(error.message);}
  }:null});
}
async function mediaMenu(){
 if(documentState.recovery||revisionDraft){toast('请先另存可编辑副本或退出修订');return;}
 if(busy?.video){toast('请等待视频保存或先停止任务');return;}
 const motionId=project.settings.caseStudy===1&&project.settings.scene==='market'?'display':project.settings.scene;
 const scene=motionScenes.find(item=>item.id===motionId);
 const state=documentState;
 await openMedia({projectId:project.id,images:project.objects.filter(o=>o.kind==='image'),
  seedFrames:scene?()=>sceneFrames(scene):undefined,
  onImport:async files=>{
   if(state!==documentState||!(await importImages(files)))throw Error('无法放回画布，请检查项目容量与素材大小');
  }});
}
function videoMenu(){
 const image=getSelected().find(o=>o.kind==='image');
 if(!image)return;
 const targets=MODELS.filter(m=>m.managed&&m.enabled&&m.operations.includes('video.generate'));
 openModal('图生视频',`<p>以「${esc(image.title)}」为首帧，使用当前指令与项目约束。只发送这一张图，选区和像素保护不适用于视频。</p>
 <p class="muted">Seedance · 5 秒 · 720p · 无声 · 自动比例 · 真实服务未验证</p>
 ${targets.map(m=>`<button class="menu-row video-choice" data-act="use-video" data-image="${attr(image.id)}" data-model="${attr(m.id)}">${icon('video',18)}<span>${esc(m.channelLabel)}<small>${esc(m.upstreamModel)}</small></span><small>${esc(modelAvailability(m))}</small></button>`).join('')}
 ${targets.length?'':'<p>请在模型管理中解锁并启用方舟视频模型，或用本地序列制作动画。</p>'}
 <div class="modal-actions"><button class="secondary-btn" data-act="open-local-media">本地动画</button>
 <button class="primary-btn" data-act="settings">管理模型</button></div>`);
}
function contextDialog(){
 openModal('项目风格与约束',`<form id="context-form"><label for="creative-context">用于后续指令的项目约束</label>
 <textarea id="creative-context" maxlength="1000" rows="5">${esc(project.settings.creativeContext||'')}</textarea>
 <div class="modal-actions"><button class="primary-btn" type="submit">保存</button></div></form>`);
}
function setModel(id){
 const selected=MODELS.find(item=>item.id===id);
 if(!selected)return;
 model=id;
 ratio=selected.defaultRatio||'auto';
 if(mode==='video.generate'&&!selected.operations.includes(mode)&&!revisionDraft)mode='auto';
 renderComposer();save();
}
function activateWorkspace(settings){
 ({prompt,mode,model,ratio,activeSource,targetPinned,expanded}=settings);
 explicitRefs=new Set(settings.explicitRefs);
 $('#prompt').value=prompt;
}
function restoreIntent(job){
 if(!job)return;
 if(documentState.recovery){toast('请先另存可编辑副本');return;}
 if(revisionDraft)cancelRevision();
 try{
  revisionDraft=beginRevision(project,job.request,{
   workspace:{...workspace(),view:{...view}},selection:[...selection],panel,tab
  });
 }catch(error){toast(error.message);return;}
 const request=revisionDraft.request,source=revisionDraft.source;
 revisionDraft.history=makeHistory(source?.annotations||[],30);
 activateWorkspace({prompt:request.prompt,mode:modes.some(([item])=>item===request.operation)
  ?request.operation:source?'image.edit':'auto',
  model:typeof request.model==='string'?request.model:'mock',ratio:request.output?.ratio||'auto',
  activeSource:source?.id||null,targetPinned:!!source,expanded:true,
  explicitRefs:(request.context||[]).map(object=>object.id).filter(id=>id!==request.sourceId&&
   (getObject(id)||canvasVersion(project,id)))});
 selection=new Set(source?[source.id]:[]);
 if(source){
  panel='open';tab='image';
  beginAnnotation('edit');
  focusObject(source);
 }else setTool('select');
 render();
}
function retryJob(job){
 const req=job?.request;
 if(!req?.outpaintSettings){restoreIntent(job);return;}
 const source=canvasVersion(project,req.outpaintSourceId);
 if(!source){toast('原扩画源图已不可用');return;}
 const input=canvasVersion(project,req.sourceId);
 expandImage(source,{...req.outpaintSettings,model:req.model,paths:input?.outpaintSketchPaths});
}
async function showBoundaryOriginal(job){
 const current=documentState;
 try{
  const {src}=await addAsset(await savedModelImage(job.request.id));
  const image=await loadImage(src);
  if(current!==documentState)return;
  previewImage({src,title:'模型原图 · 未合成',pixelWidth:image.naturalWidth,pixelHeight:image.naturalHeight});
 }catch(error){toast(error.message);}
}
function cancelRevision(){
 if(!revisionDraft)return;
 cancelPointer(false);
 const {session}=revisionDraft;
 revisionDraft=null;
 activateWorkspace(session.workspace);
 selection=new Set(session.selection.filter(id=>getObject(id)));
 if(activeSource&&!getObject(activeSource))setActiveSource(null);
 view={...session.workspace.view};panel=session.panel;tab=session.tab;
 setTool('select');
 render();save();
}
function applyRevision(){
 const staged=revisionDraft;
 if(!staged)return;
 if(staged.projectId!==project.id){toast('项目已切换，请重新打开修订草稿');return;}
 cancelPointer(false);
 const branch=branchFromRevision(staged,adjacentPosition());
 if(!branch){
  revisionDraft=null;setTool('select');render();save();return;
 }
 if(commit(candidate=>{candidate.objects.push(branch);},{background:true,after:()=>{
  revisionDraft=null;
  selectCreated(branch,true);
  setTool('select');
 }})){
  focusObject(branch);save();
  toast('已创建修订分支');
 }
}
function readRegionDraft(form,image){
 const area=currentAreas(image).find(region=>region.id===form.dataset.regionId);
 if(!area)return null;
 const referenceIds=[...form.querySelectorAll('input[name=region-ref]:checked')].map(input=>input.value);
 if(referenceIds.length>20){toast('每个区域最多关联 20 张参考图');return null;}
 return {...area,referenceIds,role:$('#region-role')?.value||'edit',intent:$('#region-intent').value.trim()};
}
app.addEventListener('submit',e=>{
 e.preventDefault();
 const form=e.target;
 if(form.id==='merge-form'){void mergeVersion(form.dataset.id,$('#merge-donor').value);return;}
 if(form.id==='context-form'){
  const context=$('#creative-context').value.trim();
  if(commit(candidate=>{
   if((candidate.settings.creativeContext||'')===context)return false;
   candidate.settings.creativeContext=context;
  })||!revisionDraft)closeModal();
  return;
 }
 if(form.id==='region-form'){
  const image=getDisplayObject(form.dataset.id);
  const area=readRegionDraft(form,image);
  if(area&&changeAreas(image.id,{operation:'update',id:area.id,area}))closeModal();
  return;
 }
 if(form.id==='edit-form'){
  const original=pendingText;
  const title=$('#edit-title').value.trim();
  const text=$('#edit-text')?.value;
  if(commit(candidate=>{
   const object=original?{...original}:candidate.objects.find(item=>item.id===form.dataset.id);
   if(!object)return false;
   if(!original&&(!title||title===object.title)&&(text===undefined||text===object.text))return false;
   object.title=title||object.title;
   if(text!==undefined)object.text=text;
   if(original)candidate.objects.push(object);
   return object;
  },{after:object=>{if(original){selectCreated(object);setTool('select');}}})||!original)closeModal();
  return;
 }
 if(form.id==='rename-form'){
  const name=$('#rename').value.trim();
  commit(candidate=>{if(!name||name===candidate.name)return false;candidate.name=name;});
  closeModal();
 }
});
app.addEventListener('change',e=>{
 const el=e.target;
 if(el.id==='draft-context'&&revisionDraft){revisionDraft.useHistoricalContext=el.checked;return;}
 if(el.dataset.refCheck){
  if(el.checked)explicitRefs.add(el.dataset.refCheck);
  else{explicitRefs.delete(el.dataset.refCheck);selection.delete(el.dataset.refCheck);}
  renderWorld();renderChips();renderFloating();save();return;
 }
 if(el.id==='mode'){mode=el.value;renderComposer();save();}
 if(el.id==='model')setModel(el.value);
 if(el.id==='ratio'){ratio=el.value;save();}
 if(el.id==='image-input'){void importImages(el.files);el.value='';}
 if(el.id==='project-input'){
  const file=el.files[0],state=documentState;
  if(file)void importBundle(file).then(({document:p,media})=>{
   if(documentState!==state){toast('当前项目已切换，请重新选择备份');return;}
   return newProject(p,false,{restoreAssets:true,media});
  }).catch(error=>{
   toast(error.message||'导入失败');
   if(documentState===state&&error.rescue){
    importRescue=error.rescue;
    openModal('备份包含损坏的素材',`<p>当前项目已保留。可将可读取的素材和记录另存为副本。</p>
    <ul>${[...new Set(error.failures)].map(message=>`<li>${esc(message)}</li>`).join('')}</ul>
    <div class="modal-actions"><button class="secondary-btn" data-act="close-modal">关闭</button>
    <button class="primary-btn" data-act="import-readable">另存可读副本</button></div>`);
   }
  });
  el.value='';
 }
});
$('#prompt').addEventListener('input',e=>{prompt=e.target.value;save();});
vp.addEventListener('dragover',e=>{e.preventDefault();vp.classList.add('drop-hover');});vp.addEventListener('dragleave',()=>vp.classList.remove('drop-hover'));vp.addEventListener('drop',e=>{e.preventDefault();vp.classList.remove('drop-hover');importImages(e.dataTransfer.files,worldPoint(e));});
function isTyping(e){return ['INPUT','TEXTAREA','SELECT'].includes(e.target?.tagName)||e.target?.isContentEditable;}
window.addEventListener('keydown',e=>{
 if(!project||app.inert||e.defaultPrevented||e.isComposing||document.querySelector('dialog[open]'))return;
 // Escape belongs to the topmost picker, before the modal or the canvas.
 if(e.key==='Escape'&&extraTools.matches(':popover-open'))return;
 if(e.key==='Escape'&&CSS.supports('selector(select:open)')&&document.querySelector('select:open'))return;
 const dialog=$('.modal');
 if(dialog&&e.key==='Tab'){
  const elements=[...dialog.querySelectorAll('button:not(:disabled),input:not(:disabled),textarea,select,summary,a[href]')].filter(item=>item.getClientRects().length);
  const edge=e.shiftKey?elements[0]:elements.at(-1);
  if(document.activeElement===edge){e.preventDefault();(e.shiftKey?elements.at(-1):elements[0])?.focus();}
 }
 if(e.key==='Escape'){
  if($('#modal-root').children.length)closeModal();
  else if(pointer)cancelPointer();
  else if(revisionDraft)cancelRevision();
  else if(tool==='annotate'||tool==='stroke'){setTool('select');render();}
  else{selection.clear();if(!targetPinned)setActiveSource(null);render();save();}
  return;
 }
 if((e.ctrlKey||e.metaKey)&&e.key==='Enter'&&!dialog){e.preventDefault();run();return;}
 if(isTyping(e)||$('#modal-root').children.length)return;
 if(e.code==='Space'&&e.target.closest?.('button,summary,a[href]')&&e.target.matches(':focus-visible'))return;
 if(e.code==='Space'){e.preventDefault();space=true;vp.classList.add('space');return;}
 if(e.ctrlKey||e.metaKey){const k=e.key.toLowerCase();if(k==='z'){e.preventDefault();undoRedo(e.shiftKey?'redo':'undo');}else if(k==='y'){e.preventDefault();undoRedo('redo');}else if(k==='a'){e.preventDefault();selection=new Set(project.objects.filter(o=>o.kind!=='frame').map(o=>o.id));render();}else if(k==='d'){e.preventDefault();duplicateObjects();}return;}
 if(e.key==='Delete'||e.key==='Backspace'){e.preventDefault();deleteSelected();return;}const found=toolbar.find(x=>x[3].toLowerCase()===e.key.toLowerCase());if(found){if(found[0]==='image')$('#image-input').click();else if(found[0]==='annotate')beginAnnotation('edit');else setTool(found[0]);}
});window.addEventListener('keyup',e=>{if(e.code==='Space'){space=false;vp.classList.remove('space');}});window.addEventListener('blur',()=>{hideContextMenu();space=false;vp.classList.remove('space');if(pointer)cancelPointer();});
const canvasClipboardType='application/x-zeno-selection';
window.addEventListener('copy',e=>{
 if(!project||app.inert||!e.clipboardData||isTyping(e)||$('.modal,dialog[open]')||!selection.size||!window.getSelection()?.isCollapsed)return;
 const tree=selectedTree();
 if(!tree.objects.length)return;
 copyBuffer={...clone(tree),token:uid('copy')};
 e.clipboardData.setData(canvasClipboardType,copyBuffer.token);
 e.clipboardData.setData('text/plain',getSelected().map(o=>o.title||o.kind).join('\n'));
 e.preventDefault();
});
window.addEventListener('paste',e=>{
 if(!project||app.inert||!e.clipboardData||isTyping(e)||$('.modal,dialog[open]'))return;
 const files=[...e.clipboardData.files].filter(file=>file.type.startsWith('image/'));
 if(files.length){e.preventDefault();void importImages(files);return;}
 if(copyBuffer?.token&&e.clipboardData.getData(canvasClipboardType)===copyBuffer.token){
  e.preventDefault();placeCopies(copyBuffer,32);
 }
});
window.addEventListener('resize',()=>{hideContextMenu();placeAnnotationMenu();if(project)updateView();});
async function resumePending(){
 if(documentState.recovery)return;
 const state=documentState;
 for(const job of project.jobs.filter(item=>item.status==='running'&&item.request.model!=='mock')){
  if(state!==documentState||busy)return;
  await performJob(job,clone(taskAssets(job.request)),true);
 }
}
(async()=>{
 let entry;
 try{entry=await recoverDraft().catch(()=>null)||await loadProjectEntry();}catch(error){
  entry={project:{...emptyProject(),name:error.projectName||'项目恢复'},failedId:error.projectId,
   recovery:'项目无法打开：'+(error.message||'请检查数据目录或导入备份。')};
 }
 const initial=!entry;
 if(initial)entry={project:demoProject(),activate:true};
 openProject(entry.project,entry);
 app.inert=false;
 if(initial||entry.legacy){documentState.activate=true;queueDocument();}
 void updateModels().catch(()=>{});
 void resumePending();
})();
window.addEventListener('beforeunload',event=>{
 if(!documentState?.recovery&&documentState?.saved!==documentState?.changed){
  event.preventDefault();
  event.returnValue='';
 }
});
if($('#zeno-dev-reload'))window.addEventListener('zeno:dev-reload',event=>{
 if(!project||app.inert||switching||pointer||revisionDraft||busy||
    documentState.saved!==documentState.changed||$('.modal,dialog[open]'))event.preventDefault();
});
