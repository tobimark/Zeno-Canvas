"""Desktop interaction regression. Use a fresh Chrome context and the local Mock."""
import os
from pathlib import Path
from playwright.sync_api import expect, sync_playwright

url = os.environ.get("CANVAS_URL", "http://127.0.0.1:4173/")
out = Path(os.environ.get("ZENO_SCREENSHOTS", "test-results/design"))
out.mkdir(parents=True, exist_ok=True)


def click(page, action):
    page.locator(f'[data-act="{action}"]:visible').first.click()


def capture(page, name):
    page.screenshot(path=str(out / f"{name}.png"), animations="disabled")


def check(browser, width, height):
    page = browser.new_page(viewport={"width": width, "height": height})
    page.set_default_timeout(6000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    from workspace_fixtures import fresh_example
    fresh_example(page)
    src = page.locator('[data-obj="source"]')
    expect(src).to_be_visible()
    expect(page.locator("#save-state")).to_have_text("本地保存")
    assert page.locator(".topbar").evaluate("e => e.scrollWidth <= e.clientWidth")
    assert page.locator("#tools").evaluate("e => e.scrollHeight <= e.clientHeight")
    assert page.locator("#floating").evaluate("e => e.scrollWidth <= e.clientWidth")
    assert page.locator("#composer").evaluate("e => e.scrollWidth <= e.clientWidth")
    assert page.locator("#floating").bounding_box()["y"] >= page.locator(".topbar").bounding_box()["height"]
    capture(page, f"canvas-{width}")
    for selector in [".brand", ".topbar button", "#tools", "#floating", ".frame-title", ".object-label"]:
        expect(page.locator(selector).first).to_have_css("user-select", "none")
    expect(page.locator("#prompt")).to_have_css("user-select", "text")
    page.mouse.move(55, 24)
    page.mouse.down()
    page.mouse.move(347, 106, steps=9)
    page.mouse.up()
    assert not page.evaluate("window.getSelection().toString()")
    src.click(button="right")
    context = page.locator("#context-menu")
    expect(context).to_be_visible()
    page.keyboard.press("End")
    expect(context.locator("[data-act=delete]")).to_be_focused()
    page.keyboard.press("Escape")
    expect(context).to_be_hidden()
    src.click(button="right")
    context.locator("[data-act=preview-image]").click()
    expect(page.locator(".image-view")).to_be_visible()
    page.locator("[data-zoom='1']").click()
    expect(page.locator(".preview-foot output")).to_have_text("100%")
    page.locator("[data-zoom=in]").click()
    expect(page.locator(".preview-foot output")).to_have_text("125%")
    with page.expect_download() as downloaded:
        page.locator("#preview-download").click()
    assert downloaded.value.suggested_filename.endswith(".jpg")
    assert downloaded.value.path().read_bytes() == Path("assets/sunlit-room.jpg").read_bytes()
    page.keyboard.press("Escape")
    src.dblclick()
    expect(page.locator(".image-view")).to_be_visible()
    capture(page, f"preview-{width}")
    page.keyboard.press("Escape")
    click(page, "image-inspector")
    inspector = page.locator("#inspector").bounding_box()
    for selector in ["#floating", "#composer"]:
        box = page.locator(selector).bounding_box()
        assert box["x"] + box["width"] < inspector["x"], (selector, box, inspector)
    page.locator("#floating [data-act=choose-protect]").click()
    expect(page.locator("#annot-menu [data-anno=arrow]")).to_have_count(0)
    expect(page.locator("#annot-menu [data-act=choose-protect]")).to_have_attribute("aria-pressed", "true")
    menu = page.locator("#annot-menu").bounding_box()
    composer = page.locator("#composer").bounding_box()
    assert menu["x"] + menu["width"] < composer["x"] or menu["y"] + menu["height"] < composer["y"]
    capture(page, f"preserve-{width}")
    page.locator("#annot-menu [data-act=choose-edit]").click()
    expect(page.locator("#annot-menu [data-anno=arrow]")).to_be_visible()
    page.keyboard.press("Escape")
    click(page, "request-preview")
    expect(page.locator(".json-view").first).to_have_css("user-select", "text")
    page.keyboard.press("Escape")
    click(page, "project-menu")
    click(page, "new-project")
    expect(page.locator("#empty-canvas")).to_be_visible()
    capture(page, f"empty-{width}")
    click(page, "empty-prompt")
    expect(page.locator("#mode")).to_have_value("image.generate")
    expect(page.locator("#prompt")).to_be_focused()
    page.locator("#prompt").fill("绿色静物海报")
    click(page, "run")
    expect(page.locator(".result-badge")).to_be_visible()
    assert not errors, errors
    page.close()


with sync_playwright() as runtime:
    browser = runtime.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM_PATH"))
    for size in [(1440, 900), (1280, 720)]:
        check(browser, *size)
    print("Design checks passed", browser.version)
    browser.close()
