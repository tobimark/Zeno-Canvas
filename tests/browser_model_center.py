"""Exercise the compatible endpoint form and bounded fixed-sample route in isolated Chromium."""
import os
from tempfile import TemporaryDirectory
from pathlib import Path
from playwright.sync_api import sync_playwright, expect
from browser_provider_admin import (OUT, FIXTURE_KEYS, gateway, open_models, unlock,
                                    mh, prepare_grant, confirm)


def exercise(page, url, width):
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.set_default_timeout(8000)
    page.goto(url)
    open_models(page)
    unlock(page, create=True)
    mh(page, "new-channel", "compatible")
    page.get_by_label("渠道名称").fill("Studio · 兼容渠道")
    page.get_by_label("API Key").fill(FIXTURE_KEYS[2])
    page.locator('[name=endpoint]').fill("https://gateway.example.com/v1")
    page.locator('[name=concurrency]').select_option("1")
    page.locator('[name=upstream]').fill("studio/image-v1")
    page.locator('[name=profile]').select_option("compatible-image")
    mh(page, "manual")
    page.locator('[name=ratio-0]').select_option("9:16")
    page.get_by_role("button", name="保存渠道", exact=True).click()
    expect(page.locator(".mh-message")).to_contain_text("渠道已保存")
    channel = page.locator(".mh-channel").filter(has_text="Studio · 兼容渠道").get_attribute("data-id")
    expect(page.locator('[name=key]')).to_have_value("")
    expect(page.locator('[name=ratio-0]')).to_have_value("9:16")
    mh(page, "models")
    expect(page.locator(".mh-message")).to_contain_text("只读目录可用")
    expect(page.locator('[name=concurrency]')).to_have_value("1")
    assert page.locator(".mh-content").evaluate("el => el.scrollWidth <= el.clientWidth + 1")
    page.locator(".mh-content").evaluate("el => el.scrollTop=0")
    page.screenshot(path=str(OUT/f"compatible-{width}.png"))
    prepare_grant(page,channel,"test",["gen-v1"],"studio/image-v1",1,"0.10","0.10")
    confirm(page)
    page.get_by_role("button",name="启动测试",exact=True).click()
    expect(page.locator("#mh-run-report")).to_contain_text("本机图像解码及尺寸检查通过",timeout=12000)
    assert [entry["host"] for entry in page.request.get(url + "/fixture-calls").json()] == ["gateway.example.com"] * 2
    assert not errors, errors
    page.screenshot(path=str(OUT/f"compatible-test-{width}.png"))


if __name__ == "__main__":
    Path("test-results").mkdir(exist_ok=True)
    with sync_playwright() as runtime:
        browser = runtime.chromium.launch(headless=True, executable_path=os.environ.get("CHROMIUM_PATH"))
        for width,height in [(1440,900),(1280,720)]:
            with TemporaryDirectory(dir="test-results") as directory, gateway(directory) as url:
                page=browser.new_page(viewport={"width":width,"height":height})
                exercise(page,url,width)
                page.close()
                print(f"{width}x{height} compatible channel fixture passed")
        browser.close()
