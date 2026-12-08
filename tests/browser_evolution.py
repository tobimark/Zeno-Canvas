"""Browser M4 acceptance. Fixture mode uses the test server; live mode uses three authorized calls."""
import json
import math
import os
from pathlib import Path
from time import monotonic
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


MODE = os.environ.get("ZENO_EVOLUTION_ACCEPTANCE")
if MODE not in {"fixture", "seedream-4-three-approved"}:
    raise SystemExit("Set ZENO_EVOLUTION_ACCEPTANCE to fixture or seedream-4-three-approved.")
FIXTURE = MODE == "fixture"
URL = os.environ.get("CANVAS_URL", f"http://127.0.0.1:{4182 if FIXTURE else 4173}/").rstrip("/")
ADDRESS = urlparse(URL)
if ADDRESS.scheme != "http" or ADDRESS.hostname not in {"localhost", "127.0.0.1"}:
    raise SystemExit("Use a local Zeno server.")
OUTPUT = Path("test-results/evolution-fixture" if FIXTURE else "local-data/live-evolution")


def click(page, action):
    page.locator(f'button[data-act="{action}"]:visible').first.click()


def cushion(x, y, width, height, radius, rotation):
    """Match the two rounded cushions in studio-original.svg, inset by one pixel."""
    angle = math.radians(rotation)
    cx, cy = x + width / 2, y + height / 2
    corners = ((x + width - radius, y + radius, -90),
               (x + width - radius, y + height - radius, 0),
               (x + radius, y + height - radius, 90),
               (x + radius, y + radius, 180))
    points = []
    for corner_x, corner_y, start in corners:
        for step in range(5):
            arc = math.radians(start + step * 22.5)
            px = corner_x + (radius - 1) * math.cos(arc) - cx
            py = corner_y + (radius - 1) * math.sin(arc) - cy
            points.append(((cx + px * math.cos(angle) - py * math.sin(angle)) / 960,
                           (cy + px * math.sin(angle) + py * math.cos(angle)) / 660))
    return points


LEFT = cushion(350, 348, 80, 80, 15, -10)
RIGHT = cushion(693, 348, 62, 70, 14, 12)


def draw(page, source_id, points):
    click(page, "image-inspector")
    click(page, "edit-image")
    page.locator('[data-anno="lasso"]').click()
    box = page.locator(f'[data-obj="{source_id}"]').bounding_box()

    def move(point):
        page.mouse.move(box["x"] + box["width"] * point[0], box["y"] + box["height"] * point[1])

    move(points[0])
    page.mouse.down()
    for point in points[1:] + points[:1]:
        move(point)
    page.mouse.up()
    page.keyboard.press("Escape")


def select_version(page, object_id):
    page.locator('[data-tab="versions"]').click()
    page.locator(f'[data-version="{object_id}"]').click()


def rename_selected(page, name):
    click(page, "image-inspector")
    click(page, "rename-image")
    page.locator("#edit-title").fill(name)
    page.get_by_role("button", name="保存修改").click()
    expect(page.locator(".object-label").get_by_text(name, exact=True)).to_be_visible()


def export_project(page, filename):
    with page.expect_download() as downloaded:
        click(page,"export")
    path = OUTPUT / filename
    downloaded.value.save_as(path)
    return json.loads(path.read_text(encoding="utf-8"))


