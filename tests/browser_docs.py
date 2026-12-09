"""Check the documentation in a fresh Chrome context, without model calls."""
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from playwright.sync_api import expect, sync_playwright
from browser_provider_admin import gateway, click

out = Path("test-results/docs")
out.mkdir(parents=True, exist_ok=True)
with TemporaryDirectory() as tmp, gateway(tmp) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    page = browser.new_page(viewport={"width": 1280, "height": 720})
    page.goto(url)
    expect(page.locator("[data-obj=source]")).to_be_visible()
    page.locator("#prompt").fill("保留这段未发送的指令")
    with page.expect_popup() as popup:
        page.get_by_role("link", name="文档").click()
    docs = popup.value
    errors = []
    docs.on("pageerror", lambda error: errors.append(str(error)))
    expect(docs.get_by_role("heading", name="快速开始")).to_be_visible()
    expect(page.locator("#prompt")).to_have_value("保留这段未发送的指令")
    assert docs.evaluate("window.opener === null")
    assert docs.evaluate("Array.from(document.links).every(a => !a.hash || document.getElementById(a.hash.slice(1)))")
    docs.evaluate("Promise.all(Array.from(document.images, img => { img.loading = 'eager'; return img.decode(); }))")
    for width in [1440, 1280, 390]:
        docs.set_viewport_size({"width":width, "height":900})
        assert docs.evaluate("document.documentElement.scrollWidth <= innerWidth")
        docs.screenshot(path=str(out / f"guide-{width}.png"))
    docs.keyboard.press("/")
    field = docs.get_by_role("searchbox")
    expect(field).to_be_focused()
    field.fill("不存在的章节")
    expect(docs.get_by_role("status")).to_contain_text("没有匹配")
    field.fill("落地灯")
    expect(docs.locator("nav a:visible")).to_have_count(1)
    field.press("Enter")
    expect(docs).to_have_url(url + "/docs/#sketch")
    expect(docs.locator("nav [aria-current]")).to_have_text("草图生图")
    docs.reload()
    expect(docs.locator("#sketch h2")).to_be_in_viewport()
    docs.set_viewport_size({"width":1440, "height":900})
    docs.locator("nav a[href='#backup']").click()
    expect(docs.locator("#backup h2")).to_be_in_viewport()
    docs.locator(".back").click()
    expect(docs.locator("#viewport")).to_be_visible()
    docs.close()
    click(page, "help")
    expect(page.locator(".modal-body .docs-link")).to_have_attribute("href", "/docs/")
    assert not errors, errors
    assert page.request.get(url + "/fixture-calls").json() == []
    browser.close()
    print("Documentation navigation, search, responsive layout and return passed")
