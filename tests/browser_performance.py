"""Measure real Chrome drag and save on a deterministic 100-image project."""
import base64
import json
import os
import struct
import zlib
from math import isclose
from pathlib import Path
from statistics import median
from time import perf_counter

from playwright.sync_api import expect, sync_playwright


URL = os.environ.get("CANVAS_URL", "http://127.0.0.1:4173/")
OUT = Path(os.environ.get("ZENO_PERFORMANCE_OUTPUT", "test-results/performance"))
OUT.mkdir(parents=True, exist_ok=True)


def asset(index):
    def chunk(tag, data):
        return struct.pack(">I", len(data)) + tag + data + struct.pack(">I", zlib.crc32(tag + data))

    size = 192
    # Reproducible, distinct data for each image, so storage does real per-asset work.
    pixels = bytes((x * (index + 3) ^ (x >> 7) ^ (index << 2)) & 255 for x in range(size * size * 3))
    stride = size * 3
    rows = b"".join(b"\0" + pixels[i:i + stride] for i in range(0, len(pixels), stride))
    image = (b"\x89PNG\r\n\x1a\n" + chunk(b"IHDR", struct.pack(">2I5B", size, size, 8, 2, 0, 0, 0)) +
             chunk(b"IDAT", zlib.compress(rows)) + chunk(b"IEND", b""))
    return {"id": f"image-{index}", "kind": "image", "title": f"素材 {index + 1}",
            "src": "data:image/png;base64," + base64.b64encode(image).decode(),
            "x": index % 10 * 140, "y": index // 10 * 110, "w": 80, "h": 80,
            "pixelWidth": size, "pixelHeight": size, "annotations": []}


def saved(page):
    expect(page.locator("#save-state")).to_contain_text("本地保存", timeout=25000)


project = {"id": "benchmark", "name": "百图性能验收", "version": 1, "updatedAt": 1,
           "objects": [asset(index) for index in range(100)], "jobs": [], "relations": []}
source = OUT / "benchmark.canvas.json"
source.write_text(json.dumps(project, ensure_ascii=False), encoding="utf-8")

with sync_playwright() as runtime:
    launch = {"headless": True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = runtime.chromium.launch(**launch)
    page = browser.new_page(viewport={"width": 1440, "height": 900}, accept_downloads=True)
    page.goto(URL)
    saved(page)
    start = perf_counter()
    page.locator("#project-input").set_input_files(str(source))
    expect(page.locator(".kind-image")).to_have_count(100, timeout=25000)
    expect(page.locator("#project-name")).to_have_text(project["name"])
    saved(page)
    import_ms = (perf_counter() - start) * 1000

    target = page.locator('[data-obj="image-44"]')
    target_box = target.bounding_box()
    x = target_box["x"] + target_box["width"] / 2
    y = target_box["y"] + target_box["height"] / 2
    before = target.evaluate("(node) => parseFloat(node.style.left)")
    page.mouse.move(x, y)
    page.mouse.down()
    page.evaluate("""() => {
        const world = document.querySelector('#world');
        const nodes = [...world.querySelectorAll('.kind-image')];
        const intervals = [];
        const longTasks = [];
        const observer = new PerformanceObserver(list =>
            longTasks.push(...list.getEntries().map(entry => Math.round(entry.duration))));
        observer.observe({type:'longtask'});
        let frame, previous;
        function record(time) {
            if (previous !== undefined) intervals.push(time - previous);
            previous = time;
            frame = requestAnimationFrame(record);
        }
        frame = requestAnimationFrame(record);
        window.finishDragMeasurement = () => {
            cancelAnimationFrame(frame);
            observer.disconnect();
            return {intervals,longTasks,sameNodes:nodes.every((node,index) =>
                node === world.querySelectorAll('.kind-image')[index])};
        };
    }""")
    page.mouse.move(x + 54, y + 34, steps=48)
    drag = page.evaluate("window.finishDragMeasurement()")
    page.mouse.up()
    start = perf_counter()
    saved(page)
    save_ms = (perf_counter() - start) * 1000
    intervals = sorted(drag.pop("intervals"))
    assert len(intervals) >= 20
    assert drag["sameNodes"], "Pointer moves replaced image nodes."
    after = target.evaluate("(node) => parseFloat(node.style.left)")
    assert after > before

    start = perf_counter()
    with page.expect_download() as downloaded:
        page.locator('[data-act="export"]:visible').first.click()
    saved_export = OUT / "reopened.canvas.json"
    downloaded.value.save_as(saved_export)
    export_ms = (perf_counter() - start) * 1000
    exported = json.loads(saved_export.read_text(encoding="utf-8"))
    assert len(exported["objects"]) == 100
    assert isclose(next(item["x"] for item in exported["objects"] if item["id"] == "image-44"), after, abs_tol=.01)

    start = perf_counter()
    page.reload()
    expect(page.locator(".kind-image")).to_have_count(100, timeout=25000)
    saved(page)
    assert target.evaluate("(node) => parseFloat(node.style.left)") == after
    page.wait_for_function(
        """() => [...document.querySelectorAll('.kind-image img')]
        .every(image => image.complete && image.naturalWidth === 192)""")
    reopen_ms = (perf_counter() - start) * 1000
    page.screenshot(path=str(OUT / "100-image-workbench.png"), animations="disabled")
    result = {"chrome": browser.version, "viewport": [1440, 900], "images": 100,
              "pixelsPerImage": [192, 192], "importBytes": source.stat().st_size,
              "importAndSaveMs": round(import_ms), "dragSamples": len(intervals),
              "dragFrameP50Ms": round(median(intervals), 2),
              "dragFrameP95Ms": round(intervals[int(len(intervals) * 0.95)], 2),
              "dragSaveMs": round(save_ms), "exportMs": round(export_ms), "reopenMs": round(reopen_ms), **drag}
    (OUT / "benchmark.json").write_text(json.dumps(result, indent=2), encoding="utf-8")
    print(json.dumps(result))
    browser.close()