def run_edit(page, source_id, title, prompt, screenshot=None):
    if screenshot:
        click(page, "selection-coverage")
        expect(page.locator(f'[data-obj="{source_id}"] .selection-coverage')).to_be_visible()
        expect(page.locator('[data-coverage-editable]')).to_be_visible()
        page.screenshot(path=str(OUTPUT / screenshot),animations="disabled")
    page.locator("#prompt").fill(prompt)
    with page.expect_response(lambda response: response.request.method == "POST" and
                              urlparse(response.url).path == "/api/jobs") as admitted:
        click(page,"run")
    response = admitted.value
    job = response.json()
    if not response.ok:
        raise RuntimeError(f"Gateway rejected {title}: {job.get('error', response.status)}")
    deadline = monotonic() + 160
    endpoint = URL + "/api/jobs/" + job["id"]
    while job["status"] == "running" and monotonic() < deadline:
        page.wait_for_timeout(650)
        job = page.request.get(endpoint).json()
    print(f"{title}: {job['status']}; provider request ID: {job.get('providerRequestId')}", flush=True)
    if job["status"] != "success":
        raise RuntimeError(job.get("error") or f"No completed result for {title}")
    selected = page.locator(".kind-image.selected")
    expect(selected.locator(".object-label")).to_contain_text("编辑版本",timeout=16000)
    object_id = selected.get_attribute("data-obj")
    rename_selected(page,title)
    snapshot = export_project(page, f"checkpoint-{title}.canvas.json")
    record = next(record for record in snapshot["jobs"] if record.get("resultId") == object_id)
    assert record["request"]["sourceId"] == source_id
    assert record["precision"]["protectedChanges"] == 0
    assert record["precision"]["changed"] > 0
    return object_id


PIXEL_CHECK = """async ([base, donor, output, regions]) => {
  const {selectionMask} = await import('/src/precision.js');
  const width = 960;
  const height = 660;
  const rgb = async src => {
    const image = new Image();
    image.src = src;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(image, 0, 0);
    return ctx.getImageData(0, 0, width, height).data;
  };
  const [before, from, after] = await Promise.all([base, donor, output].map(rgb));
  const mask = selectionMask(regions, width, height).getContext('2d').getImageData(0, 0, width, height).data;
  let protectedPixels = 0;
  let protectedMismatches = 0;
  let donorPixels = 0;
  let donorMismatches = 0;
  let changed = 0;
  for (let i = 0; i < before.length; i += 4) {
    const alpha = mask[i + 3];
    if (alpha === 0) protectedPixels++;
    if (alpha === 255) donorPixels++;
    let differs = false;
    let differsFromDonor = false;
    for (let c = 0; c < 4; c++) {
      differs ||= before[i + c] !== after[i + c];
      differsFromDonor ||= from[i + c] !== after[i + c];
    }
    if (differs) changed++;
    if (alpha === 0 && differs) protectedMismatches++;
    if (alpha === 255 && differsFromDonor) donorMismatches++;
  }
  return {protectedPixels, protectedMismatches, donorPixels, donorMismatches, changed};
}"""


