"""Additional G1-R1 probes. Only fixture-server.mjs in an isolated archive. No external network."""
from lab import *
import time,base64
from urllib.parse import urlparse
log={}
def put(k,data):
    log[k]=data
    (E/'probes.json').write_text(json.dumps(log,ensure_ascii=False,indent=2),encoding='utf8')
    print(k,str(data)[:500],flush=True)
def get(p):
    return p.evaluate("""async()=>{let {project:x,revision,recovery}=await(await import('/src/storage.js')).loadProjectEntry();
    return {id:x.id,rev:revision,recovery,n:x.objects.length,versions:Object.keys(x.versions).length,
    jobs:x.jobs.map(j=>({id:j.request.id,status:j.status,prompt:j.request.prompt,kind:j.request.operation,
    result:!!x.objects.find(o=>o.id===j.resultId),lockedChanges:j.precision?.protectedChanges}))}}""")
def page(b,v,ctx=None):
    ctx=ctx or b.new_context(viewport=dict(width=1440,height=900))
    p=ctx.new_page();p.set_default_timeout(18000)
    p.goto(v['CANVAS_URL']);p.wait_for_selector('[data-obj="source"]');saved(p)
    assert p.request.get(v['CANVAS_URL']+'api/models').headers.get('x-zeno-fixture')=='1'
    p.on('dialog',lambda d:d.accept() if d.type=='confirm' and '火山方舟' in d.message else d.dismiss())
    return p
def submit(p,label):
    p.select_option('#model','seedream-4');p.fill('#prompt',label)
    with p.expect_response(lambda r:r.status==202 and urlparse(r.url).path=='/api/jobs') as resp:click(p,'run')
    return resp.value.request.post_data_json['id']
def sendfile(p,x):
    p.locator('#project-input').set_input_files(dict(name='audit.canvas.json',mimeType='application/json',buffer=json.dumps(x).encode()))
    expect(p.locator('#project-name')).to_have_text(x['name']);saved(p)
def parallel(b,v):
    a=page(b,v);c=page(b,v,a.context)
    ids=[];posts=[];done=[]
    a.context.on('response',lambda r:posts.append([r.status,t()]) if urlparse(r.url).path=='/api/jobs' else done.append(t()) if r.url.endswith('/result') else None)
    for i,p in enumerate([a,c]):ids.append(submit(p,['甲-深陶土红','乙-雾蓝'][i]))
    for p in [a,c]:settle(p,4)
    before=[get(p) for p in [a,c]]
    for p in [a,c]:p.reload();settle(p,4)
    after=[get(p) for p in [a,c]]
    for p in [a,c]:
        click(p,'image-inspector');p.locator('[data-tab=versions]').click()
    shot(c,'parallel-fork')
    for key in ['Control+d','Control+z','Control+y','Control+z']:
        c.locator('#viewport').focus();c.keyboard.press(key);saved(c)
    postUndo=[get(p) for p in [a,c]]
    put('parallel',dict(admissions=[x[0] for x in posts],intervalMs=posts[1][1]-posts[0][1],bothBeforeFirstResult=max(x[1] for x in posts)<min(done),after=after,reloadedSame=after==before,afterUndo=postUndo))
    assert len(posts)==len(set(ids))==2 and after==before and after[0]['id']!=after[1]['id']
    assert all(i['jobs'][0]['id']==ident and i['jobs'][0]['result'] for i,ident in zip(after,ids))
    assert postUndo[0]==after[0] and postUndo[1]['id']==after[1]['id']
    a.context.close()
def unknown(b,v):
    p=page(b,v);posts=[]
    p.on('request',lambda r: posts.append(1) if r.method=='POST' and r.url.endswith('/api/jobs') else None)
    p.route('**/api/jobs/*/result',lambda route:route.abort())
    ident=submit(p,'取回失败测试')
    expect(p.locator('#toast')).to_contain_text('暂时无法取回');saved(p)
    lost=get(p);p.unroute('**/api/jobs/*/result');p.reload();p.wait_for_selector('[data-obj="source"]');saved(p)
    click(p,'run');expect(p.locator('#toast')).to_contain_text('先查询');shot(p,'guard-repeat')
    p.locator('[data-recover]').click();settle(p,4);final=get(p)
    put('unknown',dict(posts=len(posts),lost=lost,final=final))
    assert len(posts)==1 and final['jobs'][0]['id']==ident and final['jobs'][0]['result']
    p.context.close()
