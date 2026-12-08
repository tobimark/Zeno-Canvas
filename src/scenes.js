import {emptyProject} from './model.js';
import {addAsset} from './assets.js';
import {pngBlob} from './precision.js';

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

export const scenes=[
  {id:'poster',name:'形态之间 · 展览海报',size:[960,1280],paint:poster,count:1,
    prompt:'只将选区中的蓝色改为暖紫，保留线条节奏与纸张质感。',context:'保留标题、日期、展馆信息和版式。',area:[.08,.29,.84,.56],lock:[.05,.17,.9,.09]},
  {id:'exit',name:'安全出口 · 循环示意',size:[960,540],paint:exit,count:16,
    prompt:'让人物保持向右奔跑，背景和箭头位置固定，首尾动作衔接。',context:'绿底白色符号。动画创作示例，不作为合规标牌。',area:[.14,.18,.33,.56],lock:[.52,.18,.44,.55]},
  {id:'display',name:'晚风市集 · 横屏海报',size:[1280,720],paint:display,count:24,
    prompt:'保留文字和太阳，让水面波纹缓慢流动。',context:'保持 16:9 横屏构图，远距离可读。',area:[.45,.57,.55,.43],lock:[.46,.2,.48,.39]},
];

export function sceneCanvas(scene,index=0,scale=1){
  const canvas=document.createElement('canvas');
  canvas.width=scene.size[0]*scale;canvas.height=scene.size[1]*scale;
  const c=canvas.getContext('2d');
  c.scale(scale,scale);scene.paint(c,tau*index/scene.count);
  return canvas;
}

export async function makeScene(scene){
  const p=emptyProject();
  p.name=scene.name;
  const [pixelWidth,pixelHeight]=scene.size;
  const width=scene.count===1?334:620;
  const height=width*pixelHeight/pixelWidth;
  const region=(role,[x,y,w,h])=>({id:'scene_'+role,type:'rect',role,x,y,w,h});
  const {src}=await addAsset(await pngBlob(sceneCanvas(scene)));
  p.objects.push({id:'scene_art',title:scene.name,kind:'image',src,pixelWidth,pixelHeight,
    x:0,y:0,w:width,h:height,demo:true,annotations:[region('edit',scene.area),region('protect',scene.lock)]});
  p.objects.push({id:'brief',kind:'note',title:scene.count>1?'动态设计 · '+scene.count+' 帧':'海报修订',
    text:scene.context+'\n\n'+(scene.count>1?'打开「动画与视频」预览循环或导出帧序列。':'用下方指令试改，再从检查面板对照两个版本。'),
    x:width+30,y:0,w:250,h:175});
  p.settings={...p.settings,scene:scene.id,creativeContext:scene.context,
    workspace:{activeSource:'scene_art',expanded:true,mode:'auto',prompt:scene.prompt,model:'mock'}};
  return p;
}
export async function sceneFrames(scene){
  const frames=[];
  for(let i=0;i<scene.count;i++){
    frames.push(new File([await pngBlob(sceneCanvas(scene,i))],scene.id+'-'+String(i+1).padStart(2,'0')+'.png',{type:'image/png'}));
  }
  return frames;
}
