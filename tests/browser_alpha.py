"""Exercise the local Alpha against Chrome after npm start. No provider credentials are needed."""
import base64
import json
import os
import re
import struct
import zlib
from pathlib import Path

from workspace_fixtures import ledger_rows, fresh_example, fault_db
from playwright.sync_api import expect, sync_playwright

URL = os.environ.get("CANVAS_URL", "http://127.0.0.1:4173/")
OUT = Path(os.environ.get("ZENO_SCREENSHOTS", "docs/screenshots"))
OUT.mkdir(parents=True, exist_ok=True)


def click(page, action):
    if action == "close-modal":
        page.locator('.modal-head [data-act="close-modal"]').click()
    else:
        page.locator(f'[data-act="{action}"]:visible').first.click()


def saved(page):
    expect(page.locator("#save-state")).to_contain_text("本地保存")


def draw(page, target, start, end):
    bounds = page.locator(f'[data-obj="{target}"]').bounding_box()
    coords = lambda point: (
        bounds["x"] + bounds["width"] * point[0],
        bounds["y"] + bounds["height"] * point[1],
    )
    page.mouse.move(*coords(start))
    page.mouse.down()
    page.mouse.move(*coords(end), steps=9)
    page.mouse.up()


def png_fixture():
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))
    return (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", 8, 8, 8, 2, 0, 0, 0)) +
            chunk(b"IDAT", zlib.compress((b"\0" + b"\xe0\xa0\x80" * 8) * 8)) + chunk(b"IEND", b""))


def screenshot(page, name):
    page.screenshot(path=str(OUT / name), animations="disabled")


def boot(page):
    page.goto(URL)
    expect(page.locator(".brand")).to_have_text("Zeno Canvas")
    expect(page.locator('[data-obj="source"]')).to_be_visible()
    saved(page)


