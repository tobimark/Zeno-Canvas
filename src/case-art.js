// The same local layouts produce the supplied proofs and the reader's downloadable artwork.
const ink='#242923', cream='#f4f0e5';
function sheet(w,h){
  const c=document.createElement('canvas');
  c.width=w;c.height=h;
  return c.getContext('2d');
}
function fill(c,color,x,y,w,h){c.fillStyle=color;c.fillRect(x,y,w,h);}
function type(c,value,x,y,font,color=ink){
  c.font=font;c.fillStyle=color;c.fillText(value,x,y);
}
function photoCover(c,image,x,y,w,h){
  const scale=Math.max(w/image.width,h/image.height);
  const sw=w/scale,sh=h/scale;
  c.drawImage(image,(image.width-sw)/2,(image.height-sh)/2,sw,sh,x,y,w,h);
}
export function caseProof(id,image){
  if(id==='room'){
    const c=sheet(960,1120);
    fill(c,cream,0,0,960,1120);
    type(c,'栖居研究所    /    空间与材料',46,64,'500 24px sans-serif');
    type(c,'MATERIAL STUDIES',663,64,'600 24px Arial');
    fill(c,ink,46,87,868,2);
    type(c,'Habitat',36,254,'italic 167px Georgia');
    type(c,'午后居所',731,236,'600 42px sans-serif');
    photoCover(c,image,46,300,868,655);
    type(c,'光落在织物上',46,1030,'600 47px sans-serif');
    type(c,'A study in light and linen',48,1073,'italic 28px Georgia');
    ['#84714f','#beb39a','#ddd5c5'].forEach((v,i)=>fill(c,v,724+i*65,990,60,78));
    return c.canvas;
  }
  if(id==='poster'){
    const c=sheet(1280,580);
    fill(c,cream,0,0,1280,580);
    // Sample the central sculpture, leaving all admission details in their own column.
    c.drawImage(image,image.width*.07,image.height*.29,image.width*.86,image.height*.57,0,0,655,580);
    fill(c,ink,655,0,3,580);
    type(c,'HARBOR GALLERY     /     ADMISSION',702,63,'600 24px Arial');
    type(c,'FORM',689,238,'900 162px Arial');
    type(c,'形态之间    设计展入场券',702,308,'600 38px sans-serif');
    fill(c,ink,702,350,527,3);
    type(c,'04.12 — 06.08',700,453,'bold 60px Arial');
    type(c,'港口美术馆    /    单人入场',704,530,'500 28px sans-serif');
    return c.canvas;
  }
  const c=sheet(1280,720);
  c.drawImage(image,0,0,1280,720);
  return c.canvas;
}

export function studySheet(id,wireframe=false){
  const c=sheet(720,520);
  fill(c,cream,0,0,720,520);
  const palette=id==='room'?['#5d553e','#ab946b','#d5d0bd']:
    id==='poster'?['#2424c7','#ff542b',ink]:['#102ed2','#ff6433','#f4f2e7'];
  const name={room:'Habitat',poster:'Form studies',market:'Riverside'}[id];
  type(c,name,34,73,'italic 57px Georgia');
  fill(c,ink,36,94,648,2);
  if(!wireframe){
    palette.forEach((v,i)=>{
      fill(c,v,36+220*i,124,208,266);
      type(c,v.toUpperCase(),38+220*i,429,'22px monospace');
    });
    type(c,'COLOUR STUDY',38,487,'600 19px Arial');
  }else{
    const x=38,y=125,w=643,h=310;
    c.strokeStyle='#837f72';c.lineWidth=3;
    if(id!=='poster')c.strokeRect(x,y,w,h);
    if(id==='poster'){
      c.strokeRect(90,118,241,321);
      fill(c,ink,106,134,89,13);
      c.save();c.translate(210,282);c.scale(.74,.87);c.rotate(-.43);
      for(let i=0;i<15;i++){
        c.beginPath();c.ellipse(32*Math.cos(i/14*Math.PI),-92+i*13,112,28,0,0,Math.PI*2);c.stroke();
      }
      c.restore();fill(c,ink,106,405,210,3);
      c.strokeRect(375,213,303,137);
      c.save();c.beginPath();c.rect(377,215,142,133);c.clip();c.translate(449,281);c.rotate(-.43);
      for(let i=0;i<10;i++){
        c.beginPath();c.ellipse(20*Math.cos(i/9*Math.PI),-41+i*10,66,14,0,0,Math.PI*2);c.stroke();
      }
      c.restore();fill(c,ink,521,214,2,135);fill(c,ink,532,239,94,12);fill(c,ink,532,288,127,3);
    }else if(id==='market'){
      fill(c,ink,58,150,128,10);fill(c,ink,62,220,140,62);fill(c,ink,62,302,140,62);
      c.beginPath();c.arc(515,266,82,0,Math.PI*2);c.stroke();
      for(let i=0;i<7;i++){
        c.beginPath();c.moveTo(311,340+i*11);c.bezierCurveTo(404,282+i*13,521,405+i*4,657,334+i*11);c.stroke();
      }
    }else{
      type(c,'Habitat',63,202,'italic 66px Georgia');c.strokeRect(67,221,585,153);
      c.beginPath();c.moveTo(67,221);c.lineTo(652,374);c.moveTo(652,221);c.lineTo(67,374);c.stroke();
      fill(c,ink,67,392,114,10);
      palette.forEach((v,i)=>fill(c,v,559+i*32,385,29,25));
    }
    type(c,'COMPOSITION STUDY',38,487,'600 19px Arial');
  }
  return c.canvas;
}
