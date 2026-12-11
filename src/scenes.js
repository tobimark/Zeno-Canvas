import {emptyProject} from './model.js';
import {addAsset} from './assets.js';
import {pngBlob} from './precision.js';
import {loadImage} from './visual.js';
import {caseProof,studySheet} from './case-art.js';

const tau=Math.PI*2;
const ink='#111516', paper='#f4f2e7';
function lettering(c,value,x,y,size,color,weight=700,align='left'){
  c.fillStyle=color;
  c.textAlign=align;
  c.font=weight+' '+size+'px Arial, "Microsoft YaHei", sans-serif';
  c.fillText(value,x,y);
}
function box(c,x,y,w,h,color){c.fillStyle=color;c.fillRect(x,y,w,h);}
function line(c,points,width,color){
  c.strokeStyle=color;c.lineWidth=width;c.beginPath();
  for(const [x,y] of points)c.lineTo(x,y);
  c.stroke();
}
function poster(c,t){
  box(c,0,0,960,1280,paper);
  lettering(c,'FORM',42,210,220,ink,900);
  lettering(c,'✳',908,196,160,ink,400,'right');
  box(c,54,252,852,4,ink);
  lettering(c,'形态之间    /    设计展',54,309,35,ink);
  lettering(c,'EXHIBITION   01—03',906,307,28,ink,700,'right');
  c.save();
  c.translate(480,710);
  c.scale(.93,.88);
  c.rotate(-.43);
  for(let i=0;i<78;i++){
    const a=i/77;
    c.beginPath();
    c.ellipse(145*Math.cos(a*Math.PI),-210+a*420,313-107*Math.sin(a*Math.PI),111,
      .2*Math.sin(tau*a+t),0,tau);
    c.fillStyle=i<38?'#ff542b':'#2424c7';
    c.fill();c.strokeStyle=paper;c.lineWidth=3.1;c.stroke();
  }
  c.restore();
  box(c,54,1110,852,4,ink);
  lettering(c,'04.12 — 06.08',50,1215,78,ink,800);
  lettering(c,'港口美术馆',906,1170,34,ink,700,'right');
  lettering(c,'HARBOR GALLERY',906,1212,22,ink,700,'right');
}
function exit(c,t){
  t+=Math.PI/2;
  const white='#fbfff5',green='#006d4f';
  box(c,0,0,960,540,green);
  c.lineCap='round';c.lineJoin='round';
  line(c,[[95,390],[95,76],[259,76],[259,150]],18,white);
  box(c,67,390,174,18,white);
  box(c,185,158,192,209,green);
  c.save();c.translate(297,254-8*Math.cos(2*t));
  // Offset upper and lower joints produce a continuous alternating gait.
  for(const phase of [t,t+Math.PI]){
    const a=.33+.83*Math.sin(phase), b=a-.91-.51*Math.cos(phase);
    const knee=[66*Math.sin(a),66*Math.cos(a)];
    line(c,[[0,0],knee,[knee[0]+74*Math.sin(b),knee[1]+74*Math.cos(b)]],31,white);
    const arm=-.42-.99*Math.sin(phase);
    const elbow=[34+56*Math.sin(arm),-88+56*Math.cos(arm)];
    line(c,[[34,-88],elbow,[elbow[0]+57*Math.sin(arm+1.6),elbow[1]+57*Math.cos(arm+1.6)]],23,white);
  }
  line(c,[[0,0],[34,-88]],47,white);
  c.fillStyle=white;c.beginPath();c.arc(55,-145,33,0,tau);c.fill();
  c.restore();
  const x=17*Math.sin(t);
  c.lineCap='square';c.lineJoin='miter';
  line(c,[[525+x,243],[845+x,243]],51,white);
  line(c,[[741+x,127],[857+x,243],[741+x,359]],51,white);
  lettering(c,'安 全 出 口      /      E X I T',480,480,45,white,700,'center');
}
function display(c,t){
  const blue='#102ed2',sun='#ff6433';
  box(c,0,0,1280,720,blue);
  lettering(c,'NIGHT SHIFT',58,83,36,paper);
  lettering(c,'晚 间 场    /    18:00 — 23:00',1215,83,26,paper,600,'right');
  box(c,60,117,1158,2,paper);
  c.fillStyle=sun;c.beginPath();c.arc(928,399+16*Math.sin(t),234,0,tau);c.fill();
  c.save();
  c.beginPath();c.rect(560,130,720,590);c.clip();
  for(let j=0;j<52;j++){
    const pts=[];
    for(let i=0;i<=150;i++){
      const x=545+i*5;
      pts.push([x,464+j*7+Math.sin(x*.012+t+j*.034)*36+Math.sin(x*.021-1.6)*11]);
    }
    line(c,pts,4,j%3===0?blue:paper);
  }
  c.restore();
  lettering(c,'晚风',48,364,197,paper,800);
  lettering(c,'市集',48,565,197,paper,800);
  lettering(c,'RIVERSIDE     /     滨江公园  2 号草坪',62,659,28,paper,600);
}

