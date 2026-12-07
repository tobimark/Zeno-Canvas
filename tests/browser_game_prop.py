"""Record the Zeno game-prop workflow, with one optional local handoff for mask coordinates."""
import base64
import json
import os
from pathlib import Path
from time import monotonic
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright

MODE = os.environ.get("ZENO_GAME_PROP")
if MODE not in {"fixture", "seedream-4-two-approved"}:
    raise SystemExit("Set ZENO_GAME_PROP to fixture or seedream-4-two-approved.")
FIXTURE = MODE == "fixture"
URL = os.environ.get("CANVAS_URL", f"http://127.0.0.1:{4182 if FIXTURE else 4180}/").rstrip("/")
ADDRESS = urlparse(URL)
if ADDRESS.scheme != "http" or ADDRESS.hostname not in {"localhost", "127.0.0.1"}:
    raise SystemExit("Use a local Zeno server.")
OUTPUT = Path("test-results/game-prop-fixture" if FIXTURE else "local-data/live-game-prop")
ORIGINAL = "手枪版"
EDITED = "狙击枪版"
GENERATE = (
    "原创科幻动作游戏概念画，16:9 横构图，成人女性侦察员站在画面偏左，半身侧面，"
    "脸、手和道具都清楚可见。她右手拿着一把辨识清楚的紧凑型手枪，手与枪的轮廓离开躯干，"
    "道具横向指向右侧空旷区域。玩家角色和手枪集中在画面左半和中部，"
    "手枪右侧留至少三分之一画面作为暗色干净空间。"
    "雨夜科幻停机库，深蓝湿冷环境配琥珀色轮廓光，低机位、中近景，"
    "高细节写实游戏过场画面，背景微虚化，无人交火，无文字、无水印。"
)
REPLACE = (
    "只把原图中成人侦察员右手拿的紧凑型手枪替换成辨识清楚的科幻游戏狙击枪道具。"
    "保留持握点，长枪管沿画面向右伸入选区内的留空，呈现长枪身、瞄准镜和枪托的完整轮廓。"
    "沿用原图的冷蓝环境光和琥珀轮廓光，保留人物同一张脸、发型、服装、姿势、构图和停机库。"
)


def click(page, action):
    page.locator(f'button[data-act="{action}"]:visible').first.click()


def settled(page):
    expect(page.locator("#save-state")).to_contain_text("本地保存",timeout=20000)


def rename_selected(page,name):
    click(page,"image-inspector")
    click(page,"rename-image")
    page.locator("#edit-title").fill(name)
    page.get_by_role("button",name="保存修改").click()
    expect(page.locator(".kind-image.selected .object-label")).to_contain_text(name)


def save_project(page, filename, image_id, image_name):
    settled(page)
    with page.expect_download() as downloaded:
        click(page,"export")
    path = OUTPUT / filename
    downloaded.value.save_as(path)
    project = json.loads(path.read_text(encoding="utf-8"))
    image = next(item for item in project["objects"] if item["id"] == image_id)
    prefix,data = image["src"].split(",",1)
    if prefix != "data:image/png;base64":
        raise RuntimeError("The canvas result was not an exported PNG.")
    (OUTPUT / image_name).write_bytes(base64.b64decode(data,validate=True))
    return project


def run_job(page,label):
    with page.expect_response(lambda response: response.request.method == "POST" and
                              urlparse(response.url).path == "/api/jobs") as admitted:
        click(page,"run")
    response = admitted.value
    job = response.json()
    if not response.ok:
        raise RuntimeError(f"Gateway rejected {label}: {job.get('error', response.status)}")
    deadline = monotonic() + 160
    endpoint = URL + "/api/jobs/" + job["id"]
    while job["status"] == "running" and monotonic() < deadline:
        page.wait_for_timeout(650)
        job = page.request.get(endpoint).json()
    print(f"{label}: {job['status']}; provider request ID: {job.get('providerRequestId')}",flush=True)
    if job["status"] != "success":
        raise RuntimeError(job.get("error") or f"No completed result for {label}")
    expect(page.locator(".kind-image.selected .object-label")).to_contain_text(label,timeout=20000)
    return page.locator(".kind-image.selected").get_attribute("data-obj")


def wait_for_selection(page):
    if FIXTURE:
        return [[.43,.34],[.82,.33],[.85,.56],[.46,.63]]
    selection_file = OUTPUT / "selection.json"
    print("SOURCE_READY: inspect game-prop-pistol.png, then write normalized lasso vertices to selection.json",flush=True)
    deadline = monotonic() + 240
    while not selection_file.is_file() and monotonic() < deadline:
        page.wait_for_timeout(500)
    if not selection_file.is_file():
        raise RuntimeError("No hand and prop edit region was supplied; the source and recording were saved.")
    points = json.loads(selection_file.read_text(encoding="utf-8"))
    if not isinstance(points,list) or len(points)<3 or not all(
        isinstance(point,list) and len(point)==2 and all(isinstance(n,(float,int)) and 0<=n<=1 for n in point)
        for point in points
    ):
        raise RuntimeError("Expected three or more normalized [x,y] pairs.")
    return points


