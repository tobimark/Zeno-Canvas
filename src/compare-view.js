import {selectionBounds} from './visual.js';

export function wireCompareView(root,{width,height,annotations,onRevise}) {
  const toolbar=root.querySelector('.compare-controls');
  const panes=[...root.querySelectorAll('.compare-viewport')];
  let pending=false;
  let synchronized=[];
  const imageEdges=()=>panes.map(pane=>[pane.scrollLeft,pane.scrollTop]);

  function zoom(pixels,x,y) {
    for(const pane of panes){
      const stage=pane.firstElementChild;
      stage.style.width=pixels+'px';
      stage.style.height=pixels*height/width+'px';
      pane.scrollLeft=x*pixels-pane.clientWidth/2;
      pane.scrollTop=y*pixels*height/width-pane.clientHeight/2;
    }
    synchronized=imageEdges();
    toolbar.querySelector('output').value=Math.round(pixels/width*100)+'%';
  }

  function fit() {
    zoom(Math.min(panes[0].clientWidth,panes[0].clientHeight*width/height),.5,.5);
  }

  for(const pane of panes)pane.addEventListener('scroll',()=>{
    if(pending)return;
    const index=panes.indexOf(pane);
    if(synchronized[index]?.[0]===pane.scrollLeft&&synchronized[index]?.[1]===pane.scrollTop)return;
    pending=true;
    for(const other of panes){
      if(other===pane)continue;
      other.scrollLeft=pane.scrollLeft;
      other.scrollTop=pane.scrollTop;
    }
    synchronized=imageEdges();
    pending=false;
  });

  const regions=annotations.filter(a=>a.role!=='protect'&&!['point','arrow'].includes(a.type))
    .map(a=>selectionBounds(a,width,height));
  const regionButton=toolbar.querySelector('[data-compare-view="region"]');
  regionButton.disabled=!regions.length;
  toolbar.addEventListener('click',event=>{
    const button=event.target.closest('button');
    if(!button)return;
    switch(button.dataset.compareView){
      case 'fit':fit();break;
      case 'actual':{
        const pane=panes[0],stage=pane.firstElementChild;
        const x=stage.offsetWidth<=pane.clientWidth ? .5 : (pane.scrollLeft+pane.clientWidth/2)/stage.offsetWidth;
        const y=stage.offsetHeight<=pane.clientHeight ? .5 : (pane.scrollTop+pane.clientHeight/2)/stage.offsetHeight;
        zoom(width,x,y);
        break;
      }
      case 'region':{
        const left=Math.min(...regions.map(r=>r.x)),right=Math.max(...regions.map(r=>r.x+r.w));
        const top=Math.min(...regions.map(r=>r.y)),bottom=Math.max(...regions.map(r=>r.y+r.h));
        const size=Math.min(width,panes[0].clientWidth/Math.max(.05,right-left+.08),
          panes[0].clientHeight*width/height/Math.max(.05,bottom-top+.08));
        zoom(size,(left+right)/2,(top+bottom)/2);
        break;
      }
      case 'overlay':{
        const active=button.getAttribute('aria-pressed')!=='true';
        button.setAttribute('aria-pressed',String(active));
        root.classList.toggle('compare-overlay-hidden',!active);
        break;
      }
      case 'revise':onRevise();break;
    }
  });
  fit();
}
