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
    page.locator('#batch-start').click()
    expect(page.locator('.job-row .success')).to_have_count(3,timeout=30000)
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
    assert not errors,errors
    print('Two channels, three independent requests, original source, mixed currencies and job provenance passed')
    browser.close()
