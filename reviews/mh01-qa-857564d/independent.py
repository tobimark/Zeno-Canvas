"""Independent browser cases for 857564d. Run at an isolated repository root."""
import ast, json, os, socket, subprocess, time, sys
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.request import build_opener, ProxyHandler
from playwright.sync_api import sync_playwright,expect
# Import shared page helpers only. Do not execute the stock acceptance scenario.
src=Path('tests/browser_provider_admin.py')
tree=ast.parse(src.read_text(encoding='utf-8'))
tree.body=[s for s in tree.body if isinstance(s,(ast.Import,ast.ImportFrom,ast.FunctionDef)) or
           isinstance(s,ast.Assign) and s.targets[0].id in ('PASSWORD','FIXTURE_KEYS')]
exec(compile(tree,str(src),'exec'))
repeat='--repeat' in sys.argv
OUT=Path(__file__).resolve().parent/'evidence'
if repeat: OUT=OUT/'repeat'
OUT.mkdir(exist_ok=True)
result={'mode':'injected mock only','errors':[], 'nonLocalRequests':0}
def persist():
    (OUT/'independent.json').write_text(json.dumps(result,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
def counts(folder):
    rows=[json.loads(f.read_bytes()) for f in folder.glob('req_*.json')]
    return [dict(channel=j['routeSnapshot']['channelLabel'],status=j['status'],micros=j['reserveMicros'],
                 actual=j['billing']['actual'],purpose=j['purpose']) for j in sorted(rows,key=lambda j:j['createdAt'])]
def scan(raw):
    if isinstance(raw,str):raw=raw.encode()
    return sum(s.encode() in raw for s in [PASSWORD,*FIXTURE_KEYS])
def check(p):
    expect(p.locator('#provider-settings')).not_to_have_attribute('aria-busy','true')
def capture(p,name):
    assert not scan(p.locator('body').inner_text())
    assert all(not x.input_value() for x in p.locator('input[type=password]').all())
    p.screenshot(path=str(OUT/(name+'.png')),animations='disabled')
def exercise(b,folder):
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    url=f'http://127.0.0.1:{port}'
    def start():
        s=subprocess.Popen(['node','tests/fixture-server.mjs','--provider-admin'],
            env={**os.environ,'PORT':str(port),'ZENO_FIXTURE_DIRECTORY':str(folder)},stdout=subprocess.PIPE,stderr=subprocess.PIPE)
        for _ in range(60):
            assert s.poll() is None
            try:
                with build_opener(ProxyHandler({})).open(url+'/api/models',timeout=1) as r:
                    assert r.headers.get('x-zeno-fixture')=='1'
                return s
            except OSError:time.sleep(.12)
        s.terminate()
        raise TimeoutError()
    def halt(s):
        s.terminate()
        stdout,stderr=s.communicate(timeout=10)
        result['gatewayLogHits']=result.get('gatewayLogHits',0)+scan(stdout+stderr)
    proc=start()
    p=b.new_page(viewport={'width':1280,'height':720},accept_downloads=True)
    p.set_default_timeout(10000)
    p.on('pageerror',lambda e:result['errors'].append(type(e).__name__))
    p.on('request',lambda r:result.update(nonLocalRequests=result['nonLocalRequests']+1) if not r.url.startswith((url+'/', 'blob:', 'data:')) else None)
    logs=[]; responses=[]
    p.on('console',lambda msg:logs.append(scan(msg.text)))
    p.on('response', lambda r:responses.append(r) if r.url.startswith(url+'/api/') else None)
    def audit():
        hits=skipped=0
        for r in responses:
            try: hits+=scan(r.body())
            except Exception: skipped+=1
        result.setdefault('responseScans',[]).append(dict(seen=len(responses),hits=hits,unreadable=skipped))
        responses.clear()
        result['consoleHits']=sum(logs)
        result['diskHits']=sum(scan(f.read_bytes()) for f in folder.glob('*') if f.is_file())
        persist()
    try:
        p.goto(url)
        expect(p.locator('[data-obj=source]')).to_be_visible()
        open_models(p);unlock(p,True)
        a=add_channel(p,'ark','QA-A',FIXTURE_KEYS[0],['seedream'])
        c=add_channel(p,'ark','QA-B',FIXTURE_KEYS[1],['seedream'])
        d=add_channel(p,'openai','QA-C',FIXTURE_KEYS[2],['openai-text'])
        p.locator('.mh-manual summary').click()
        p.get_by_label('上游型号').fill('qa-candidate-local')
        mh(p,'models')
        result['manualEntry']={'probeEnabledWhileTyping':True,'valueAfterProbe':p.locator('[name=upstream]').input_value(),
             'message':p.locator('.mh-probe').inner_text().split(' · ')[0][-12:]}
        for channel in [a,c]:
            binding=prepare_grant(p,channel,'create',['image.edit'],'Seedream 5.0 Flash',3,'0.20','0.60')
            if repeat and channel==a:
                mh(p,'channel',c);mh(p,'budget')
                result['grantNavigation']={'clicked':'QA-B','displayed':p.locator('.mh-card p.muted').first.inner_text(),
                  'confirmEnabled':p.locator('[data-mh=confirm-grant]').is_enabled()}
                capture(p,'grant-context')
                mh(p,'channel',a);mh(p,'budget')
            confirm(p)
            if channel==a: A=binding
            else:B=binding
        mh(p,'channel',a);mh(p,'default',A)
        p.keyboard.press('Escape')
        p.locator('#model').select_option(A)
        p.locator('#prompt').fill('A 渠道已确认的编辑')
        click(p,'request-preview')
        plan=json.loads(p.locator('.json-view').first.inner_text())
        assert plan['target']['channelLabel']=='QA-A'
        capture(p,'race-preview')
        p.keyboard.press('Escape')
        pending=[]
        p.route('**/api/models',lambda r:pending.append(r),times=1)
        click(p,'run')
        for _ in range(40):
            if pending:break
            p.wait_for_timeout(30)
        assert pending and not call_log(p,url)
        p.locator('#model').select_option(B)
        p.locator('#prompt').fill('B 渠道下一条尚未执行的草稿')
        capture(p,'race-waiting')
        with p.expect_request(lambda r:r.method=='POST' and r.url==url+'/api/jobs') as submitted:
            pending[0].continue_()
        body=submitted.value.post_data_json
        edit=p.locator('.object-label').get_by_text('编辑版本',exact=True)
        expect(edit).to_be_visible(timeout=20000)
        expect(p.locator('#save-state')).to_have_text('本地保存')
        result['preflight']={'preview':plan['target']['channelLabel'],'click':'QA-A','nextSelection':'QA-B',
            'postBinding':{A:'QA-A',B:'QA-B'}[body['model']],'sentNextDraft':body['prompt'].startswith('B '),
            'mockAccounts':[r['account'] for r in call_log(p,url)],'ledger':counts(folder)}
        with p.expect_download() as downloaded: click(p,'export')
        raw=Path(downloaded.value.path()).read_bytes()
        result['export']={'jsonBytes':len(raw),'secretHits':scan(raw),'authorityNames':[k for k in ['grantId','credentialRef','providerSession','writeOnlyKey','apiKey','password'] if ('"'+k+'"').encode() in raw]}
        open_models(p);mh(p,'tab','usage');mh(p,'job');capture(p,'race-ledger')
        audit()
        # Launch two steps and terminate only our own gateway after its first admission.
        prepare_grant(p,a,'test',['gen-v1','edit-v1'],'Seedream 5.0 Flash',2,'0.20','0.40')
        confirm(p)
        p.locator('input[name=step][value$="edit-v1"]').check()
        p.get_by_role('button',name='启动测试').click()
        for _ in range(80):
            if len(call_log(p,url))==2:break
            p.wait_for_timeout(30)
        result['beforeKill']=counts(folder)
        assert result['beforeKill'][-1]['status']=='running'
        halt(proc);audit();proc=start()
        p.reload()
        expect(edit).to_be_visible()
        open_models(p)
        expect(p.get_by_role('button',name='解锁',exact=True)).to_be_visible()
        unlock(p)
        expect(p.locator('.mh-sidebar .mh-channel[data-mh=channel]')).to_have_count(3)
        expect(p.locator('.mh-binding')).to_contain_text('新项目默认')
        mh(p,'tab','grants')
        expect(p.locator('.mh-grants')).to_contain_text('占用 1/2 次')
        mh(p,'open-run')
        expect(p.locator('#mh-run-report')).to_contain_text('网关重启')
        expect(p.locator('#mh-run-report')).to_contain_text('未执行')
        p.locator('#mh-run-report').scroll_into_view_if_needed()
        capture(p,'restart')
        p.wait_for_timeout(2300)
        result['coldRestart']={'sameOrigin':True,'reunlock':True,'channels':3,'defaultA':True,
          'priorResultVisible':True,'ledger':counts(folder),'newExecutions':len(call_log(p,url)),
          'report':p.locator('#mh-run-report').inner_text()}
        audit()
        # Discarded changes and destructive operations are confined to synthetic channels.
        mh(p,'channel',a)
        p.get_by_label('渠道名称').fill('QA-A draft')
        p.once('dialog',lambda dialog:dialog.accept() if dialog.message.startswith('放弃此渠道') else dialog.dismiss())
        mh(p,'new-channel','ark')
        p.get_by_label('渠道名称').fill('QA-unsaved')
        choice=p.locator('[data-mh=default][data-id=mock]')
        result['dirtyDefault']={'actionEnabled':choice.is_enabled()}
        if choice.is_enabled():
            mh(p,'default','mock')
            result['dirtyDefault'].update(draftRetained=p.locator('[name=label]').count()>0 and p.locator('[name=label]').input_value()=='QA-unsaved')
        audit()
        p.reload();open_models(p);unlock(p)
        mh(p,'channel',c)
        p.locator('input[name=enabled]').uncheck()
        p.get_by_role('button',name='保存渠道',exact=True).click()
        expect(p.locator('.mh-sidebar')).to_contain_text('已停用')
        mh(p,'tab','grants')
        expect(p.locator('.mh-grants')).to_contain_text('已撤销')
        mh(p,'channel',c)
        p.once('dialog',lambda dialog:dialog.accept() if dialog.message.startswith('清除此渠道') else dialog.dismiss())
        mh(p,'clear')
        expect(p.locator('.mh-inline').first).to_contain_text('尚未保存 Key')
        p.once('dialog',lambda dialog:dialog.accept() if dialog.message.startswith('删除「QA-B') else dialog.dismiss())
        mh(p,'delete')
        expect(p.locator('.mh-sidebar')).not_to_contain_text('QA-B')
        mh(p,'tab','usage')
        expect(p.locator('.mh-usage-list')).to_contain_text('QA-B')
        p.keyboard.press('Escape')
        expect(p.locator('#model option:checked')).to_have_text('原渠道不可用')
        click(p,'run')
        p.wait_for_timeout(600)
        result['lifecycle']={'disabled':True,'revoked':True,'cleared':True,'deleted':True,'oldJobVisible':True,
          'missingSelection':p.locator('#model option:checked').inner_text(),'newExecutions':len(call_log(p,url))}
        audit()
        p.locator('#image-input').set_input_files('local-data/live-acceptance/ceramic-cup.png')
        expect(p.locator('.kind-image')).to_have_count(5)
        for _ in range(3):
            p.keyboard.press('Control+a');p.keyboard.press('Control+d')
        expect(p.locator('#save-state')).to_have_text('本地保存',timeout=20000)
        with p.expect_download() as downloaded: click(p,'export')
        package=Path(downloaded.value.path()).read_bytes()
        magic=b'ZENO-PROJECT/1\n'
        assert package.startswith(magic)
        pos=len(magic)+4
        manifest=package[pos:pos+int.from_bytes(package[len(magic):pos],'big')]
        result['package']={'bytes':len(package),'secretHits':scan(package),'hasJob':bool(json.loads(manifest)['project']['jobs']),
          'authorityNames':[k for k in ['grantId','credentialRef','providerSession','writeOnlyKey','apiKey','password'] if ('"'+k+'"').encode() in manifest]}
        audit()
    finally:
        if proc.poll() is None:halt(proc)
        p.close();persist()
Path('test-results').mkdir(exist_ok=True)
with TemporaryDirectory(dir='test-results') as tmp,sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH'))
    result['chrome']=browser.version
    exercise(browser,Path(tmp).resolve())
    browser.close()
