"""Independent A11/A12 combined workflow, only on the built-in injected local gateway."""
import hashlib,json,os,sys
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
sys.path.insert(0,str(Path.cwd()/'tests'))
from browser_mh01_remediation import import_edit_project,ledger
from browser_provider_admin import (gateway,open_models,unlock,add_channel,FIXTURE_KEYS,
    prepare_grant,confirm,mh,click,call_log,no_secret,scan_storage)
OUT=Path(__file__).resolve().parent/'evidence'/'canvas'
OUT.mkdir(exist_ok=True,parents=True)
Path('test-results').mkdir(exist_ok=True)
def run(browser,folder,url):
    p=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True)
    p.set_default_timeout(12000)
    seen=[];errors=[];outside=[]
    def intercept(req):
        if req.url==url+'/api/jobs' and req.method=='POST':seen.append(req.post_data_json)
        if not req.url.startswith((url+'/', 'blob:', 'data:')):outside.append(True)
    p.on('request',intercept)
    p.on('pageerror',lambda e: errors.append(type(e).__name__))
    assert p.goto(url).headers['x-zeno-fixture']=='1'
    expect(p.locator('[data-obj=source]')).to_be_visible()
    import_edit_project(p)
    open_models(p);unlock(p,True)
    chA=add_channel(p,'ark','Canvas-A',FIXTURE_KEYS[0],['seedream'])
    chB=add_channel(p,'ark','Canvas-B',FIXTURE_KEYS[1],['seedream'])
    add_channel(p,'openai','Canvas-C',FIXTURE_KEYS[2],['openai-text'])
    C=p.locator('.mh-binding [data-mh=default]').get_attribute('data-id')
    A=prepare_grant(p,chA,'create',['image.edit'],'Seedream 5.0 Flash',1,'0.20','0.20')
    confirm(p)
    B=prepare_grant(p,chB,'create',['image.edit'],'Seedream 5.0 Flash',1,'0.20','0.20')
    confirm(p);p.keyboard.press('Escape')
    def snap(name):
        no_secret(p.locator('body').inner_text())
        p.screenshot(path=str(OUT/(name+'.png')),animations='disabled')
    def preview(model,checkMask=False):
        p.locator('#model').select_option(model)
        click(p,'request-preview')
        dlg=p.get_by_role('dialog',name='请求预览')
        plan=json.loads(dlg.locator('.json-view').first.inner_text())
        if model==C:
            expect(dlg.locator('.request-error')).to_contain_text('请选择模型支持的任务类型')
            snap('incompatible')
        if checkMask:
            with p.expect_download() as downloaded: click(p,'download-mask')
            plan['maskDigest']=hashlib.sha256(Path(downloaded.value.path()).read_bytes()).hexdigest()
        p.keyboard.press('Escape')
        return plan
    baseline=preview(A,True)
    other=preview(C)
    back=preview(A,True)
    props=['prompt','sourceId','operation','annotations','referenceIds']
    assert all(baseline[k]==other[k]==back[k] for k in props)
    assert baseline['maskDigest']==back['maskDigest']
    assert len(baseline['referenceIds'])==2 and baseline['annotations'][1]['role']=='protect'
    assert not call_log(p,url)
    def export():
        with p.expect_download() as downloaded: click(p,'export')
        raw=Path(downloaded.value.path()).read_text(encoding='utf8')
        no_secret(raw)
        assert not any('"'+key+'"' in raw for key in ['grantId','credentialRef','providerSession','writeOnlyKey','apiKey','password'])
        return json.loads(raw)
    def sourcehash(doc):
        obj=next(o for o in doc['objects'] if o['id']=='source')
        return hashlib.sha256(obj['src'].encode()).hexdigest()
    initial=sourcehash(export())
    results=[]
    for i,model in enumerate([A,B]):
        if i:
            p.locator('#prompt').fill('延续上一次选区并改为暖色')
            p.locator('#model').select_option(B)
        click(p,'run')
        expect(p.locator('.kind-image')).to_have_count(6+i,timeout=20000)
        expect(p.locator('#save-state')).to_have_text('本地保存')
        doc=export()
        assert len(doc['jobs'])==i+1 and sourcehash(doc)==initial
        job=doc['jobs'][-1]
        assert seen[-1]['model']==model and job['request']['model']==model
        assert job['status']=='success'
        if i==0:assert all(seen[0][k]==baseline[k] for k in props)
        if i:assert job['request']['sourceId']==doc['jobs'][0]['resultId']
        click(p,'image-inspector')
        p.locator('[data-tab="versions"]').click()
        p.locator('[data-compare="'+job['resultId']+'"]').click()
        stats=p.locator('#compare-stats')
        expect(stats).to_contain_text('0 个保护像素变化')
        snap('compare-'+str(i+1))
        results.append(dict(channel=job['request']['target']['channelLabel'],stats=stats.inner_text(),
            imageCount=len(seen[-1]['imageAssets']),referenceCount=len(seen[-1]['referenceIds']),
            fromPriorResult=bool(i),reservedMicros=ledger(folder)[-1]['reserveMicros']))
        if i:
            p.locator('[data-compare-view=revise]').click()
            expect(p.locator('#viewport')).to_have_attribute('data-tool','annotate')
            snap('revise')
        p.keyboard.press('Escape')
    assert [r['account'] for r in call_log(p,url)]==[0,1]
    open_models(p);mh(p,'channel',chB)
    p.once('dialog',lambda dialog:dialog.accept() if dialog.message.startswith('删除「Canvas-B') else dialog.dismiss())
    mh(p,'delete')
    expect(p.locator('.mh-sidebar')).not_to_contain_text('Canvas-B')
    p.keyboard.press('Escape')
    p.reload()
    expect(p.locator('.kind-image')).to_have_count(7)
    open_models(p);unlock(p);mh(p,'tab','usage')
    expect(p.locator('.mh-usage-list')).to_contain_text('Canvas-B')
    p.keyboard.press('Escape')
    expect(p.locator('#model option:checked')).to_have_text('原渠道不可用')
    click(p,'run')
    expect(p.locator('#toast')).to_contain_text('原渠道不可用')
    snap('deleted')
    scan_storage(p)
    assert len(call_log(p,url))==len(seen)==len(ledger(folder))==2
    assert not outside and not errors
    summary=dict(chrome=browser.version,sourceReferenceStable=True,maskSHA256=baseline['maskDigest'],
        maskUnchanged=True,incompatiblePreserved=props,steps=results,accountSequence=[r['account'] for r in call_log(p,url)],
        priorResultRestored=True,deletedSelectionBlocked=True,additionalPosts=len(seen)-2,
        offsiteRequests=len(outside),pageErrors=errors)
    (OUT/'continuous.json').write_text(json.dumps(summary,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    p.close()
with sync_playwright() as pw,TemporaryDirectory(dir='test-results') as folder,gateway(folder) as url:
    browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH'))
    run(browser,Path(folder),url)
    browser.close()
