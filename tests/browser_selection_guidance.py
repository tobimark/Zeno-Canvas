"""Verify guided Seedream inputs, editable-side blending, and a rejected clipped result."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory

from playwright.sync_api import expect, sync_playwright
from browser_provider_admin import FIXTURE_KEYS, add_channel, click, gateway, open_models, unlock

out = Path("test-results/selection-guidance")
out.mkdir(parents=True, exist_ok=True)
with TemporaryDirectory() as tmp, gateway(tmp) as url, sync_playwright() as pw:
    browser = pw.chromium.launch(executable_path=os.getenv("CHROMIUM_PATH"))
    page = browser.new_page(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page.set_default_timeout(12000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    page.goto(url)
    open_models(page)
    unlock(page, create=True)
    add_channel(page, "ark", "编辑边缘测试", FIXTURE_KEYS[0], ["seedream-4"])
    choose = page.get_by_role("button", name="启用并选用", exact=True)
    binding = choose.get_attribute("data-id")
    page.once("dialog", lambda dialog: dialog.accept())
    choose.click()
    expect(page.locator("#model")).to_have_value(binding)

    original = page.evaluate("""() => {
        const c = document.createElement('canvas');
        c.width = c.height = 256;
        const ctx = c.getContext('2d');
        ctx.fillStyle = '#cdcdcd'; ctx.fillRect(0,0,256,256);
        return c.toDataURL();
    }""")
    obj = {"id": "material", "kind": "image", "title": "材质原图", "x": 0, "y": 0, "w": 400, "h": 400,
           "src": original, "pixelWidth": 256, "pixelHeight": 256,
           "annotations": [
               {"id": "area", "type": "rect", "role": "edit", "x": .15, "y": .08, "w": .7, "h": .45},
               {"id": "lock", "type": "ellipse", "role": "protect", "x": .34, "y": .4, "w": .4, "h": .45},
           ]}
    settings = {"defaultModel": "mock", "workspace": {"activeSource": obj["id"], "targetPinned": True,
                "model": binding, "expanded": True, "mode": "image.edit", "prompt": "轻微调整材质光照"}}
    project = {"version": 1, "id": "seam-fixture", "name": "选区引导测试", "updatedAt": 1, "objects": [obj],
               "jobs": [], "relations": [], "settings": settings}
    page.locator("#project-input").set_input_files({
        "name": "seam.canvas.json", "mimeType": "application/json", "buffer": json.dumps(project).encode()
    })
    expect(page.locator("#project-name")).to_have_text(project["name"])
    click(page, "request-preview")
    expect(page.get_by_alt_text("有效选区引导，绿色可编辑，暗色保留")).to_be_visible()
    page.screenshot(path=str(out / "request-preview.png"), animations="disabled")
    page.keyboard.press("Escape")
    with page.expect_request(lambda r:r.url == url+"/api/jobs" and r.method=="POST") as submitted:
        click(page,"run")
    wire = submitted.value.post_data_json
    assert len(wire["imageAssets"]) == 2 and "maskAsset" not in wire and "selectionGuidance" not in wire
    expect(page.locator(".kind-image")).to_have_count(2)
    result = page.locator(".kind-image.selected")
    result_id = result.get_attribute("data-obj")
    click(page, "image-inspector")
    page.locator(f'[data-compare="{result_id}"]').click()
    expect(page.locator("#compare-stats")).to_contain_text("0 个保护像素变化")
    page.screenshot(path=str(out / "compare.png"), animations="disabled")
    page.keyboard.press("Escape")
    click(page, "panel")
    click(page, "fit")
    page.locator('[data-obj="material"] .image-body').click()
    click(page, "image-inspector")
    click(page, "target-image")
    page.locator("#prompt").fill("合成长边冲突")
    click(page, "run")
    expect(page.locator(".job-row").first).to_contain_text("模型结果在选区边缘会被截断", timeout=20000)
    expect(page.locator(".kind-image")).to_have_count(2)
    raw = page.get_by_role("button", name="查看模型原图")
    expect(raw).to_be_visible()
    page.screenshot(path=str(out / "boundary-conflict.png"), animations="disabled")
    raw.click()
    expect(page.get_by_role("dialog", name="模型原图 · 未合成", exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    page.reload()
    click(page, "panel")
    page.locator('[data-tab="jobs"]').click()
    expect(page.get_by_role("button", name="查看模型原图")).to_be_visible()
    calls = [call for call in page.request.get(url+"/fixture-calls").json() if call["type"]=="execution"]
    assert len(calls) == 2 and all(len(call["imageDigests"])==2 for call in calls)
    assert calls[0]["imageDigests"] == calls[1]["imageDigests"]
    assert calls[0]["imageDigests"][0] != calls[0]["imageDigests"][1]
    assert all("图2和图1完全等大对齐" in call["prompt"] for call in calls)
    assert not errors, errors
    print("Guided inputs, protected pixels, preview and retained boundary conflict passed", browser.version)
