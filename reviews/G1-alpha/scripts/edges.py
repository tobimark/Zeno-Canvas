from stress import *
def read(p):
    return p.evaluate("""async()=>{const s=await import('/src/storage.js');let x=await s.loadProject();return {name:x.name,n:x.objects.length,jobs:x.jobs.length,versions:Object.keys(x.versions).length,context:x.settings.creativeContext,results:x.objects.filter(o=>o.mock).length}}""")
out={}
def record(k,d):
    out[k]=d;print(k,d,flush=True);(E/'edges.json').write_text(json.dumps(out,ensure_ascii=False,indent=2),encoding='utf8')
def edges(b,v):
    a=b.new_context(viewport=dict(width=1440,height=900)).new_page();a.goto(v['CANVAS_URL']);a.wait_for_selector('[data-obj="source"]');saved(a)
    c=a.context.new_page();c.goto(v['CANVAS_URL']);c.wait_for_selector('[data-obj="source"]');saved(c)
    click(a,'reference-menu');click(a,'creative-context');a.fill('#creative-context','G1-保持窗光');a.locator('#context-form button').click();saved(a)
    click(a,'run');a.locator('.result-badge').wait_for();saved(a)
    before=read(a);a.reload();a.wait_for_selector('.result-badge');saved(a);click(a,'request-preview')
    nextreq=json.loads(a.locator('.json-view').first.inner_text())
    a.keyboard.press('Escape');shot(a,'tab-a')
    click(c,'zoom-in');saved(c);after=read(c);a.reload();a.wait_for_selector('.kind-image');saved(a);shot(a,'tab-reopened')
    record('staleTab',dict(before=before,after=after,reopened=read(a),nextContext=nextreq.get('creativeContext'),nextOperation=nextreq.get('operation'),nextRegions=len(nextreq['annotations'])))
    a.context.close()
    p=boot(b,v);click(p,'project-menu');click(p,'new-project');expect(p.locator('#project-name')).to_have_text('未命名画布');saved(p);shot(p,'empty')
    p.keyboard.press('r');p.mouse.move(190,130);p.mouse.down();p.mouse.move(250,180);p.mouse.up()
    for i in range(11):
        p.keyboard.press('Control+a');p.keyboard.press('Control+d')
    saved(p);n=p.locator('.canvas-object').count();status=p.locator('#save-state').inner_text()
    export(p,D/'limit.json');shot(p,'limit-saved')
    p.reload();p.wait_for_selector('[data-obj="source"]');saved(p);msg=p.locator('#toast').inner_text();shot(p,'limit-reload')
    p.locator('#project-input').set_input_files(D/'limit.json');expect(p.locator('#toast')).to_have_text('不支持的项目格式')
    record('limit',dict(n=n,saved=status,reload=msg,reimport=p.locator('#toast').inner_text(),backupBytes=(D/'limit.json').stat().st_size));p.close()
    p=boot(b,v);click(p,'project-menu');click(p,'new-project');expect(p.locator('#project-name')).to_have_text('未命名画布')
    p.locator('#image-input').set_input_files(ROOT/'local-data/live-acceptance/ceramic-cup.png');settle(p,1)
    for i in range(5):
        p.keyboard.press('Control+a');p.keyboard.press('Control+d')
    settle(p,32);path=D/'large.json';st=t();export(p,path);length=path.stat().st_size
    dur=t()-st;p.close()
    q=boot(b,v);q.locator('#project-input').set_input_files(path);q.locator('#toast').wait_for();shot(q,'oversize')
    record('large',dict(objects=32,distinct=1,bytes=length,exportMs=dur,error=q.locator('#toast').inner_text()));q.close()
def fixture(b,v):
    p=boot(b,v);p.on('dialog',lambda d:d.accept())
    p.select_option('#model','seedream-4')
    hits=[]
    def lose(route):
        res=route.fetch();hits.append(res.status);route.abort()
    p.route('**/api/jobs',lose)
    click(p,'run');p.locator('#toast').wait_for();click(p,'panel');p.locator('[data-tab="jobs"]').click();shot(p,'network-error')
    err=p.locator('.job-row').inner_text();p.locator('[data-recover]').click()
    expect(p.locator('.kind-image')).to_have_count(4,timeout=15000);saved(p)
    record('lostReply',dict(admissions=hits,first=err,recovered=read(p)));p.close()
    p=boot(b,v);p.on('dialog',lambda d:d.accept())
    regions=[dict(id=str(i),role='edit',type='rect',x=(i%7)*.13,y=(i//7)*.15,w=.1,h=.1,intent='区域'+str(i)) for i in range(21)]
    regions[0].update(intent='长'*160,referenceIds=['ref1']);regions[1].update(x=0,intent='与第一区域冲突')
    doc=p.evaluate("async()=> (await import('/src/model.js')).demoProject()")
    doc['name']='G1-多区域'
    doc['settings']['workspace']=dict(activeSource='source',expanded=True,mode='image.edit',prompt='仅修改指定范围',model='seedream-4')
    next(x for x in doc['objects'] if x['id']=='source')['annotations']=regions
    p.locator('#project-input').set_input_files(dict(name='bind.json',mimeType='application/json',buffer=json.dumps(doc).encode()))
    expect(p.locator('#project-name')).to_have_text(doc['name']);saved(p)
    with p.expect_request('**/api/jobs') as job:click(p,'run')
    body=job.value.post_data_json;shot(p,'pending')
    expect(p.locator('.kind-image')).to_have_count(4,timeout=15000);saved(p)
    record('binding',dict(annotations=len(body['annotations']),bindings=len(body['bindings']),images=len(body['imageAssets']),firstHasRef='参考图' in body['bindings'][0]['intent'],lastIntent=body['bindings'][-1]['intent'],overlap=body['bindings'][0]['region']==body['bindings'][1]['region'],result=read(p)))
    p.close()
def history(b,v):
    p=boot(b,v);click(p,'project-menu');click(p,'new-project');expect(p.locator('#project-name')).to_have_text('未命名画布')
    p.keyboard.press('r');p.mouse.move(260,160);p.mouse.down();p.mouse.move(400,260);p.mouse.up()
    for i in range(39):p.keyboard.press('Control+d')
    saved(p);n=read(p)
    for i in range(40):p.keyboard.press('Control+z')
    saved(p);undo=read(p)
    for i in range(40):p.keyboard.press('Control+y')
    saved(p);redo=read(p);p.reload();p.wait_for_selector('.kind-rect');saved(p)
    record('undo',dict(start=n,undo=undo,redo=redo,reopened=read(p),disabled=p.locator('[data-act=undo]').is_disabled()));p.close()
if __name__=='__main__':
    with sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=env()['CHROMIUM_PATH'])
        with server() as v:history(b,v);edges(b,v)
        with server(True) as v:fixture(b,v)
        b.close()
