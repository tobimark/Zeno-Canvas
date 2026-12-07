"""Creator workflow beyond the pre-existing acceptance cases, with a fresh local fixture."""
from probes import *
from edges import history
import edges
def edit_area(p,intent):
    p.locator('[data-region="0"]').click()
    p.fill('#region-intent',intent);p.check('input[name="region-ref"][value="ref1"]')
    p.locator('#region-form button[type=submit]').click();saved(p)
def context(p,s):
    click(p,'reference-menu');click(p,'creative-context');p.fill('#creative-context',s);p.locator('#context-form button').click();saved(p)
def preview(p):
    click(p,'request-preview');r=json.loads(p.locator('.json-view').first.inner_text());click(p,'close-modal')
    return dict(operation=r['operation'],source=r['sourceId'],refs=r['referenceIds'],context=r.get('creativeContext'),areas=[dict(id=a.get('id'),role=a.get('role'),intent=a.get('intent')) for a in r['annotations']])
def flow(b,v):
    p=page(b,v);info={};steps=[];prompts=[]
    info['http']={part:p.request.get(v['CANVAS_URL']+part).status for part in ['.env','local-data/gateway/','docs/REVIEW_HANDOFF.md','.git/config','src/app.js']}
    info['http']['crossOrigin']=p.request.get(v['CANVAS_URL']+'api/models',headers={'Origin':'https://example.invalid'}).status
    p.on('request',lambda q:steps.append(q.post_data_json) if q.method=='POST' and q.url.endswith('/api/jobs') else None)
    p.on('dialog',lambda d:prompts.append('局部编辑' in d.message))
    context(p,'保留空间关系');click(p,'image-inspector');edit_area(p,'浅色');click(p,'panel')
    submit(p,'仅改颜色');settle(p,4);p.reload();settle(p,4)
    info['afterReload']=preview(p);shot(p,'resume')
    click(p,'run');settle(p,5)
    info['actual']=[dict(operation=s['operation'],areas=len(s['annotations']),refs=s['referenceIds'],slots=s['bindings'][0]['referenceSlots'],intent=s['bindings'][0]['intent'],context=s.get('creativeContext'),source=s['sourceId']) for s in steps]
    info['confirmEdit']=prompts
    assert len(steps)==2 and all(s['operation']=='image.edit' and s['creativeContext']=='保留空间关系' for s in steps)
    context(p,'最新决定 · 保留木纹')
    click(p,'image-inspector');edit_area(p,'已确认保留青色');info['beforeAdd']=preview(p);shot(p,'before-add')
    p.locator('#inspector button[data-act=edit-image]').click();p.locator('[data-anno=rect]').click()
    r=p.locator('.kind-image.selected').bounding_box()
    p.mouse.move(r['x']+r['width']*.18,r['y']+r['height']*.18);p.mouse.down();p.mouse.move(r['x']+r['width']*.34,r['y']+r['height']*.31,steps=6);p.mouse.up();p.keyboard.press('Escape');saved(p)
    info['afterAdd']=preview(p);shot(p,'after-add')
    p.keyboard.press('Control+z');saved(p);info['undoAdd']=preview(p)
    p.locator('[data-tab=versions]').click()
    p.locator('[data-compare]').first.click();p.locator('[data-compare-view=revise]').click();saved(p)
    info['onRevise']=preview(p);p.reload();p.wait_for_selector('[data-obj=source]');saved(p)
    info['contextAfterReload']=p.evaluate("async()=> (await(await import('/src/storage.js')).loadProject()).settings.creativeContext")
    p.context.close()
    return info
def recover(b,v):
    p=page(b,v)
    doc=unpack((D/'good.json').read_bytes());doc['name']='已校验的原备份'
    sendfile(p,doc);settle(p,4);p.reload();settle(p,4);fresh=get(p)
    p.context.close();return fresh
def inspect_backup(b,v):
    x={}
    for name in ['final','recovered']:
        path=D/(name+'.json')
        data=path.read_bytes();p=unpack(data);i=15;length=int.from_bytes(data[i:i+4],'big');m=json.loads(data[i+4:i+4+length])
        x[name]=dict(bytes=len(data),manifest=length,uniqueAssets=len(m['assets']),sha256=hashlib.sha256(data).hexdigest(),objects=len(p['objects']),versions=len(p['versions']),jobs=len(p['jobs']))
    big=D/'large-old.json'
    old=R/'test-results/control/large.json'
    if old.exists():
        a=page(b,v);st=t();a.locator('#project-input').set_input_files(old);settle(a,32);a.reload();settle(a,32)
        x['realAlpha2Export']=dict(bytes=old.stat().st_size,elapsedWithReloadMs=t()-st,record=get(a))
        export(a,big);x['realAlpha2Export']['newSize']=big.stat().st_size
        orig=json.loads(old.read_bytes());now=unpack(big.read_bytes())
        def summarize(items):
            for item in items:
                if 'src' in item:item['assetKey']='image/png:'+hashlib.sha256(base64.b64decode(item.pop('src').split(',')[1])).hexdigest()
            return items
        x['realAlpha2Export']['sameObjectsAndImageHash']=summarize(orig['objects'])==summarize(now['objects'])
        a.context.close()
    return x
if __name__=='__main__':
    edges.E=E
    f=E/'workflow.json';res={}
    with server(True) as v,sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=v['CHROMIUM_PATH'])
        for func in [flow,recover,inspect_backup,history]:
            try:res[func.__name__]=func(b,v)
            except Exception as ex:traceback.print_exc();res['error-'+func.__name__]=str(ex)[:300]
            f.write_text(json.dumps(res,indent=2,ensure_ascii=False),encoding='utf8')
        b.close()
