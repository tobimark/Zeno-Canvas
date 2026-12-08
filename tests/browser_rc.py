"""Release scenarios, isolated temporary gateway and real Chrome. No outside traffic."""
from pathlib import Path
import json, os, zipfile
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
from browser_provider_admin import gateway, click

out=Path(os.environ.get("ZENO_RC_OUT","test-results/rc"))
out.mkdir(exist_ok=True,parents=True)
def shot(name):
    page.screenshot(path=str(out/(name+'.png')),animations='disabled')
def action(key):
    page.locator(f'dialog [data-action="{key}"]').click()
def dl(name,fn):
    with page.expect_download(timeout=60000) as downloaded:
        fn()
    path=out/name
    downloaded.value.save_as(path)
    assert path.stat().st_size>100
    return path

with TemporaryDirectory() as tmp, gateway(tmp) as url, sync_playwright() as pw:
    browser=pw.chromium.launch(headless=True,**({'executable_path':os.environ['CHROMIUM_PATH']} if os.environ.get('CHROMIUM_PATH') else {}))
    page=browser.new_page(viewport={'width':1440,'height':900},accept_downloads=True)
    page.set_default_timeout(10000)
    errors=[]
    page.on('pageerror',lambda e: errors.append(str(e)))
    page.on('console',lambda msg: print(msg.text[:240]) if msg.type=='error' else None)
    page.goto(url)
    expect(page.locator('[data-obj=source]')).to_be_visible()
    expect(page.locator('#save-state')).to_contain_text('本地保存')
    page.locator('[data-remove-ref="source"]').click()
    page.locator('#prompt').fill('保留当前输入')
    draft=dl('draft.json',lambda:click(page,'export'))
    assert json.loads(draft.read_text('utf-8'))['settings']['workspace']['prompt']=='保留当前输入'
    page.reload()
    expect(page.locator('#prompt')).to_have_value('保留当前输入')
    expect(page.locator('[data-remove-ref="source"]')).to_have_count(0)
    page.locator('[data-tool=stroke]').click()
    page.mouse.move(260,240)
    page.mouse.down()
    page.mouse.move(350,310,steps=12)
    page.mouse.up()
    click(page,'gallery')
    page.locator('[data-sketch]').click()
    expect(page.locator('#mode')).to_have_value('image.generate')
    click(page,'request-preview')
    page.locator(".request-brief + details > summary").click()
    req=json.loads(page.locator('.json-view').first.inner_text())
    assert len(req['referenceIds'])==1 and req['sourceId'] is None
    page.keyboard.press('Escape')
    print('draft, removal on reload and explicit sketch passed')
    for scene,frames in [('poster',1),('exit',16),('display',24)]:
        click(page,'examples')
        expect(page.locator('#toast')).to_be_hidden()
        if scene=='poster':shot('examples')
        page.locator('[data-scene='+scene+']').click()
        expect(page.locator('[data-obj=scene_art]')).to_be_visible()
        expect(page.locator('#save-state')).to_contain_text('本地保存')
        path=dl(scene+'.canvas.json',lambda:click(page,'export'))
        project=json.loads(path.read_text(encoding='utf-8'))
        assert project['settings']['scene']==scene and project['objects'][0]['src'].startswith('data:image/png;')
        page.locator('#project-input').set_input_files(str(path))
        expect(page.locator('#project-name')).to_contain_text(project['name'])
        page.wait_for_function("id => sessionStorage.getItem('zeno:active-project')!==id",arg=project['id'])
        page.reload()
        expect(page.locator('[data-obj=scene_art]')).to_be_visible()
        shot(scene)
        if scene=='poster':
            for n in (1,2):
                click(page,'run')
                expect(page.locator('.result-badge')).to_have_count(n)
                expect(page.locator('#save-state')).to_contain_text('本地保存')
            click(page,'image-inspector')
            page.locator('[data-tab=versions]').click()
            page.locator('[data-compare]').first.click()
            expect(page.locator('.compare-grid')).to_be_visible()
            shot('poster-compare')
            page.keyboard.press('Escape')
            dl('poster-edit.png',lambda:click(page,'download-image'))
            click(page,'gallery')
            page.locator('[data-use=star]').first.click()
            page.locator('.library-tools select').select_option('star')
            expect(page.locator('.library-grid article')).to_have_count(1)
            page.keyboard.press('Escape')
            expect(page.locator('#save-state')).to_contain_text('本地保存')
            page.reload()
            click(page,'gallery')
            expect(page.locator('.library-grid [aria-pressed=true]')).to_have_count(1)
            shot('gallery')
            page.keyboard.press('Escape')
            print('poster revisions, export, compare, favorites and reload passed')
            continue
        click(page,'media')
        strip=page.locator('dialog [data-id=strip] button')
        expect(strip).to_have_count(frames,timeout=20000)
        action('play')
        before=page.locator('[data-id=counter]').inner_text()
        page.wait_for_function("x=>document.querySelector('[data-id=counter]').textContent!==x",arg=before)
        action('play')
        shot(scene+'-motion')
        for fmt in (['zip','gif'] if scene=='exit' else ['webm']):
            page.locator('[data-id=format]').select_option(fmt)
            file=dl(scene+'.'+fmt,lambda:action('export'))
            if fmt=='zip':
                with zipfile.ZipFile(file) as z:
                    assert len(z.namelist())==frames and not z.testzip()
            elif fmt=='gif':
                assert file.read_bytes().startswith(b'GIF8')
                page.locator('[data-id=files]').set_input_files(str(file))
                expect(strip).to_have_count(frames+1)
                action('split')
                expect(strip).to_have_count(frames*2)
                frames*=2
            else:
                page.locator('[data-id=files]').set_input_files(str(file))
                page.wait_for_function("()=>document.querySelector('video').videoWidth===1280")
                shot('video')
        dl(scene+'.zenomedia',lambda:action('backup'))
        action('close')
        active=page.evaluate("sessionStorage.getItem('zeno:active-project')")
        combined=dl(scene+'.zeno',lambda:click(page,'export'))
        assert combined.read_bytes().startswith(b'ZENO-BUNDLE/1')
        page.locator('#project-input').set_input_files(str(combined))
        page.wait_for_function("id=>sessionStorage.getItem('zeno:active-project')!==id",arg=active)
        page.reload()
        click(page,'media')
        expect(strip).to_have_count(frames)
        if scene=='display':expect(page.locator('[data-id=clips] button')).to_have_count(1)
        action('close')
        print(scene,'media, playback, export and reopen passed')
    assert not errors,errors
    browser.close()
