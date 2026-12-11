from stress import *
import re
def run(b,v):
    p=boot(b,v)
    urls=['.env','local-data/gateway/','docs/REVIEW_HANDOFF.md','assets/../backend/gateway.mjs','.git/config','src/app.js']
    tests={x:p.request.get(v['CANVAS_URL']+x).status for x in urls}
    tests['crossSite']=p.request.get(v['CANVAS_URL']+'api/models',headers={'Origin':'https://example.invalid'}).status
    approval=[]
    def confirm(d):
        approval.append(dict(mentionsEdit='编辑' in d.message,mentionsGenerate='生成' in d.message,mentionsPrice='按量价' in d.message))
        d.accept()
    p.on('dialog',confirm)
    click(p,'reference-menu');click(p,'creative-context');p.fill('#creative-context','保留空间关系');p.locator('#context-form button').click()
    click(p,'image-inspector');p.locator('[data-region="0"]').click();p.fill('#region-intent','浅色');p.check('input[name="region-ref"][value="ref1"]');p.locator('#region-form button[type="submit"]').click()
    click(p,'panel');p.select_option('#model','seedream-4')
    ops=[]
    for i in range(2):
        with p.expect_request('**/api/jobs') as ev:click(p,'run')
        req=ev.value.post_data_json
        settle(p,4+i)
        ops.append(dict(op=req['operation'],target=bool(req['sourceId']),annotations=len(req['annotations']),images=len(req['imageAssets']),creative=req.get('creativeContext'),bindingCount=len(req.get('bindings',[])),refs=len(req['referenceIds'])))
        if i==0:
            p.reload();settle(p,4);shot(p,'next-round')
    checks={'http':tests,'dialogs':approval,'sequence':ops}
    doc=json.loads((E/'archive.json').read_bytes())
    checks['protectedTotal']=sum(x.get('locked',0) for x in doc['gateway']['rows'])
    checks['releaseProtected']=sum(x['protectedPixels'] for x in doc['release'].values())
    paths=sp.check_output(['git','ls-files'],cwd=ROOT,text=True).splitlines()

    sensitive=re.compile(rb'(?:sk-[A-Za-z0-9_-]{24,}|-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----|Bearer [A-Za-z0-9._-]{24,})')
    files=[(ROOT/f).read_bytes() for f in paths if not f.endswith('.png')]
    checks.update(tracked=len(paths),textFiles=len(files),secretPatternHits=sum(bool(sensitive.search(f)) for f in files),archiveMismatches=sum((ROOT/f).read_bytes()!=(D/f).read_bytes() for f in paths))
    checks['base']=sp.check_output(['git','rev-parse','HEAD'],cwd=ROOT,text=True).strip()
    checks['design']={f.name:dict(size=Image.open(f).size,sha256=hashlib.sha256(f.read_bytes()).hexdigest()) for f in (ROOT/'docs/design').glob('*.png')}
    print(checks);(E/'verification.json').write_text(json.dumps(checks,indent=2,ensure_ascii=False),encoding='utf8')
with server(True) as v,sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=v['CHROMIUM_PATH']);run(b,v);b.close()
