from run import *
sys.path.insert(0,env()['PYTHONPATH'])
from playwright.sync_api import sync_playwright,expect
import base64, hashlib, statistics
from PIL import Image
def t():return round(time.perf_counter()*1000)
def click(p,a):p.locator(f'button[data-act="{a}"]:visible').first.click()
def saved(p):expect(p.locator('#save-state')).to_have_text('本地保存',timeout=90000)
def boot(b,v):
    p=b.new_page(viewport=dict(width=1440,height=900))
    p.set_default_timeout(60000)
    p.goto(v['CANVAS_URL'])
    p.wait_for_selector('[data-obj="source"]')
    saved(p)
    return p
def export(p,path):
    with p.expect_download() as d:click(p,'export')
    d.value.save_as(path)
def shot(p,name):p.screenshot(path=E/'screens'/(name+'.png'),animations='disabled')
def sample(p):
    rss=0
    for c in psutil.Process().children(recursive=True):
        try:
            if c.name().lower()=='chrome.exe':rss+=c.memory_info().rss
        except psutil.Error:pass
    return {'rssMiB':round(rss/2**20),'heapMiB':p.evaluate('Math.round(performance.memory.usedJSHeapSize/1048576)')}
def settle(p,n):
    expect(p.locator('.kind-image')).to_have_count(n,timeout=90000)
    saved(p)
    p.wait_for_function("Array.from(document.querySelectorAll('.image-body img')).every(i=>i.complete&&i.naturalWidth>0)")
def dump(data):
    (E/'stress.json').write_text(json.dumps(data,indent=2,ensure_ascii=False),encoding='utf8')
    print(str(data)[-350:],flush=True)
def stress(b,v):
    p=boot(b,v)
    folder=ROOT/'local-data'
    files=[folder/'live-acceptance/ceramic-cup.png']+[folder/'live-alpha-release'/case/'result.png' for case in ['product-seedream4','person-seedream4','person-flash']]
    objs=[]
    for i,f in enumerate(files):
        w,h=Image.open(f).size
        objs.append(dict(id='asset'+str(i),kind='image',title='G1 '+str(i),src='data:image/png;base64,'+base64.b64encode(f.read_bytes()).decode(),pixelWidth=w,pixelHeight=h,x=i%2*390,y=i//2*370,w=345,h=345*h/w,annotations=[]))
    project=dict(id='stress',name='G1 高分辨率',version=1,objects=objs,jobs=[],relations=[],settings=dict(creativeContext='保留背景细节',workspace=dict(prompt='局部颜色测试',mode='image.edit',activeSource='asset0',expanded=True)))
    path=D/'stress.json'
    path.write_text(json.dumps(project),encoding='utf8')
    data=dict(chrome=b.version,bytes=path.stat().st_size,physicalMiB=round(psutil.virtual_memory().total/2**20),initial=sample(p),dimensions=[[o['pixelWidth'],o['pixelHeight']] for o in objs],edits=[])
    st=t();p.locator('#project-input').set_input_files(path);settle(p,4)
    data.update(importSaveMs=t()-st,loaded=sample(p));dump(data)
    def measure(name,fn):
        p.evaluate("""()=>{let arr=[],prev,frame,lt=[];const obs=new PerformanceObserver(l=>lt.push(...l.getEntries().map(x=>Math.round(x.duration))));obs.observe({type:'longtask'});function tick(x){if(prev)arr.push(x-prev);prev=x;frame=requestAnimationFrame(tick)}frame=requestAnimationFrame(tick);window.end=()=>{cancelAnimationFrame(frame);obs.disconnect();return [arr,lt]}}""")
        st=t();fn();dur=t()-st;p.wait_for_timeout(150);arr,lt=p.evaluate('end()');a=sorted(arr)
        saved(p)
        data[name]=dict(actionMs=dur,throughSaveMs=t()-st,n=len(a),p50=round(statistics.median(a),1),p95=round(a[int(len(a)*.95)],1),max=round(max(a),1),longMs=lt)
        dump(data)
    def drag():
        r=p.locator('[data-obj="asset0"]').bounding_box()
        x,y=r['x']+50,r['y']+50
        p.mouse.move(x,y);p.mouse.down();p.mouse.move(x+35,y+20,steps=48);p.mouse.up()
    measure('drag',drag)
    def zoom():
        p.mouse.move(680,360)
        for i in range(20):p.mouse.wheel(0, -24 if i<10 else 24)
    measure('zoom',zoom)
    def draw():
        click(p,'edit-image');p.locator('[data-anno="rect"]').click()
        r=p.locator('.kind-image.selected').bounding_box()
        def move(u):p.mouse.move(r['x']+r['width']*u,r['y']+r['height']*u,steps=12 if u>.3 else 1)
        move(.25);p.mouse.down();move(.69);p.mouse.up();p.keyboard.press('Escape')
    for i in range(10):
        if psutil.virtual_memory().available<2900*2**20 or sample(p)['rssMiB']>3500: data['memoryStop']=True;break
        st=t()
        if i==0:measure('selection',draw)
        else:draw()
        drawn=t()-st
        st=t();click(p,'run');expect(p.locator('.result-badge')).to_have_count(i+1,timeout=90000)
        visible=t()-st;settle(p,i+5)
        data['edits'].append(dict(round=i+1,drawMs=drawn,resultMs=visible,throughSaveMs=t()-st,**sample(p)))
        dump(data)
        if i in (2,9):
            out=D/f'out{i}.json';st=t();export(p,out)
            data[f'backup{i+1}']=dict(bytes=out.stat().st_size,ms=t()-st);dump(data)
            if out.stat().st_size>100*1024**2:break
    n=len(data['edits']);out=D/'final.json';st=t();export(p,out)
    data.update(exportMs=t()-st,exportBytes=out.stat().st_size)
    doc=json.loads(out.read_bytes())
    data.update(versions=len(doc['versions']),jobs=len(doc['jobs']),lock=[j.get('precision') for j in doc['jobs']],chain=all(j['request']['sourceId']==('asset0' if i==0 else doc['jobs'][i-1]['resultId']) for i,j in enumerate(doc['jobs'])))
    dump(data)
    st=t();p.reload();settle(p,n+4);data.update(reloadMs=t()-st,reload=sample(p))
    export(p,D/'after.json');after=json.loads((D/'after.json').read_bytes())
    data['roundtrip']={k:doc[k]==after[k] for k in ['objects','versions','jobs','settings']}
    p.close();dump(data)
    q=boot(b,v)
    for f in [D/'out2.json',out]:
        st=t();q.locator('#project-input').set_input_files(f)
        if f.stat().st_size>100*1024**2:
            q.locator('#toast').wait_for();data['importError']=q.locator('#toast').inner_text();shot(q,'oversize')
        else:
            settle(q,7 if f.name=='out2.json' else n+4)
            data['reimport'+f.stem]=t()-st
        dump(data)
    q.close()
if __name__=='__main__':
    with server() as v,sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=v['CHROMIUM_PATH'])
        stress(b,v)
        b.close()
