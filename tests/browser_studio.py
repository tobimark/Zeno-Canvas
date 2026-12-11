"""Exercise native pickers, canvas gestures and locally hosted fonts in Chromium."""
from pathlib import Path
from tempfile import TemporaryDirectory
import os
from playwright.sync_api import sync_playwright, expect
from browser_provider_admin import gateway, click, open_local_media

out = Path(os.environ.get("ZENO_STUDIO_OUT", "test-results/studio"))
out.mkdir(exist_ok=True, parents=True)

with TemporaryDirectory() as tmp, gateway(tmp) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(headless=True, executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page(viewport={"width":1440, "height":900})
    page.set_default_timeout(5000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    expect(page.locator("#save-state")).to_have_text("本地保存")
    page.evaluate("document.fonts.ready")
    def shot(name):
        page.wait_for_timeout(200)
        page.screenshot(path=str(out / (name+".png")), animations="disabled")
    shot("canvas")
    media_button = page.get_by_role("button", name="动画与视频", exact=True)
    gallery_button = page.get_by_role("button", name="素材库", exact=True)
    expect(media_button).to_be_disabled()
    assert float(media_button.evaluate("el=>getComputedStyle(el).opacity")) < float(
        gallery_button.evaluate("el=>getComputedStyle(el).opacity")
    )
    box = media_button.bounding_box()
    for x in (box["x"]+15, box["x"]+box["width"]-15):
        page.mouse.click(x, box["y"]+box["height"]/2)
    media_button.evaluate("el=>el.querySelector('span').click()")
    expect(page.locator("dialog.zeno-media")).to_have_count(0)
    gallery_button.focus()
    page.keyboard.press("Tab")
    expect(page.get_by_role("button", name="模型", exact=True)).to_be_focused()
    shot("disabled-media")
    session = page.context.new_cdp_session(page)
    session.send("DOM.enable")
    session.send("CSS.enable")
    root = session.send("DOM.getDocument")["root"]["nodeId"]
    for sel in [".brand strong","#project-name"]:
        node = session.send("DOM.querySelector",{"nodeId":root,"selector":sel})
        fonts = session.send("CSS.getPlatformFontsForNode",node)["fonts"]
        print(sel,fonts)
        assert any(f["isCustomFont"] and f["glyphCount"] for f in fonts)
    for id in ["mode","model"]:
        field = page.locator("#"+id)
        field.click()
        shot(id)
        expect(page.locator("select:open")).to_have_count(1)
        page.keyboard.press("Escape")
        expect(page.locator("#floating")).to_be_visible(timeout=700)
    # Keyboard traversal must skip disabled video, Escape must stay within the picker.
    page.locator("#mode").click()
    page.keyboard.press("Home")
    for _ in range(4):
        page.keyboard.press("ArrowDown")
    page.keyboard.press("Enter")
    expect(page.locator("#mode")).to_have_value("diagram")
    page.locator("#mode").select_option("auto")
    expect(page.locator(".target-scope")).to_have_text("1 个编辑区")
    expect(page.locator("#run-button")).to_have_text("局部编辑")
    page.locator('[popovertarget="extra-tools"]').click()
    expect(page.locator("#extra-tools")).to_be_visible()
    shot("tools")
    page.locator("[data-tool=arrow]").click()
    expect(page.locator("#viewport")).to_have_attribute("data-tool","arrow")
    page.locator("button[data-tool=select]").click()
    page.locator("button[data-tool=stroke]").hover()
    expect(page.locator(".tool-tip")).to_be_visible()
    page.mouse.move(750,300)
    click(page,"object-menu")
    shot("menu")
    page.keyboard.press("Escape")
    for action in ["gallery","examples","project-menu","help","request-preview","settings","media"]:
        if action=="media":
            open_local_media(page)
        else:
            click(page,action)
        if action=="settings":
            expect(page.locator(".mh-locked")).to_be_visible()
        shot(action)
        if action=="request-preview":
            page.locator(".request-brief+details summary").click()
            expect(page.locator(".json-view").first).to_be_visible()
        if action in ["gallery","media"]:
            page.locator(".library-tools select" if action=="gallery" else "[data-id=format]").click()
            shot(action+"-picker")
            expect(page.locator("select:open")).to_have_count(1)
            for box in page.locator("select:open option").evaluate_all("opts=>opts.map(o=>o.getBoundingClientRect().toJSON())"):
                assert 0<=box["left"]<box["right"]<=1440 and 0<=box["top"]<box["bottom"]<=900,box
            page.keyboard.press("Escape")
            expect(page.locator("select:open")).to_have_count(0)
            expect(page.locator(".modal,dialog[open]")).to_be_visible()
        page.keyboard.press("Escape")
    click(page,"image-inspector")
    shot("inspector")
    # Synthetic long option exercises wrapping without adding a model or invoking a provider.
    page.set_viewport_size({"width":1280, "height":720})
    page.locator("#model").evaluate("""select=>{
        const item=new Option('长名称 · '+ 'Long-model-label-'.repeat(10), 'overflow-check');
        item.dataset.detail='工作室 · '+ '长渠道名称'.repeat(15);
        select.add(item);
    }""")
    page.locator("#model").click()
    option=page.locator('[value="overflow-check"]')
    option.scroll_into_view_if_needed()
    assert option.evaluate("o=>o.scrollWidth<=o.clientWidth+1")
    page.keyboard.press("Escape")
    expect(page.locator("#inspector")).to_be_visible()
    # Cursor-centred zoom, pan and fit must keep the original image available.
    source=page.locator('[data-obj=source]')
    box=source.bounding_box()
    page.mouse.move(box["x"]+box["width"]/2,box["y"]+box["height"]/2)
    page.mouse.wheel(0,-360)
    page.wait_for_function("w=>document.querySelector('[data-obj=source]').getBoundingClientRect().width>w",arg=box["width"])
    page.keyboard.down("Space")
    page.mouse.down()
    page.mouse.move(400,340,steps=8)
    page.mouse.up()
    page.keyboard.up("Space")
    # Reset preserves the world point at the viewport centre. Fit reframes the artwork.
    def view_state():
        return page.locator("#viewport").evaluate("""vp=>{
            const m=new DOMMatrix(getComputedStyle(document.querySelector('#world')).transform);
            return [(vp.clientWidth/2-m.e)/m.a,(vp.clientHeight/2-m.f)/m.d,m.a];
        }""")
    before=view_state()
    label=page.locator("#zoom-label")
    label.hover()
    expect(page.locator(".tool-tip")).to_have_text("恢复到 100%")
    label.click()
    expect(label).to_have_text("100%")
    reset=view_state()
    assert reset[2]==1 and all(abs(before[i]-reset[i])<0.01 for i in (0,1)), (before,reset)
    shot("zoom-100")
    click(page,"fit")
    assert view_state()!=reset
    expect(source).to_be_in_viewport()
    shot("zoom-fit")
    assert not errors, errors
    browser.close()