export const examples=[
  {id:'room',name:'午后居所',format:'空间提案',deliverable:'材质提案封面',lesson:'沙发布料校样',hint:'从松枝、陶器里取色，为一间午后的客厅做面料提案。',size:[960,660],image:'assets/sunlit-room.jpg',
    steps:[
      ['取材','从一张静物照定色','松枝定下暗部，陶器定下米白。把这张照片放进显式引用，让后面的布料选择有据可依。'],
      ['构图','先给照片留位置','封面只留一个大图位。刊名在上，面料色样在下，读者的目光先落到沙发上。'],
      ['校样','只动沙发布面','在沙发上叠一层暖色，观察扶手边缘的过渡。运行后打开对照，检查窗外光线有没有变化。'],
      ['交付','编成材质提案封面','样张使用预置的象牙白方案。完成校样后，可用自己的版本重新排版，导出带刊名与色样的 PNG。']],
    prompt:'把圈选的沙发布料调成暖色，保留木墙和窗外光线。',context:'留意沙发选区的边缘，以及窗外未选中的背景。',area:[.19,.54,.74,.30],areaType:'ellipse',lock:[.01,.04,.16,.68]},
  {id:'poster',name:'形态之间',format:'展览视觉',deliverable:'展览入场券',lesson:'主视觉色彩校样',hint:'让同一个雕塑图形在竖版海报和横向入场券上都能被认出来。',size:[960,1280],paint:poster,
    steps:[
      ['取色','确定展览识别色','朱橙和钴蓝区分雕塑的两个面，炭黑留给展讯。把色板作为参考图。'],
      ['构图','用椭圆叠出体积','线稿先确定雕塑的弧度。上下留给展名和日期，中段可以独立取景，方便移植到票面。'],
      ['校样','试色时保护展名','在主视觉中段试暖色，锁定标题。对照原图，确认细线仍清楚，展览信息完整。'],
      ['交付','从海报提取票面','裁取中央雕塑放在左半张票，右半张留给展名、日期与入场信息。可从当前校样导出新票面。']],
    prompt:'给中间的图形叠一层暖色，保留线条、标题和日期。',context:'绿色框标出编辑范围，蓝紫色框保护展览标题。',area:[.08,.29,.84,.56],lock:[.03,.03,.94,.22]},
  {id:'market',name:'晚风市集',format:'动态导视',deliverable:'市集横屏',lesson:'水纹保护校样',hint:'给滨江市集设计一块远看能读、近看有水波流动的入口屏。',size:[1280,720],paint:display,
    steps:[
      ['取色','建立夜场对比','用深蓝表示水岸，橙色作为落日，米白保证文字对比。引用色板，统一入口屏的配色。'],
      ['构图','把阅读区留在左侧','先定大字、太阳和水平线的位置。让动势集中在右半屏，时间和地点始终容易找到。'],
      ['校样','让水纹绕过落日','编辑区覆盖水面，与落日重叠处由椭圆保护区锁定。对照像素差异，检查太阳边缘。'],
      ['交付','把静帧送上入口屏','导出自己的横屏静帧，或打开预置的 24 帧水波循环，在时间轴里调速并导出 GIF、帧序列或 WebM。']],
    prompt:'给右下角水纹加一点暖色，保留太阳和左侧文字。',context:'水纹是编辑区。与太阳重叠的部分优先保护。',area:[.45,.57,.55,.43],lock:[694/1280,165/720,468/1280,468/720],lockType:'ellipse'},
];

