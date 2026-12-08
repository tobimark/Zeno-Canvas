// A single tooltip for the canvas chrome. Labels remain available to screen readers.
export function installTooltips(app){
 const tip=document.createElement('div');
 tip.className='tool-tip';
 tip.hidden=true;
 tip.setAttribute('aria-hidden','true');
 app.append(tip);
 let timer;
 function hide(){
  clearTimeout(timer);
  tip.hidden=true;
 }
 function enter(event){
  const button=event.target.closest('.tool-btn, .icon-btn, .quiet-btn, .zoom-label, #floating button, #run-button');
  if(!button||button.disabled||button.closest('.modal,.empty-canvas'))return;
  const label=button.title||button.dataset.tip||button.getAttribute('aria-label');
  if(!label||button.innerText.trim()===label)return;
  hide();
  if(button.title){
   button.dataset.tip=label;
   button.removeAttribute('title');
  }
  timer=setTimeout(()=>{
   if(!button.isConnected||!button.getClientRects().length||document.querySelector('.modal,dialog[open]'))return;
   tip.textContent=label;
   const key=button.getAttribute('aria-keyshortcuts');
   if(key){
    const kbd=document.createElement('kbd');
    kbd.textContent=key;
    tip.append(kbd);
   }
   tip.hidden=false;
   const rect=button.getBoundingClientRect();
   const side=button.closest('#tools');
   const left=side?rect.right+16:rect.left+(rect.width-tip.offsetWidth)/2;
   const top=side?rect.top+(rect.height-tip.offsetHeight)/2:rect.top<70?rect.bottom+10:rect.top-tip.offsetHeight-10;
   tip.style.left=Math.max(6,Math.min(innerWidth-tip.offsetWidth-6,left))+'px';
   tip.style.top=Math.max(6,Math.min(innerHeight-tip.offsetHeight-6,top))+'px';
  },340);
 }
 app.addEventListener('pointerover',enter);
 for(const type of ['pointerout','pointerdown','keydown','wheel'])app.addEventListener(type,hide,true);
 window.addEventListener('blur',hide);
}