def cap(b,v):
    p=page(b,v)
    doc=p.evaluate("async()=> (await import('/src/model.js')).demoProject()")
    doc['name']='G1-R1 容量边界'
    doc['objects']+= [dict(kind='rect',title='x',x=10,y=10,w=2,h=2,id=f'f{i}') for i in range(1999-len(doc['objects']))]
    sendfile(p,doc)
    admissions=[];received=[]
    p.on('response',lambda r:received.append(r.status) if r.url.endswith('/result') else admissions.append(r.status) if r.url.endswith('/api/jobs') else None)
    ident=submit(p,'任务中添加对象')
    p.locator('#viewport').focus();p.keyboard.press('Control+d');saved(p)
    mid=get(p);p.wait_for_timeout(3400);final=get(p);shot(p,'capacity')
    p.reload();p.wait_for_selector('[data-obj="source"]');p.wait_for_timeout(2300);reopen=get(p)
    click(p,'panel');p.locator('[data-tab=jobs]').click();shot(p,'capacity-reload')
    put('capacity',dict(admissions=admissions,received=received,mid=mid,final=final,reopen=reopen,ui=p.locator('.job-status').all_text_contents()))
    p.context.close()
def corruption(b,v):
    p=page(b,v);click(p,'run');settle(p,4)
    out=D/'good.json';export(p,out);doc=unpack(out.read_bytes());doc['name']='已校验的原备份'
    # Simulate non-missing corrupt value under a valid key, strictly in temporary IndexedDB.
    key=p.evaluate("""async()=>{const db=await new Promise(r=>{let q=indexedDB.open('intelligence-canvas');q.onsuccess=()=>r(q.result)});
    let tx=db.transaction('assets','readwrite'),s=tx.objectStore('assets'),key;
    let q=s.getAllKeys();q.onsuccess=()=>{key=q.result[0];s.put(new Blob(['invalid'],{type:'image/png'}),key)};
    await new Promise(r=>tx.oncomplete=r);db.close();return key}""")
    p.reload();expect(p.locator('#save-state')).to_have_text('只读恢复')
    sendfile(p,doc);settle(p,4)
    before=dict(title=p.locator('#project-name').inner_text(),state=p.locator('#save-state').inner_text(),images=p.locator('.kind-image').count())
    p.reload();p.wait_for_selector('#save-state');p.wait_for_timeout(1200);shot(p,'backup-after-corruption')
    after=dict(title=p.locator('#project-name').inner_text(),state=p.locator('#save-state').inner_text(),images=p.locator('.kind-image').count(),message=p.locator('#toast').text_content())
    put('corruptExistingBlob',dict(sha=key,before=before,after=after))
    p.context.close()
def badimage(b,v):
    p=page(b,v);doc=p.evaluate("async()=> (await import('/src/model.js')).demoProject()")
    doc['name']='损坏的旧备份'
    o=next(x for x in doc['objects'] if x['id']=='source')
    o['src']='data:image/png;base64,'+base64.b64encode(b'invalid-image').decode()
    sendfile(p,doc);p.reload();p.wait_for_selector('[data-obj="source"]');saved(p)
    click(p,'run');p.wait_for_timeout(2400);shot(p,'broken-image')
    put('brokenInline',dict(name=p.locator('#project-name').inner_text(),save=p.locator('#save-state').inner_text(),width=p.locator('[data-obj=source] img').first.evaluate('im=>im.naturalWidth'),toast=p.locator('#toast').text_content(),record=get(p)))
    p.context.close()
if __name__=='__main__':
    with server(True) as v,sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=v['CHROMIUM_PATH'])
        for name in sys.argv[1:] or ['parallel','unknown','cap','corruption','badimage']:
            try:globals()[name](b,v)
            except Exception as ex:traceback.print_exc();put('error-'+name,str(ex)[:300])
        b.close()