// Older project files use these scene IDs to reconstruct their original timeline.
export const motionScenes=[
  {id:'exit',size:[960,540],paint:exit,count:16},
  {id:'display',size:[1280,720],paint:display,count:24},
];

export function sceneCanvas(scene,index=0,scale=1){
  const canvas=document.createElement('canvas');
  canvas.width=scene.size[0]*scale;canvas.height=scene.size[1]*scale;
  const c=canvas.getContext('2d');
  c.scale(scale,scale);scene.paint(c,tau*index/(scene.count||1));
  return canvas;
}

export async function coverArt(scene){
  const image=scene.image?await loadImage('assets/sunlit-ivory.jpg'):sceneCanvas(scene);
  return caseProof(scene.id,image);
}
export function sceneRegions(scene){
  const region=(role,[x,y,w,h],type='rect')=>({id:'scene_'+role,type,role,x,y,w,h});
  return [region('edit',scene.area,scene.areaType),region('protect',scene.lock,scene.lockType)];
}
export async function makeScene(scene){
  const p=emptyProject();
  p.name=scene.name;
  const [pixelWidth,pixelHeight]=scene.size;
  async function asset(canvas){
    return {src:(await addAsset(await pngBlob(canvas))).src,pixelWidth:canvas.width,pixelHeight:canvas.height};
  }
  const art=scene.image?{src:scene.image,pixelWidth,pixelHeight}:await asset(sceneCanvas(scene));
  const reference=scene.id==='room'?{src:'assets/sunlit-pine.jpg',pixelWidth:960,pixelHeight:660}:await asset(studySheet(scene.id));
  const stages=[
    ['scene_ref',reference],['scene_draft',await asset(studySheet(scene.id,true))],
    ['scene_art',art],['scene_proof',await asset(await coverArt(scene))],
  ];
  let x=0;
  for(const [i,[id,image]] of stages.entries()){
    const [phase,title,body]=scene.steps[i];
    const w=i===2&&pixelHeight>pixelWidth?228:306;
    const h=w*image.pixelHeight/image.pixelWidth;
    const parent='frame_'+id;
    const annotations=id==='scene_art'?sceneRegions(scene):[];
    p.objects.push({id:parent,kind:'frame',x,y:0,w,h:h+192,title:phase},
      {id,parent,kind:'image',title:i===3?'预置样张 · '+scene.deliverable:title,demo:true,x,y:0,w,h,...image,annotations},
      {id:id+'_notes',parent,kind:'text',x,y:h+44,w,h:148,title:phase+'笔记',text:body});
    x+=w+42;
  }
  p.settings={...p.settings,scene:scene.id,caseStudy:1,exampleGuide:true,creativeContext:scene.context,
    workspace:{activeSource:'scene_art',explicitRefs:['scene_ref'],expanded:true,mode:'auto',prompt:scene.prompt,model:'mock'}};
  return p;
}
export async function sceneFrames(scene){
  const frames=[];
  for(let i=0;i<scene.count;i++){
    frames.push(new File([await pngBlob(sceneCanvas(scene,i))],scene.id+'-'+String(i+1).padStart(2,'0')+'.png',{type:'image/png'}));
  }
  return frames;
}
