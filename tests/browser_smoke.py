"""Optional real localhost E2E smoke test. Install playwright & browser separately.
Run: npm start (one terminal), python tests/browser_smoke.py (another terminal).
Requires actual URL navigation, unlike the restricted review environment's in-memory harness.
"""
import json, os
from playwright.sync_api import sync_playwright
url=os.environ.get('CANVAS_URL','http://127.0.0.1:4173/')
with sync_playwright() as p:
    launch={'headless':True}
    if os.environ.get('CHROMIUM_PATH'):launch['executable_path']=os.environ['CHROMIUM_PATH']
    browser=p.chromium.launch(**launch)
    page=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(url);page.wait_for_selector('[data-obj="source"]');page.wait_for_timeout(350)
    assert page.locator('.canvas-object').count()==9
    page.locator('[data-act="edit-image"]').click();page.locator('[data-anno="rect"]').click()
    r=page.locator('[data-obj="source"]').bounding_box()
    page.mouse.move(r['x']+r['width']*.3,r['y']+r['height']*.48);page.mouse.down();page.mouse.move(r['x']+r['width']*.85,r['y']+r['height']*.76,steps=8);page.mouse.up()
    page.locator('[data-act="request-preview"]').click()
    page.locator(".request-brief + details > summary").click()
    req=json.loads(page.locator('.json-view').first.inner_text());assert req['operation']=='image.edit' and len(req['annotations'])==2
    with page.expect_download() as mask:page.locator('[data-act="download-mask"]').click()
    assert mask.value.suggested_filename.endswith('.png')
    page.locator('.modal-head [data-act="close-modal"]').click()
    page.locator('[data-act="run"]').click();page.wait_for_selector('.result-badge',timeout=8000)
    page.locator('[data-act="undo"]').click();assert page.locator('.result-badge').count()==0
    page.locator('[data-act="redo"]').click();assert page.locator('.result-badge').count()==1
    page.locator("#save-state").get_by_text("本地保存").wait_for()
    page.reload();page.wait_for_selector('.result-badge',timeout=5000)
    page.locator('#mode').select_option('diagram');page.locator('#prompt').fill('将当前需求转换成流程图');page.locator('[data-act="run"]').click();page.wait_for_selector('.kind-rect',timeout=8000)
    assert page.locator('.kind-rect').count()==3
    page.locator('#mode').select_option('text.generate');page.locator('#prompt').fill('取消测试');page.locator('[data-act="run"]').click();page.wait_for_timeout(100);page.locator('[data-act="run"]').click();page.wait_for_selector('#toast');page.wait_for_timeout(350)
    page.locator('[data-act="panel"]').click();page.locator('[data-tab="jobs"]').click();assert page.locator('.job-status.cancelled').count()==1
    assert not errors,errors
    print('Real localhost browser smoke checks passed.')
    browser.close()