with sync_playwright() as p:
    launch = {"headless": True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = p.chromium.launch(**launch)
    page = browser.new_page(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page.set_default_timeout(7000)
    errors = []
    page.on("pageerror", lambda error: errors.append(str(error)))
    boot(page)
    screenshot(page, "alpha-workbench.png")

    # Three raster shapes with stable source-space coordinates at two zooms.
    click(page, "edit-image")
    page.locator('[data-anno="rect"]').click()
    draw(page, "source", (.32, .51), (.72, .76))
    page.keyboard.press("Escape")
    click(page, "zoom-in")
    click(page, "edit-image")
    page.locator('[data-anno="brush"]').click()
    draw(page, "source", (.40, .62), (.68, .69))
    page.keyboard.press("Escape")
    click(page, "fit")
    click(page, "image-inspector")
    click(page, "protect-region")
    page.locator('[data-anno="ellipse"]').click()
    draw(page, "source", (.51, .53), (.65, .67))
    page.keyboard.press("Escape")
    click(page, "selection-coverage")
    expect(page.locator('[data-obj="source"] .selection-coverage')).to_be_visible()
    editable = int(page.locator('[data-coverage-editable]').get_attribute('data-coverage-editable'))
    overlap = int(page.locator('[data-coverage-overlap]').get_attribute('data-coverage-overlap'))
    assert editable > 0 and overlap > 0
    saved(page)
    screenshot(page, "alpha-effective-selection.png")
    page.locator('[data-region="1"]').click()
    page.locator("#region-intent").fill("将沙发换成浅米色布艺")
    page.locator('input[name="region-ref"][value="ref1"]').check()
    page.get_by_role("button", name="保存选区").click()
    click(page, "reference-menu")
    click(page, "creative-context")
    page.locator("#creative-context").fill("保留自然光与室内材质")
    page.get_by_role("button", name="保存", exact=True).click()
    click(page, "request-preview")
    page.locator(".request-brief + details > summary").click()
    req = json.loads(page.locator(".json-view").first.inner_text())
    assert req["sourceId"] == "source"
    assert req["creativeContext"] == "保留自然光与室内材质"
    assert req["referenceIds"] == ["ref1"], req["referenceIds"]
    assert [a["type"] for a in req["annotations"]] == ["ellipse", "rect", "brush", "ellipse"]
    rect = req["annotations"][1]
    assert abs(rect["x"] - .32) < .02 and abs(rect["w"] - .40) < .02, rect
    assert req["annotations"][-1]["role"] == "protect"
    with page.expect_download() as downloaded:
        click(page, "download-mask")
    with open(downloaded.value.path(), "rb") as file:
        png = file.read()
    assert struct.unpack(">2I", png[16:24]) == (960, 660)
    mask_count = page.evaluate('''async (encoded) => {
      const image = new Image();
      image.src = 'data:image/png;base64,' + encoded;
      await image.decode();
      const canvas = document.createElement('canvas');
      canvas.width = image.naturalWidth;
      canvas.height = image.naturalHeight;
      const ctx = canvas.getContext('2d');
      ctx.drawImage(image, 0, 0);
      const pixels = ctx.getImageData(0, 0, canvas.width, canvas.height).data;
      let total = 0;
      for (let i = 3; i < pixels.length; i += 4) if (pixels[i]) total++;
      return total;
    }''', base64.b64encode(png).decode())
    assert mask_count == editable, (mask_count, editable)
    click(page, "close-modal")
    click(page, "selection-coverage")
    expect(page.locator('[data-obj="source"] .selection-coverage')).to_have_count(0)
    click(page, "run")
    expect(page.locator(".result-badge")).to_have_count(1, timeout=10000)
    saved(page)

    click(page, "image-inspector")
    page.locator('[data-tab="versions"]').click()
    image_id = page.locator(".canvas-object:has(.result-badge)").get_attribute("data-obj")
    page.locator(f'[data-compare="{image_id}"]').click()
    expect(page.locator('#compare-stats')).to_contain_text(re.compile(r"[1-9][\d,]* 个变化像素"))
    expect(page.locator('#compare-stats')).to_contain_text("· 0 个保护像素变化")
    print("Mock strict lock:", page.locator('#compare-stats').inner_text())
    expect(page.locator('#toast')).to_be_hidden(timeout=4000)
    screenshot(page, "alpha-edit-inspector.png")
    click(page, "close-modal")

    # Reopen the original version with its regions and merge from another branch.
    page.locator('[data-version="source"]').click()
    click(page, "image-inspector")
    click(page, "merge")
    page.locator("#merge-donor").select_option("sample_output")
    page.get_by_role("button", name="创建合并版本").click()
    expect(page.locator(".object-label")).to_contain_text(["自然材质","原始设计","示例方案","编辑版本","合并版本"])
    saved(page)
    page.reload()
    expect(page.locator(".object-label").get_by_text("合并版本")).to_be_visible()
    click(page, "image-inspector")
    page.locator('[data-tab="versions"]').click()
    expect(page.locator('[data-version="source"]')).to_be_visible()
    expect(page.locator(f'[data-version="{image_id}"]')).to_be_visible()
    merge_id = page.locator(".canvas-object").filter(has_text="合并版本").first.get_attribute("data-obj")
    page.locator(f'[data-compare="{merge_id}"]').click()
    expect(page.locator('#compare-stats')).to_contain_text("· 0 个保护像素变化")
    print("Local merge strict lock:", page.locator('#compare-stats').inner_text())
    expect(page.locator('#toast')).to_be_hidden(timeout=4000)
    screenshot(page, "alpha-visual-merge.png")
    click(page, "close-modal")
    page.locator(f'[data-version="{image_id}"]').click()
    page.keyboard.press("Delete")
    expect(page.locator(f'[data-obj="{image_id}"]')).to_have_count(0)
    page.locator(f'[data-version="{image_id}"]').click()
    expect(page.get_by_role("dialog", name="归档版本")).to_be_visible()
    expect(page.locator(f'[data-obj="{image_id}"]')).to_have_count(0)
    page.locator(f'[data-restore-version="{image_id}"]').click()
    expect(page.locator(".object-label").get_by_text("Mock · 编辑版本 · 分支")).to_be_visible()

    # Real binary upload, IndexedDB project switching, JSON export/import, and persistence.
    with page.expect_download() as exported:
        click(page, "export")
    project_bytes = Path(exported.value.path()).read_bytes()
    backup = json.loads(project_bytes)
    assert backup["versions"][image_id]["src"].startswith("data:image/png;base64,")
    click(page, "project-menu")
    click(page, "new-project")
    expect(page.locator("#project-name")).to_have_text("未命名画布")
    page.locator("#image-input").set_input_files({"name":"测试素材.png","mimeType":"image/png","buffer":png_fixture()})
    expect(page.locator(".object-label").get_by_text("测试素材")).to_be_visible()
    saved(page)
    page.reload()
    expect(page.locator(".object-label").get_by_text("测试素材")).to_be_visible()
    click(page, "project-menu")
    page.locator("[data-project]").get_by_text("空间改造实验").click()
    expect(page.locator(".object-label").get_by_text("合并版本")).to_be_visible()
    page.locator("#project-input").set_input_files({"name":"backup.canvas.json","mimeType":"application/json","buffer":project_bytes})
    expect(page.locator(".object-label").get_by_text("合并版本")).to_be_visible()
    saved(page)
    assert not errors, errors
    page.close()

    narrow = browser.new_page(viewport={"width": 1280, "height": 720})
    narrow.goto(URL)
    fresh_example(narrow)
    screenshot(narrow, "alpha-workbench-1280.png")
    canvas = narrow.locator('[data-obj="frame_src"]').bounding_box()
    composer = narrow.locator("#composer").bounding_box()
    assert canvas["y"] + canvas["height"] < composer["y"], (canvas, composer)
    click(narrow, "settings")
    expect(narrow.get_by_role("dialog").get_by_text("Seedream 5.0 Flash")).to_be_visible()
    screenshot(narrow, "alpha-models.png")

    click(narrow, "close-modal")
    click(narrow, "image-inspector")
    narrow.locator('[data-remove-region="0"]').click()
    click(narrow, "protect-region")
    narrow.locator('[data-anno="rect"]').click()
    draw(narrow, "source", (.35,.52), (.6,.65))
    narrow.keyboard.press("Escape")
    click(narrow, "request-preview")
    expect(narrow.locator('[data-act="download-mask"]')).to_have_count(0)
    expect(narrow.locator('[data-act="download-markup"]')).to_be_visible()
    click(narrow, "close-modal")
    click(narrow, "project-menu")
    click(narrow, "new-project")
    expect(narrow.locator("#project-name")).to_have_text("未命名画布")
    for tool, start, end in [("rect",(260,230),(400,325)), ("ellipse",(470,240),(610,325))]:
        narrow.locator(f'button[data-tool="{tool}"]').click()
        narrow.mouse.move(*start)
        narrow.mouse.down()
        narrow.mouse.move(*end,steps=6)
        narrow.mouse.up()
    rect = narrow.locator(".kind-rect")
    circle = narrow.locator(".kind-ellipse")
    old_x = rect.bounding_box()["x"]
    circle.click(modifiers=["Shift"])
    rect.click(modifiers=["Shift"])
    circle.click(modifiers=["Shift"])
    click(narrow,"group")
    frame = narrow.locator(".kind-frame")
    expect(frame).to_have_count(1)
    frame_bounds = frame.bounding_box()
    narrow.mouse.move(frame_bounds["x"]+8,frame_bounds["y"]+8)
    narrow.mouse.down()
    narrow.mouse.move(frame_bounds["x"]+48,frame_bounds["y"]+28,steps=6)
    narrow.mouse.up()
    assert abs(rect.bounding_box()["x"]-old_x-40) < 3
    click(narrow,"undo")
    assert abs(rect.bounding_box()["x"]-old_x) < 3
    click(narrow,"redo")
    saved(narrow)
    narrow.reload()
    expect(narrow.locator(".kind-frame")).to_have_count(1)
    legacy = browser.new_page(viewport={"width":1280,"height":720})
    legacy.route("**/__legacy-bootstrap", lambda route: route.fulfill(content_type="text/html", body="<title>Legacy fixture</title>"))
    legacy.goto(URL.rstrip("/") + "/__legacy-bootstrap")
    src = "data:image/png;base64," + base64.b64encode(png_fixture()).decode()
    legacy.evaluate('''async (src) => {
        const db = await new Promise((resolve, reject) => {
            const request = indexedDB.open('intelligence-canvas', 1);
            request.onupgradeneeded = () => request.result.createObjectStore('projects');
            request.onsuccess = () => resolve(request.result);
            request.onerror = () => reject(request.error);
        });
        await new Promise(resolve => {
            const tx = db.transaction('projects', 'readwrite');
            tx.objectStore('projects').put({
                version: 1, id: 'legacy-alpha', name: '旧版项目', updatedAt: 1,
                objects: [{id:'legacy-img',kind:'image',title:'旧版图像',x:10,y:10,w:120,h:120,
                        src,pixelWidth:8,pixelHeight:8,annotations:[]}], jobs: [], relations: [], settings: {}
            }, 'current');
            tx.oncomplete = resolve;
        });
        db.close();
    }''', src)
    legacy.goto(URL)
    expect(legacy.locator("#project-name")).to_have_text("旧版项目")
    saved(legacy)
    migrated = legacy.evaluate('''async () => {
        const db = await new Promise(resolve => {
            const request = indexedDB.open('intelligence-canvas');
            request.onsuccess = () => resolve(request.result);
        });
        const tx = db.transaction(['projects','assets'],'readonly');
        const old=await new Promise(resolve=>{const r=tx.objectStore('projects').get('current');r.onsuccess=()=>resolve(r.result);});
        db.close();
        const row=await (await fetch('/api/workspace/entry?kind=project&id=legacy-alpha')).json();
        return [old.objects[0].src.startsWith('data:'),!!row.document.objects[0].assetKey,row.revision];
    }''')
    assert migrated == [True, True, 1], migrated
    legacy.reload()
    expect(legacy.locator(".object-label").get_by_text("旧版图像")).to_be_visible()
    browser.close()
    print("Browser Alpha checks passed: masks, bindings, strict lock, versions, merge, import/export, persistence, v1 migration, two viewport sizes.")