with sync_playwright() as runtime:
    launch = {"headless":True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"] = os.environ["CHROMIUM_PATH"]
    browser = runtime.chromium.launch(**launch)
    page = browser.new_page(viewport={"width":1440,"height":900},accept_downloads=True)
    page.set_default_timeout(12000)
    page.goto(URL)
    registry = page.request.get(URL + "/api/models")
    if (registry.headers.get("x-zeno-fixture") == "1") != FIXTURE:
        raise SystemExit("Fixture and live modes must use their respective servers.")
    enabled = [item for item in registry.json() if item["ready"] and item["id"] != "mock"]
    if not FIXTURE and (len(enabled) != 1 or enabled[0]["id"] != "seedream-4" or enabled[0]["remaining"] != 3):
        raise SystemExit("Enable only Seedream 4.0 with exactly three unused calls and verify the account's free quota.")
    OUTPUT.mkdir(parents=True, exist_ok=True)
    page.on("dialog", lambda dialog: dialog.accept() if dialog.type == "confirm" and "火山方舟" in dialog.message else dialog.dismiss())
    expect(page.locator('#model option[value="seedream-4"]')).to_have_text("Seedream 4.0")
    page.select_option("#model","seedream-4")
    click(page,"image-inspector")
    page.locator('[data-remove-region="0"]').click()
    draw(page,"source",LEFT)
    left_first = run_edit(page,"source","左侧·砖红",
        "将画面左侧、较大的浅绿色方形抱枕改成砖红色粗织布。保持它的轮廓、位置、光照和原有插画风格。",
        "01-selection.png")
    draw(page,left_first,LEFT)
    left_final = run_edit(page,left_first,"左侧·哑光",
        "把左侧砖红色方形抱枕调成更沉稳的深陶土红哑光织物，保留抱枕的大小、轮廓、位置、光照和原插画风格。")
    select_version(page,"source")
    click(page,"image-inspector")
    page.locator('[data-remove-region="0"]').click()
    draw(page,"source",RIGHT)
    right_branch = run_edit(page,"source","右侧·雾蓝",
        "将画面最右侧较小的浅米色方形抱枕改为雾蓝色亚麻。保持形状、位置、大小、原构图和插画风格。")

    select_version(page,left_final)
    draw(page,left_final,RIGHT)
    click(page,"image-inspector")
    click(page,"merge")
    page.locator("#merge-donor").select_option(right_branch)
    page.get_by_role("button",name="创建合并版本").click()
    merged = page.locator(".kind-image.selected")
    expect(merged.locator(".object-label")).to_contain_text("合并版本",timeout=20000)
    merged_id = merged.get_attribute("data-obj")
    page.locator('[data-tab="versions"]').click()
    expect(page.locator(f'[data-version="{merged_id}"]')).to_contain_text("底图 左侧·哑光 · 合入 右侧·雾蓝")
    page.locator(f'[data-compare="{merged_id}"]').click()
    expect(page.locator("#compare-stats")).to_contain_text("· 0 个保护像素变化")
    expect(page.locator('#toast')).to_be_hidden(timeout=4500)
    page.screenshot(path=str(OUTPUT/"02-merge-inspector.png"),animations="disabled")
    page.locator('.modal-head button').click()
    click(page,"fit")
    expect(page.locator('#toast')).to_be_hidden(timeout=4500)
    page.screenshot(path=str(OUTPUT/"03-versions.png"),animations="disabled")
    project = export_project(page,"seedream-evolution.canvas.json")
    images = {item["id"]:item for item in project["objects"] if item["kind"] == "image"}
    merge = next(job for job in project["jobs"] if job.get("resultId") == merged_id)
    assert [job["request"]["operation"] for job in project["jobs"]] == ["image.edit","image.edit","image.edit","image.merge"]
    assert merge["request"]["sourceId"] == left_final and merge["request"]["referenceIds"] == [right_branch]
    metrics = page.evaluate(PIXEL_CHECK,[images[left_final]["src"],images[right_branch]["src"],images[merged_id]["src"],merge["request"]["annotations"]])
    assert metrics["protectedMismatches"] == metrics["donorMismatches"] == 0, metrics
    assert metrics["donorPixels"] > 0 and metrics["changed"] > 0, metrics

    reopened = browser.new_page(viewport={"width":1440,"height":900})
    reopened.goto(URL)
    expect(reopened.locator('[data-obj="source"]')).to_be_visible()
    reopened.locator('#project-input').set_input_files(str(OUTPUT / "seedream-evolution.canvas.json"))
    expect(reopened.locator(".object-label").get_by_text("合并版本")).to_be_visible(timeout=20000)
    expect(reopened.locator('#save-state')).to_contain_text("本地保存",timeout=20000)
    reopened.reload()
    expect(reopened.locator(".object-label").get_by_text("合并版本")).to_be_visible(timeout=20000)
    click(reopened,"panel")
    reopened.locator('[data-tab="versions"]').click()
    expect(reopened.locator(f'[data-version="{merged_id}"]')).to_contain_text("底图 左侧·哑光 · 合入 右侧·雾蓝")
    reopened.locator(f'[data-compare="{merged_id}"]').click()
    expect(reopened.locator("#compare-stats")).to_contain_text("· 0 个保护像素变化")
    (OUTPUT / "merge-pixels.json").write_text(json.dumps(metrics,indent=2),encoding="utf-8")
    print("M4 merge pixel comparison:", metrics, flush=True)
    browser.close()
