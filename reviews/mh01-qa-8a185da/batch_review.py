"""Independent Chrome checks, local injected fixture only. Run at candidate root."""
import json, os, sys, time
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
sys.path.insert(0,str(Path.cwd()/'tests'))
from browser_provider_admin import (gateway,open_models,unlock,add_channel,FIXTURE_KEYS,
    prepare_grant,confirm,mh,call_log,no_secret,scan_storage)
OUT=Path(__file__).resolve().parent/'evidence'/'batch'
OUT.mkdir(exist_ok=True,parents=True)
Path('test-results').mkdir(exist_ok=True)
def observe(browser,folder,url,w,h):
    p=browser.new_page(viewport={'width':w,'height':h})
    p.set_default_timeout(12000)
    posts=[];reads=[];errors=[];outside=[]
    def request(r):
        if not r.url.startswith((url+'/', 'blob:', 'data:')):outside.append(True)
        if r.url==url+'/api/admin/runs' and r.method=='POST':posts.append(r.post_data_json['runId'])
        if r.url.startswith(url+'/api/admin/runs/') and r.method=='GET':reads.append(True)
    p.on('request',request)
    p.on('pageerror',lambda e:errors.append(type(e).__name__))
    evidence={'width':w,'height':h,'chrome':browser.version}
    def save():
        (OUT/f'case-{w}.json').write_text(json.dumps(evidence,ensure_ascii=False,indent=2)+'\n',encoding='utf8')
    def snap(label):
        no_secret(p.locator('body').inner_text())
        assert not any(e.input_value() for e in p.locator('input[type=password]').all())
        p.screenshot(path=str(OUT/f'{label}-{w}.png'),animations='disabled')
    def rows():
        jobs=sorted([json.loads(f.read_bytes()) for f in folder.glob('req_*.json')],key=lambda j:j['sequence'])
        return [dict(channel=j['routeSnapshot']['channelLabel'],sequence=j['sequence'],case=j['caseId'],
             status=j['status'],micros=j['reserveMicros'],actual=j['billing']['actual']) for j in jobs]
    def until(fn,seconds=14):
        deadline=time.monotonic()+seconds
        while not fn():
            if time.monotonic()>deadline: raise TimeoutError('No expected observation')
            p.wait_for_timeout(40)
    def settled():
        return all(json.loads(f.read_bytes())['status']!='running' for f in folder.glob('run_*.json'))
    def check_idle():
        expect(p.locator('#provider-settings')).not_to_have_attribute('aria-busy','true')
    def grant(channel,n):
        b=prepare_grant(p,channel,'test',['gen-v1','edit-v1'],'Seedream 5.0 Flash',n,'0.20',f'{n*.2:.2f}')
        confirm(p)
        return b
    def account():
        return [item['account'] for item in call_log(p,url)]
    def ui():
        return dict(stopButtons=p.locator('[data-mh=stop]:visible').count(),
          activeChannel=p.locator('.mh-channel[aria-current=true] strong').inner_text(),
          historyButtons=p.locator('[data-mh=open-run]').count(),
          startEnabled=p.locator('[data-mh-form=run] button:enabled').count()>0,
          grants=p.locator('.mh-grants article p:not(.mh-budget-details p)').all_inner_texts())
    assert p.goto(url).headers['x-zeno-fixture']=='1'
    open_models(p);unlock(p,True)
    a=add_channel(p,'ark','Alpha-A',FIXTURE_KEYS[0],['seedream'])
    b=add_channel(p,'ark','Beta-B',FIXTURE_KEYS[1],['seedream'])
    B=grant(b,2)
    A=grant(a,5)
    mh(p,'channel',b)
    mh(p,'budget',B)
    runform=p.locator('[data-mh-form=run]')
    start=p.get_by_role('button',name='启动测试',exact=True)
    evidence['channelChange']={'authorizationChannelIsB':p.locator('select[name=channel]').input_value()==b,
        'before':ui(),'batchFormText':runform.inner_text() if runform.count() else None}
    if runform.count() and start.is_enabled():
        runform.scroll_into_view_if_needed()
        snap('channel-change')
        binding=runform.locator('input:checked').get_attribute('value').split('/')[0]
        evidence['channelChange']['boundTo']={A:'Alpha-A',B:'Beta-B'}[binding]
        start.click()
        until(lambda:len(rows())==1 and settled())
        expect(p.locator('#mh-run-report')).to_contain_text('批次完成')
        evidence['channelChange'].update(accounts=account(),ledger=rows(),after=ui())
        p.locator('#mh-run-report').scroll_into_view_if_needed()
        snap('channel-result')
        save()
    # Open a completed report while the next run is still in flight.
    mh(p,'channel',a);mh(p,'tab','grants')
    def configure():
        card=p.locator('.mh-grants article').filter(has_text='Alpha-A')
        card.locator('[data-mh=test]').click()
        check_idle()
        runform.locator('input[value$="edit-v1"]').check()
    configure()
    old=p.locator('[data-mh=open-run]').first.get_attribute('data-id')
    start.click()
    expect(p.locator('[data-mh=stop]')).to_be_visible()
    until(lambda:len(account())==2)
    evidence['whileRunning']={'before':ui(),'ledgerAtStart':rows()}
    mh(p,'open-run',old)
    evidence['whileRunning']['afterOpeningOld']=ui()
    evidence['whileRunning']['stillRunning']=not settled()
    p.locator('#mh-run-report').scroll_into_view_if_needed()
    snap('old-report')
    until(settled)
    p.wait_for_timeout(700)
    evidence['whileRunning'].update(ledgerAfter=rows(),afterCompletion=ui())
    save()
    # A new dialog fetches current totals. Lose only the POST response, no restart.
    p.keyboard.press('Escape');open_models(p)
    mh(p,'channel',a);mh(p,'tab','grants')
    configure()
    lost=[]
    def lose(route):
        reply=route.fetch()
        lost.append(reply.status)
        route.abort()
    before=len(rows());priorReads=len(reads);priorPosts=len(posts)
    p.route('**/api/admin/runs',lose,times=1)
    start.click()
    until(lambda:lost and len(rows())>before)
    check_idle()
    evidence['lostStartReply']={'acceptedHttp':lost,'beforeNewCalls':before,'firstObserved':rows()[before:],
        'message':p.locator('.mh-message').inner_text(),'initialUi':ui()}
    runform.scroll_into_view_if_needed()
    snap('lost-start')
    until(settled)
    p.wait_for_timeout(750)
    evidence['lostStartReply'].update(onlyOneStart=len(posts)-priorPosts==1,automaticStatusReads=len(reads)-priorReads,
        after=rows()[before:],accounts=account()[before:],afterUi=ui())
    snap('lost-after')
    save()
    # Retry the same plan using the original visible control. Count any extra execution.
    if start.is_enabled():
        start.click();check_idle()
        p.wait_for_timeout(650)
        evidence['retry']={'sameRunId':posts[-1]==posts[-2],'ui':ui(),'totalCalls':len(account()),
            'totalLedgerEntries':len(rows()),'report':p.locator('#mh-run-report h4').all_inner_texts()}
        p.locator('#mh-run-report').scroll_into_view_if_needed()
        snap('retry')
    p.keyboard.press('Escape');open_models(p);mh(p,'tab','grants')
    evidence['freshView']=dict(ui=ui(),calls=len(account()),ledger=rows())
    snap('reopened')
    mh(p,'channel',b);mh(p,'tab','grants')
    p.locator('.mh-grants article').filter(has_text='Beta-B').locator('[data-mh=test]').click()
    check_idle()
    assert runform.locator('input:checked').get_attribute('value').split('/')[0]==B
    beforeControl=len(rows())
    start.click()
    until(lambda:len(rows())>beforeControl and settled())
    expect(p.locator('#mh-run-report')).to_contain_text('批次完成')
    evidence['explicitBControl']={'ui':ui(),'newCalls':account()[beforeControl:],'newJobs':rows()[beforeControl:]}
    p.locator('#mh-run-report').scroll_into_view_if_needed()
    snap('control-b')
    scan_storage(p)
    for f in folder.iterdir():
        if f.is_file():no_secret(f.read_bytes().decode('latin-1'))
    evidence.update(pageErrors=errors,offsiteRequests=len(outside))
    save()
    assert not errors and not outside
    p.close()
with sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.getenv('CHROMIUM_PATH'))
    for width,height in [(1280,720),(1440,900)]:
        with TemporaryDirectory(dir='test-results') as folder,gateway(folder,delay_ms=2300) as url:
            observe(browser,Path(folder),url,width,height)
            print(width,'observations recorded',flush=True)
    browser.close()
