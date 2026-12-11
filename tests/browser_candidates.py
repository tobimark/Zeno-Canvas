"""Compare two managed model routes without live credentials or external calls."""
import os, json
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
from browser_provider_admin import gateway, open_models, unlock, add_channel, prepare_grant, confirm, click, FIXTURE_KEYS
out=Path(os.environ.get('ZENO_RC_OUT','test-results/rc'))
out.mkdir(exist_ok=True,parents=True)
with TemporaryDirectory() as tmp, gateway(tmp,delay_ms=1200) as url, sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'))
    page=browser.new_page(viewport={'width':1440,'height':900})
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(url)
    open_models(page)
    unlock(page,True)
    ch1=add_channel(page,'ark','方舟测试',FIXTURE_KEYS[1],['seedream'])
    ch2=add_channel(page,'openai','OpenAI 测试',FIXTURE_KEYS[2],['openai'])
    for channel,name in [(ch1,'Seedream'),(ch2,'GPT Image')]:
        prepare_grant(page,channel,'create',['image.edit'],name,3,'0.20','0.60')
        confirm(page)
    page.keyboard.press('Escape')
    page.locator('#explore-candidates').click()
    picks=page.locator('[data-candidate]')
    expect(picks).to_have_count(2)
    picks.first.select_option('2')
    picks.last.select_option('3')
    expect(page.locator('#batch-start')).to_be_disabled()
    picks.last.select_option('1')
    expect(page.locator('#batch-budget')).to_contain_text('CNY 0.4')
    expect(page.locator('#batch-budget')).to_contain_text('USD 0.2')
    page.screenshot(path=str(out/'candidates.png'))
    def reduce_gateway_limit(route):
        response=route.fetch()
        models=response.json()
        for model in models:
            if model.get('candidateLimits'):
                model['candidateLimits']['gatewayCalls']=2
        route.fulfill(response=response,json=models)
    page.route('**/api/models',reduce_gateway_limit)
    page.locator('#batch-start').click()
    expect(page.locator('#batch-budget')).to_contain_text('超过网关')
    assert not page.request.get(url+'/fixture-calls').json()
    page.unroute('**/api/models',reduce_gateway_limit)
    page.locator('#batch-start').click()
    try:
        expect(page.locator('.job-row .success')).to_have_count(3,timeout=30000)
    except AssertionError:
        print("Candidate status", page.locator('#batch-budget,#toast,.job-row,#job-progress').all_text_contents())
        print("Fixture calls", len(page.request.get(url+'/fixture-calls').json()), "Page errors", errors)
        raise
    expect(page.locator('.object-label').filter(has_text='Fixture')).to_have_count(3)
    expect(page.locator('#save-state')).to_contain_text('本地保存')
    with page.expect_download() as downloaded: click(page,'export')
    jobs=json.loads(downloaded.value.path().read_text('utf-8'))['jobs']
    assert len({j['batchId'] for j in jobs})==1
    assert len({j['request']['id'] for j in jobs})==3
    assert all(j['request']['sourceId']=='source' and j['evidence']=='fixture' for j in jobs)
    assert len(page.request.get(url+'/fixture-calls').json())==3
    page.locator('[data-batch-view]').first.click()
    expect(page.locator('.candidate-grid img')).to_have_count(3)
    page.screenshot(path=str(out/'candidates-result.png'))
    page.locator('[data-pick-candidate="1"]').click()
    expect(page.locator('.canvas-object.selected .object-label')).to_contain_text('方案 2')
    open_models(page)
    shared=add_channel(page,'ark','共享额度',FIXTURE_KEYS[0],['seedream-4','seedream'])
    prepare_grant(page,shared,'create',['image.edit'],'Seedream 4.0',3,'0.20','0.30',
                  additional_profiles=('Seedream 5.0 Flash',))
    confirm(page)
    page.keyboard.press('Escape')
    page.locator('#explore-candidates').click()
    shared_picks=page.locator('.batch-option').filter(has_text='共享额度').locator('select')
    expect(shared_picks).to_have_count(2)
    for picker in shared_picks.all():
        picker.select_option('1')
    expect(page.locator('#batch-start')).to_be_disabled()
    expect(page.locator('#batch-budget')).to_contain_text('共享授权')
    expect(page.locator('#batch-budget')).to_contain_text('CNY 0.3，本次需预留 CNY 0.4')
    expect(page.locator('#toast')).to_be_hidden()
    page.screenshot(path=str(out/'shared-budget.png'))
    assert len(page.request.get(url+'/fixture-calls').json())==3
    assert not errors,errors
    print('Three fixture requests completed. Shared and stale budgets blocked before admission. No real provider calls.')
    browser.close()
