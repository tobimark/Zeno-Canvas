"""Full video job through a disposable vault, upstream double and real MP4 decoder."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright,expect
from browser_provider_admin import gateway, open_models, unlock, add_channel, prepare_grant, confirm, click, FIXTURE_KEYS
out=Path(os.environ.get('ZENO_RC_OUT','test-results/rc'))
out.mkdir(exist_ok=True,parents=True)
with TemporaryDirectory() as tmp, gateway(tmp,delay_ms=2300) as url, sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,executable_path=os.environ.get('CHROMIUM_PATH'))
    page=browser.new_page(viewport={'width':1280,'height':720})
    page.set_default_timeout(12000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.goto(url)
    open_models(page)
    unlock(page,True)
    channel=add_channel(page,'ark','Video Fixture',FIXTURE_KEYS[1],['seedance'])
    route=prepare_grant(page,channel,'create',['video.generate'],'Seedance',1,'0.5','0.5')
    confirm(page)
    page.keyboard.press('Escape')
    click(page,'animate')
    page.locator('[data-act=use-video]').click()
    expect(page.locator('#model')).to_have_value(route)
    page.locator('#prompt').fill('离线 MP4 测试图样')
    click(page,'request-preview')
    expect(page.locator('.json-view').first).to_contain_text('video.generate')
    page.keyboard.press('Escape')
    with page.expect_response(lambda r:r.url.endswith('/api/jobs') and r.status==202):
        click(page,'run')
    page.reload()
    expect(page.locator('.job-row')).to_contain_text('已完成',timeout=20000)
    expect(page.locator('.job-row')).to_contain_text('本地测试')
    page.get_by_role('button', name='查看媒体', exact=True).click()
    page.wait_for_function('()=>document.querySelector("video")?.videoWidth===320')
    page.locator('video').evaluate('v=>v.play()')
    page.wait_for_function('()=>document.querySelector("video").currentTime>0.1')
    page.screenshot(path=str(out/'video-fixture.png'))
    with page.expect_download() as downloaded:
        page.locator('[data-action=download]').click()
    assert downloaded.value.path().read_bytes()==Path('tests/fixture-silent.mp4').read_bytes()
    assert page.request.get(url+'/fixture-calls').json()==[{'type':'video','audio':False,'role':'first_frame'}]
    assert not errors,errors
    print('Seedance fixture grant, single submission, reload, MP4 playback and byte-identical download passed')
    browser.close()
