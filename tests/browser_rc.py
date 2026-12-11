"""Release scenarios, isolated temporary gateway and real Chrome. No outside traffic."""
from pathlib import Path
import base64, json, os, re, zipfile
from tempfile import TemporaryDirectory
from playwright.sync_api import sync_playwright, expect
from browser_provider_admin import gateway, click, open_local_media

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
    click(page,'project-menu')
    click(page,'new-project')
    page.set_viewport_size({'width':390,'height':844})
    click(page,'empty-examples')
    expect(page.locator('[data-scene=room]')).to_be_visible()
    expect(page.locator('#toast')).to_be_hidden()
    assert page.locator('.scene-grid span').evaluate_all('(hints) => hints.every(el => el.scrollWidth <= el.clientWidth + 1)')
    shot('examples-390')
    page.locator('[data-scene=room]').click()
    page.locator('[data-step="3"]').click()
    expect(page.locator('[data-case-action]')).to_be_enabled()
    assert page.locator('.case-reader').evaluate("el=>el.scrollWidth<=el.clientWidth+1")
    page.locator('[data-case-extra]').click()
    expect(page.locator('.scene-grid')).to_be_visible()
    page.keyboard.press('Escape')
    page.set_viewport_size({'width':1440,'height':900})
    for scene in ['room','market','poster']:
        click(page,'examples')
        expect(page.locator('#toast')).to_be_hidden()
        expect(page.locator('[data-scene]')).to_have_count(3)
        if scene=='room':shot('examples')
        page.locator('[data-scene='+scene+']').click()
        for i in range(4):
            page.locator(f'[data-step="{i}"]').click()
            expect(page.locator('[data-case-action]')).to_be_enabled()
            expect(page.locator('.case-stage [role=img]')).to_be_visible()
        if scene=='room':shot('room-delivery-sample')
        page.locator('[data-case-action]').click()
        expect(page.locator('#model')).to_have_value('mock')
        expect(page.locator('#example-guide')).to_contain_text('点击「局部编辑」')
        expect(page.locator('[data-obj=scene_art]')).to_be_visible()
        expect(page.locator('#save-state')).to_contain_text('本地保存')
        path=dl(scene+'.canvas.json',lambda:click(page,'export'))
        project=json.loads(path.read_text(encoding='utf-8'))
        assert project['settings']['scene']==scene
        assert project['jobs']==[]
        assert {o['id'] for o in project['objects'] if o['kind']=='image'}=={'scene_art','scene_ref','scene_draft','scene_proof'}
        assert project['settings']['workspace']['explicitRefs']==['scene_ref']
        if scene=='poster':
            click(page,'case-study')
            page.locator('[data-step="1"]').click()
            page.locator('[data-case-extra]').click()
            expect(page.locator('#expand-form')).to_be_visible()
            page.keyboard.press('Escape')
        click(page,'case-study')
        page.locator('[data-step="2"]').click()
        page.locator('[data-case-action]').click()
        page.locator(".request-brief + details > summary").click()
        req=json.loads(page.locator('.json-view').first.inner_text())
        assert req['sourceId']=='scene_art' and req['referenceIds']==['scene_ref']
        assert {a['role'] for a in req['annotations']}=={'edit','protect'}
        page.keyboard.press('Escape')
        page.locator('#project-input').set_input_files(str(path))
        expect(page.locator('#project-name')).to_contain_text(project['name'])
        page.wait_for_function("id => sessionStorage.getItem('zeno:active-project')!==id",arg=project['id'])
        page.reload()
        expect(page.locator('[data-obj=scene_art]')).to_be_visible()
        shot(scene)
        click(page,'run')
        expect(page.locator('.result-badge')).to_have_count(1)
        page.get_by_role('button',name='对照原图',exact=True).click()
        expect(page.locator('#compare-stats')).to_have_text(re.compile(r'^[1-9][\d,]* 个变化像素 · [1-9][\d,]* 个保护像素 · 0 个保护像素变化$'))
        stats=page.locator('#compare-stats').inner_text()
        print(scene,stats,flush=True)
        page.keyboard.press('Escape')
        click(page,'case-study')
        expect(page.locator('.case-reader figcaption')).to_contain_text('Mock')
        png=dl(scene+'-artwork.png',lambda:page.locator('[data-case-action]').click()).read_bytes()
        size=tuple(int.from_bytes(png[a:a+4],'big') for a in (16,20))
        assert size=={'room':(960,1120),'poster':(1280,580),'market':(1280,720)}[scene]
        # Sample the delivered photo/sculpture/screen against this actual Mock branch.
        delta=page.evaluate("""async ({scene,png})=>{
            const out=new Image();out.src='data:image/png;base64,'+png;await out.decode();
            const src=document.querySelector('.kind-image.selected .image-body > img');
            const make=()=>{const c=document.createElement('canvas');c.width=out.width;c.height=out.height;return c.getContext('2d')};
            const decoded=make(),ctx=make();
            decoded.drawImage(out,0,0);
            const [x,y]=scene==='room'?[430,760]:scene==='poster'?[310,240]:[1180,620];
            const sample=c=>Array.from(c.getImageData(x,y,16,16).data);
            if(scene==='room'){
                const sw=868*660/655;
                ctx.drawImage(src,(960-sw)/2,0,sw,660,46,300,868,655);
            }else if(scene==='poster')ctx.drawImage(src,67.2,371.2,825.6,729.6,0,0,655,580);
            else ctx.drawImage(src,0,0);
            const actual=sample(decoded);
            const delta=sample(ctx).map((v,i)=>Math.abs(v-actual[i]));
            return {max:Math.max(...delta),mean:delta.reduce((a,b)=>a+b)/delta.length};
        }""",{'scene':scene,'png':base64.b64encode(png).decode()})
        assert delta['max']<=1,(scene,delta)
        shot(scene+'-delivery')
        if scene=='market':
            page.locator('[data-case-extra]').click()
            expect(page.locator('dialog [data-id=strip] button')).to_have_count(24,timeout=20000)
            action('play')
            shot('market-timeline')
            action('close')
        else:
            page.locator('[data-step="2"]').click()
            page.locator('[data-case-extra]').click()
            expect(page.locator('.job-row')).to_contain_text('Mock',ignore_case=True)
            click(page,'panel')
        click(page,'dismiss-example-guide')
        expect(page.locator('#example-guide')).to_be_hidden()
        expect(page.locator('#save-state')).to_contain_text('本地保存')
        page.reload()
        expect(page.locator('.result-badge')).to_have_count(1)
        expect(page.locator('#example-guide')).to_be_hidden()
        if scene=='poster':
            click(page,'run')
            expect(page.locator('.result-badge')).to_have_count(2)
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
    # A previous single-image market project shared this ID without opting into a case or timeline.
    legacy=json.loads((out/'market.canvas.json').read_text(encoding='utf-8'))
    legacy['objects']=[o for o in legacy['objects'] if o['id']=='scene_art']
    legacy['objects'][0].pop('parent',None)
    legacy['settings'].pop('caseStudy')
    legacy['settings']['workspace']['explicitRefs']=[]
    legacy['name']='旧版晚风市集'
    page.locator('#project-input').set_input_files({'name':'legacy.canvas.json','mimeType':'application/json',
                                                    'buffer':json.dumps(legacy).encode()})
    expect(page.locator('#project-name')).to_have_text(legacy['name'])
    expect(page.locator('#example-guide')).to_be_visible()
    expect(page.locator('#example-guide [data-act=case-study]')).to_be_hidden()
    open_local_media(page)
    expect(page.locator('dialog [data-id=status]')).to_contain_text('按项目保存')
    expect(page.locator('dialog .zm-body')).not_to_have_attribute('inert','')
    expect(page.locator('dialog [data-id=strip] button')).to_have_count(0)
    action('close')
    for scene,frames in [('exit',16),('display',24)]:
        archive=Path('docs/release/1.0/examples')/(scene+'.canvas.json')
        page.locator('#project-input').set_input_files(str(archive))
        expect(page.locator('#project-name')).to_have_text(json.loads(archive.read_text(encoding='utf-8'))['name'])
        expect(page.locator('#example-guide')).to_be_hidden()
        open_local_media(page)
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
        open_local_media(page)
        expect(strip).to_have_count(frames)
        if scene=='display':expect(page.locator('[data-id=clips] button')).to_have_count(1)
        action('close')
        print(scene,'media, playback, export and reopen passed')
    assert not errors,errors
    browser.close()
