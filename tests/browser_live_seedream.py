"""Opt-in acceptance. Makes up to two real Seedream 5.0 Flash calls and incurs charges."""
import json
import os
import re
from pathlib import Path
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright

if os.environ.get("ZENO_LIVE_ACCEPTANCE") != "seedream-two-approved":
    raise SystemExit("Set ZENO_LIVE_ACCEPTANCE only after authorizing both paid calls.")
url = os.environ.get("CANVAS_URL", "http://127.0.0.1:4173/")
address = urlparse(url)
if address.scheme != "http" or address.hostname not in {"localhost","127.0.0.1"}:
    raise SystemExit("The live acceptance runner expects a local Zeno server.")
destination = Path("local-data/live-acceptance")
destination.mkdir(parents=True, exist_ok=True)


def click(page, action):
    page.locator(f'button[data-act="{action}"]:visible').first.click()


with sync_playwright() as runtime:
    launch = {"headless":True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = runtime.chromium.launch(**launch)
    page = browser.new_page(viewport={"width":1440,"height":900},accept_downloads=True)
    page.set_default_timeout(12000)
    page.goto(url)
    models = page.request.get(url.rstrip("/")+"/api/models").json()
    seedream = next(model for model in models if model["id"] == "seedream")
    if seedream.get("name") != "Seedream 5.0 Flash" or not seedream["ready"] or seedream["remaining"] < 2 or seedream["reserve"] != .12:
        raise SystemExit("Seedream 5.0 Flash, two available calls and a ¥0.12 estimate per call are required.")
    page.on("dialog", lambda dialog: dialog.accept() if dialog.type == "confirm" and "火山方舟" in dialog.message else dialog.dismiss())
    page.select_option("#model","seedream")
    page.locator('[data-remove-ref="source"]').click()
    page.select_option("#mode","image.generate")
    page.locator("#prompt").fill("浅灰背景上的白色陶瓷杯产品照，单个杯子，柔和自然光，画面无文字。")
    click(page,"run")
    expect(page.locator(".object-label").get_by_text("生成图像")).to_be_visible(timeout=165000)
    click(page,"fit")
    page.screenshot(path=str(destination/"01-generate.png"),animations="disabled")

    # The second request has an editable region and an overlapping explicit lock.
    source = page.locator('[data-obj="source"]')
    source.click(position={"x":30,"y":30})
    click(page,"image-inspector")
    click(page,"protect-region")
    page.locator('[data-anno="rect"]').click()
    box = source.bounding_box()
    x, y = box["x"]+.51*box["width"], box["y"]+.51*box["height"]
    page.mouse.move(x,y)
    page.mouse.down()
    page.mouse.move(box["x"]+.62*box["width"],box["y"]+.64*box["height"],steps=8)
    page.mouse.up()
    page.keyboard.press("Escape")
    page.locator("#prompt").fill("将圈选沙发的布料改成浅米色亚麻。保持透视、家具轮廓、窗边光线以及蓝紫色保护区。")
    click(page,"run")
    expect(page.locator(".object-label").get_by_text("编辑版本")).to_be_visible(timeout=165000)
    click(page,"image-inspector")
    page.locator('[data-tab="versions"]').click()
    image_id = page.locator(".canvas-object").filter(has_text="编辑版本").get_attribute("data-obj")
    page.locator(f'[data-compare="{image_id}"]').click()
    expect(page.locator("#compare-stats")).to_contain_text(re.compile(r"[1-9][\d,]* 个变化像素"))
    expect(page.locator("#compare-stats")).to_contain_text("· 0 个保护像素变化")
    page.screenshot(path=str(destination/"02-edit-inspector.png"),animations="disabled")
    page.locator('.modal-head button').click()

    with page.expect_download() as download:
        click(page,"export")
    download.value.save_as(destination/"seedream-acceptance.canvas.json")
    project = json.loads((destination/"seedream-acceptance.canvas.json").read_text(encoding="utf-8"))
    paid = [job for job in project["jobs"] if job["request"]["model"] == "seedream"]
    assert len(paid) == 2 and all(job["status"] == "success" for job in paid)
    assert all(job["billing"]["actual"] is None for job in paid)
    print("Seedream generated and edited successfully. Request IDs:", [job.get("providerRequestId") for job in paid])
    browser.close()