def draw(page, image_id, points):
    click(page,"edit-image")
    page.locator('[data-anno="lasso"]').click()
    box = page.locator(f'[data-obj="{image_id}"]').bounding_box()

    def move(point):
        page.mouse.move(box["x"]+box["width"]*point[0],box["y"]+box["height"]*point[1],steps=5)

    move(points[0])
    page.mouse.down()
    for point in points[1:] + points[:1]:
        move(point)
    page.mouse.up()
    page.keyboard.press("Escape")
    click(page,"image-inspector")
    click(page,"selection-coverage")
    expect(page.locator('[data-coverage-editable]')).to_be_visible()


def run(page):
    response = page.request.get(URL + "/api/models")
    if (response.headers.get("x-zeno-fixture") == "1") != FIXTURE:
        raise SystemExit("Fixture and live modes must use their respective servers.")
    enabled = [item for item in response.json() if item["ready"] and item["id"] != "mock"]
    if not FIXTURE and (len(enabled) != 1 or enabled[0]["id"] != "seedream-4" or enabled[0]["remaining"] != 2):
        raise SystemExit("Enable only Seedream 4.0 with exactly two unused gateway calls.")
    page.on("dialog",lambda dialog: dialog.accept() if dialog.type=="confirm" and "火山方舟" in dialog.message else dialog.dismiss())
    page.goto(URL)
    expect(page.locator('[data-obj="source"]')).to_be_visible()
    click(page,"project-menu")
    click(page,"new-project")
    expect(page.locator("#project-name")).to_have_text("未命名画布")
    click(page,"project-menu")
    page.locator("#rename").fill("游戏道具替换")
    page.get_by_role("button",name="保存",exact=True).click()
    click(page,"composer")
    expect(page.locator('#model option[value="seedream-4"]')).to_have_text("Seedream 4.0")
    page.select_option("#model","seedream-4")
    page.select_option("#mode","image.generate")
    page.select_option("#ratio","16:9")
    page.locator("#prompt").fill(GENERATE)
    page.wait_for_timeout(1000)
    source_id=run_job(page,"生成图像")
    rename_selected(page,ORIGINAL)
    click(page,"panel")
    click(page,"fit")
    for _ in range(3):
        click(page,"zoom-in")
    points_project=save_project(page,"source.canvas.json",source_id,"game-prop-pistol.png")
    assert len(points_project["jobs"])==1 and not points_project["jobs"][0]["request"]["referenceIds"]
    expect(page.locator('#toast')).to_be_hidden(timeout=5000)
    page.screenshot(path=str(OUTPUT/"01-generated.png"),animations="disabled")
    points=wait_for_selection(page)
    draw(page,source_id,points)
    page.locator("#prompt").fill(REPLACE)
    settled(page)
    page.screenshot(path=str(OUTPUT/"02-selection.png"),animations="disabled")
    page.wait_for_timeout(1300)
    result_id=run_job(page,"编辑版本")
    rename_selected(page,EDITED)
    click(page,"fit")
    settled(page)
    project=save_project(page,"game-prop-acceptance.canvas.json",result_id,"game-prop-sniper.png")
    edit=next(item for item in project["jobs"] if item.get("resultId")==result_id)
    assert len(project["jobs"])==2 and edit["request"]["sourceId"]==source_id
    assert edit["precision"]["protectedChanges"]==0 and edit["precision"]["changed"]>0
    page.locator('[data-tab="versions"]').click()
    page.locator(f'[data-compare="{result_id}"]').click()
    expect(page.locator("#compare-stats")).to_contain_text("· 0 个保护像素变化")
    expect(page.locator('#toast')).to_be_hidden(timeout=5000)
    page.screenshot(path=str(OUTPUT/"03-edit-inspector.png"),animations="disabled")
    print("GAME_PROP_ACCEPTANCE:",json.dumps(edit["precision"]),flush=True)
    page.wait_for_timeout(2500)


OUTPUT.mkdir(parents=True,exist_ok=True)
if not FIXTURE and (OUTPUT/"source.canvas.json").exists():
    raise SystemExit("A live source is already saved. Check the existing evidence before attempting another invocation.")
with sync_playwright() as runtime:
    launch={"headless":True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"]=os.environ["CHROMIUM_PATH"]
    browser=runtime.chromium.launch(**launch)
    context=browser.new_context(viewport={"width":1440,"height":900},accept_downloads=True,
        record_video_dir=str(OUTPUT/"recorded"),record_video_size={"width":1440,"height":900})
    page=context.new_page()
    page.set_default_timeout(12000)
    video=page.video
    try:
        run(page)
    finally:
        context.close()
        if video:
            video.save_as(OUTPUT/"zeno-game-prop.webm")
        browser.close()
