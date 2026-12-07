"""Run against tests/fixture-server.mjs only. No external model is contacted."""
import os
from playwright.sync_api import expect, sync_playwright

URL = os.environ.get("CANVAS_URL", "http://127.0.0.1:4182/")


def click(page, action):
    page.locator(f'button[data-act="{action}"]:visible').first.click()


with sync_playwright() as p:
    config = {"headless": True}
    if os.environ.get("CHROMIUM_PATH"):
        config["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = p.chromium.launch(**config)
    page = browser.new_page(viewport={"width":1440,"height":900})
    page.set_default_timeout(10000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.on("dialog", lambda dialog: dialog.accept())
    page.goto(URL)
    expect(page.locator('[data-obj="source"]')).to_be_visible()
    expect(page.locator('#model option[value="openai"]')).to_have_text("GPT Image 2.6 Flare")

    # OpenAI-style native mask through the normal gateway, followed by browser refresh.
    page.select_option("#model","openai")
    click(page,"run")
    expect(page.locator("#job-progress")).to_contain_text("等待供应商返回")
    page.reload()
    expect(page.locator(".object-label").get_by_text("编辑版本")).to_be_visible(timeout=14000)
    click(page,"image-inspector")
    page.locator('[data-tab="versions"]').click()
    edited = page.locator(".canvas-object").filter(has_text="编辑版本").get_attribute("data-obj")
    page.locator(f'[data-compare="{edited}"]').click()
    expect(page.locator("#compare-stats")).to_contain_text("· 0 个保护像素变化")
    assert "0 个变化像素" != page.locator("#compare-stats").inner_text().split(" · ")[0]
    page.locator('.modal-head button').click()

    # Seedream generation without a selected image, then structured canvas nodes.
    page.locator('[data-remove-ref]').click()
    page.select_option("#model","seedream")
    page.select_option("#mode","image.generate")
    page.locator("#prompt").fill("一个空白背景上的产品展示台")
    click(page,"run")
    expect(page.locator(".object-label").get_by_text("生成图像")).to_be_visible()
    page.locator('[data-remove-ref]').click()
    page.select_option("#model","openai-text")
    page.select_option("#mode","diagram")
    page.locator("#prompt").fill("创建产品交付流程")
    click(page,"run")
    expect(page.locator(".frame-title").get_by_text("测试结构")).to_be_visible()
    expect(page.locator(".kind-rect").get_by_text("入口")).to_be_visible()

    # Seedream 4.0 uses the same browser entry point with image-to-image and local protection.
    seed4 = browser.new_page(viewport={"width":1440,"height":900})
    seed4.set_default_timeout(10000)
    seed4.on("pageerror", lambda error: errors.append(str(error)))
    seed4.on("dialog", lambda dialog: dialog.accept())
    seed4.goto(URL)
    expect(seed4.locator('[data-obj="source"]')).to_be_visible()
    expect(seed4.locator('#model option[value="seedream-4"]')).to_have_text("Seedream 4.0")
    seed4.select_option("#model","seedream-4")
    click(seed4,"run")
    expect(seed4.locator(".object-label").get_by_text("编辑版本")).to_be_visible()
    click(seed4,"image-inspector")
    seed4.locator('[data-tab="versions"]').click()
    edited = seed4.locator(".canvas-object").filter(has_text="编辑版本").get_attribute("data-obj")
    seed4.locator(f'[data-compare="{edited}"]').click()
    expect(seed4.locator("#compare-stats")).to_contain_text("· 0 个保护像素变化")
    seed4.locator('.modal-head button').click()
    seed4.locator('[data-remove-ref]').click()
    seed4.select_option("#mode","image.generate")
    seed4.locator("#prompt").fill("一盏暖光台灯")
    click(seed4,"run")
    expect(seed4.locator(".object-label").get_by_text("生成图像")).to_be_visible()
    assert not errors, errors
    browser.close()
    print("Fixture browser gateway passed: native mask, refresh recovery, Seedream 5.0 Flash generation, Seedream 4.0 edit and generation, structured canvas nodes.")
