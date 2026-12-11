"""Run the final Alpha cases in Chrome. Fixture mode uses a separate test gateway."""
import base64
import json
import os
import struct
import zlib
from pathlib import Path
from time import monotonic
from urllib.parse import urlparse
from playwright.sync_api import expect, sync_playwright


MODE = os.environ.get("ZENO_RELEASE_ACCEPTANCE")
if MODE not in {"fixture", "three-free", "three-free-one-flash", "verify-archived"}:
    raise SystemExit("Set ZENO_RELEASE_ACCEPTANCE for the authorized test mode.")
FIXTURE = MODE == "fixture"
FLASH = MODE != "three-free"
ARCHIVED = MODE == "verify-archived"
URL = os.environ.get("CANVAS_URL", f"http://127.0.0.1:{4182 if FIXTURE else 4180}/").rstrip("/")
ADDRESS = urlparse(URL)
if ADDRESS.scheme != "http" or ADDRESS.hostname not in {"localhost", "127.0.0.1"}:
    raise SystemExit("Use a local Zeno server.")
OUTPUT = Path("test-results/alpha-release-fixture" if FIXTURE else "local-data/live-alpha-release")

UI = """<!doctype html><meta charset="utf-8"><title>Release review design specimen</title>
<style>
*{box-sizing:border-box}body{margin:0;background:#111412;color:#f5f6f5;font:16px 'Microsoft YaHei',sans-serif}
header{height:83px;padding:24px 54px;border-bottom:1px solid #3c463e;font-size:23px}
main{width:1020px;margin:58px auto;background:#1a1f1b;border:1px solid #3a463d;padding:38px 44px}
h1{font-size:34px;margin:0 0 12px}.summary{color:#c6d0c8;margin:0 0 31px}
.line{display:grid;grid-template-columns:280px 1fr 140px;padding:18px 0;border-top:1px solid #3a463d}
.line span:last-child{text-align:right;color:#cdebba}.actions{display:flex;justify-content:flex-end;gap:14px;margin-top:30px}
button{color:#f5f6f5;font:600 19px 'Microsoft YaHei',sans-serif;background:#252e28;border:1px solid #526454;width:170px;height:68px;border-radius:10px}
button.approve{border:0;width:278px;color:#0f170e;background:#b7fa52;font-family:inherit;font-size:22px;font-weight:650}
</style><header>Zeno Studio　/　交付</header><main><h1>交付审批</h1>
<p class="summary">品牌样片　/　设计与内容复核</p>
<div class="line"><strong>项目状态</strong><span>工作台试用版</span><span>待审批</span></div>
<div class="line"><strong>设计文件</strong><span>视觉规范与场景示例</span><span>已检查</span></div>
<div class="line"><strong>版本记录</strong><span>第 04 版 · 2026 年 12 月</span><span>已同步</span></div>
<div class="actions"><button>返回</button><button class="approve"><span>确认交付</span></button></div></main>"""


def rgb_png(width,height,color):
    def chunk(tag,data):
        return struct.pack(">I",len(data))+tag+data+struct.pack(">I",zlib.crc32(tag+data))
    header=struct.pack(">2I5B",width,height,8,2,0,0,0)
    data=zlib.compress((b"\x00"+bytes(color)*width)*height)
    return b"\x89PNG\r\n\x1a\n"+chunk(b"IHDR",header)+chunk(b"IDAT",data)+chunk(b"IEND",b"")


def region(ident,points,size,role="edit",intent="",refs=()):
    width,height=size
    return {"id":ident,"type":"lasso","role":role,"intent":intent,"referenceIds":list(refs),
            "points":[[round(x/width,6),round(y/height,6)] for x,y in points]}


def rectangle(ident,box,size,role="protect",intent=""):
    x,y,w,h=box
    return {"id":ident,"type":"rect","role":role,"intent":intent,
            "x":round(x/size[0],6),"y":round(y/size[1],6),"w":round(w/size[0],6),"h":round(h/size[1],6)}


def canvas_image(ident,title,contents,size,annotations=(),x=40,y=45,width=585):
    w,h=size
    return {"id":ident,"kind":"image","title":title,"src":"data:image/png;base64,"+base64.b64encode(contents).decode(),
            "x":x,"y":y,"w":width,"h":width*h/w,"pixelWidth":w,"pixelHeight":h,"annotations":list(annotations)}


def cases(browser):
    cup_size=(2048,2048)
    cup_path=Path("local-data/live-acceptance/ceramic-cup.png")
    person_size=(2048,1152)
    person_path=Path("local-data/live-game-prop/game-prop-pistol.png")
    cup=rgb_png(*cup_size,(192,196,195)) if FIXTURE else cup_path.read_bytes()
    person=rgb_png(*person_size,(170,174,184)) if FIXTURE else person_path.read_bytes()
    handle=[(1404,852),(1450,836),(1510,828),(1568,835),(1625,863),(1661,915),
            (1684,972),(1685,1031),(1666,1096),(1636,1144),(1599,1183),(1533,1236),
            (1470,1275),(1418,1308),(1376,1352),(1376,1302),(1389,1221),(1395,1130),(1403,1014)]
    hole=[(1404,998),(1433,943),(1478,905),(1529,894),(1575,909),(1607,941),
          (1622,985),(1615,1042),(1593,1087),(1559,1129),(1511,1165),(1458,1194),(1404,1214),(1390,1186)]
    cup_objects=[canvas_image("source","白釉杯原图",cup,cup_size,[
        region("handle",handle,cup_size,intent="仅将右侧杯把替换为深墨绿色亮釉，保持原有形状和高光。"),
        region("hole",hole,cup_size,"protect")])]
    ui_page=browser.new_page(viewport={"width":1280,"height":720})
    ui_page.set_content(UI)
    ui=ui_page.screenshot()
    button=ui_page.locator(".approve").bounding_box()
    label=ui_page.locator(".approve span").bounding_box()
    ui_page.close()
    ui_size=(1280,720)
    ui_objects=[canvas_image("source","交付审批设计稿",ui,ui_size,[
        rectangle("approve",tuple(button[key] for key in ("x","y","width","height")),ui_size,"edit",
                  "仅把右下绿色确认交付按钮的底色替换成珊瑚橙色，保留轮廓和黑色文字。"),
        rectangle("text",(label["x"]-1,label["y"]+1,label["width"]+2,label["height"]-2),ui_size)])]
    person_objects=[canvas_image("source","雨棚侦察员",person,person_size,[
        region("shoulder",[(464,559),(500,537),(566,531),(612,550),(630,584),(615,624),(583,653),(515,670),(480,646)],
               person_size,intent="将左侧肩部的深灰护甲面板改为暗铜色金属，沿用参考色和原有几何。",refs=["copper"]),
        region("forearm",[(970,568),(1023,545),(1114,546),(1148,561),(1134,605),(1096,626),(1004,637),(977,617)],
               person_size,intent="将前臂护板涂成低饱和深青蓝色，沿用参考色和原有几何。",refs=["teal"])]),
        canvas_image("copper","暗铜色参考",rgb_png(256,144,(170,104,72)),(256,144),x=655,y=45,width=155),
        canvas_image("teal","深青蓝参考",rgb_png(256,144,(32,107,130)),(256,144),x=655,y=151,width=155)]
    appearance=["product","产品图 · 墨绿杯把","只把右侧杯把改为深墨绿色亮釉，保留白色杯身、杯口、杯把内的灰色背景、光源与投影。",cup_objects]
    ui_case=["ui","UI · 珊瑚橙按钮","把右下「确认交付」按钮的荧绿色底色改为鲜明珊瑚橙。保持原尺寸、圆角、黑色文字及其它组件。",ui_objects]
    person_case=["person","人物 · 双区域配饰","按各区域和各自参考图更改肩甲与前臂护板材质和颜色。保护脸、手、其他服装、姿势、背景与画中游戏道具。",person_objects]
    return [appearance,ui_case,person_case]


def click(page,action):
    page.locator(f'button[data-act="{action}"]:visible').first.click()


def verify_archived(browser):
    """Re-decode the exported images and check the product's downloadable mask."""
    records = sorted(OUTPUT.glob("*/evidence.json"))
    if not records:
        raise SystemExit(f"No release evidence found in {OUTPUT}.")
    for record in records:
        out = record.parent
        evidence = json.loads(record.read_text(encoding="utf-8"))
        project_path = out / "input.canvas.json"
        project = json.loads(project_path.read_text(encoding="utf-8"))
        source = project["objects"][0]["src"]
        result = "data:image/png;base64," + base64.b64encode((out / "result.png").read_bytes()).decode()
        page = browser.new_page(viewport={"width":1440,"height":900},accept_downloads=True)
        try:
            page.route("**/api/jobs**", lambda route: route.abort())
            page.goto(URL)
            expect(page.locator("#save-state")).to_have_text("本地保存",timeout=20000)
            page.locator("#project-input").set_input_files(str(project_path))
            expect(page.locator("#project-name")).to_have_text(project["name"],timeout=20000)
            click(page,"request-preview")
            with page.expect_download() as downloaded:
                click(page,"download-mask")
            mask = "data:image/png;base64," + base64.b64encode(downloaded.value.path().read_bytes()).decode()
            measured = page.evaluate("""async ({source,result,mask,width,height}) => {
                async function pixels(src) {
                    const image = new Image();
                    image.src = src;
                    await image.decode();
                    if (image.width !== width || image.height !== height) throw Error('Image size mismatch');
                    const canvas = new OffscreenCanvas(width,height);
                    const context = canvas.getContext('2d',{willReadFrequently:true});
                    context.drawImage(image,0,0);
                    return context.getImageData(0,0,width,height).data;
                }
                const [before,after,selection] = await Promise.all([source,result,mask].map(pixels));
                let protectedPixels = 0, protectedChanges = 0, editablePixels = 0, changed = 0;
                for (let i=0; i<before.length; i+=4) {
                    const different = before[i] !== after[i] || before[i+1] !== after[i+1] ||
                        before[i+2] !== after[i+2] || before[i+3] !== after[i+3];
                    if (selection[i+3] === 0) {
                        protectedPixels++;
                        if (different) protectedChanges++;
                    } else {
                        editablePixels++;
                    }
                    if (different) changed++;
                }
                return {protectedPixels,protectedChanges,editablePixels,changed};
            }""", {"source":source,"result":result,"mask":mask,
                    "width":evidence["dimensions"][0],"height":evidence["dimensions"][1]})
            assert measured == evidence["job"]["precision"], (out.name, measured)
            assert measured["protectedChanges"] == 0 and measured["changed"] > 0
            print(f"{out.name}: {measured}", flush=True)
        finally:
            page.close()


def run_case(browser,spec,model):
    key,title,prompt,objects=spec
    suffix = "flash" if model=="seedream" else "seedream4"
    out=OUTPUT / f"{key}-{suffix}"
    out.mkdir(parents=True,exist_ok=True)
    source_project={"version":1,"id":key,"name":title,"updatedAt":1,"objects":objects,"jobs":[],"relations":[],
                    "settings":{"workspace":{"activeSource":"source","targetPinned":True,"prompt":prompt,"mode":"image.edit",
                                             "model":model,"ratio":"auto","expanded":True,"explicitRefs":[]}}}
    path=out/"input.canvas.json"
    path.write_text(json.dumps(source_project,ensure_ascii=False),encoding="utf-8")
    page=browser.new_page(viewport={"width":1440,"height":900},accept_downloads=True)
    try:
        page.set_default_timeout(12000)
        page.on("dialog",lambda dialog: dialog.accept() if dialog.type=="confirm" and "火山方舟" in dialog.message else dialog.dismiss())
        page.goto(URL)
        if FIXTURE:
            from workspace_fixtures import fresh_example
            fresh_example(page)
        expect(page.locator("#project-name")).to_have_text("空间改造实验")
        page.locator('#project-input').set_input_files(str(path))
        expect(page.locator("#project-name")).to_have_text(title,timeout=20000)
        expect(page.locator('#model')).to_have_value(model)
        click(page,"image-inspector")
        click(page,"selection-coverage")
        expect(page.locator("[data-coverage-editable]")).to_be_visible(timeout=16000)
        expect(page.locator("#save-state")).to_contain_text("本地保存",timeout=20000)
        page.screenshot(path=str(out/"selection.png"),animations="disabled")
        with page.expect_response(lambda response: response.request.method=="POST" and
                                  urlparse(response.url).path=="/api/jobs",timeout=30000) as admitted:
            click(page,"run")
        response=admitted.value
        job=response.json()
        if not response.ok:
            raise RuntimeError(f"Gateway rejected {title}: {job.get('error',response.status)}")
        payload=response.request.post_data_json
        assert payload["model"]==model and payload["operation"]=="image.edit"
        if key=="person":
            assert len(payload["imageAssets"])==4 and len(payload["bindings"])==2
            assert payload["referenceIds"][:2]==["copper","teal"]
            assert payload["referenceIds"][2].startswith("selection-guide")
            if payload.get("planVersion")==1:
                assert [binding["referenceSlots"] for binding in payload["bindings"]]==[[2],[3]]
            else:
                assert "参考图 2" in payload["bindings"][0]["intent"] and "参考图 3" in payload["bindings"][1]["intent"]
        deadline=monotonic()+160
        while job["status"]=="running" and monotonic()<deadline:
            page.wait_for_timeout(650)
            job=page.request.get(URL+"/api/jobs/"+job["id"]).json()
        print(f"{key}/{model}: {job['status']}; {job.get('providerRequestId')}",flush=True)
        if job["status"]!="success":
            raise RuntimeError(job.get("error") or "No completed model result.")
        expect(page.locator(".kind-image.selected .object-label")).to_contain_text("编辑版本",timeout=25000)
        result_id=page.locator(".kind-image.selected").get_attribute("data-obj")
        with page.expect_download() as downloaded:
            click(page,"export")
        result_path=out/"result.canvas.json"
        downloaded.value.save_as(result_path)
        project=json.loads(result_path.read_text(encoding="utf-8"))
        record=next(item for item in project["jobs"] if item.get("resultId")==result_id)
        image=next(item for item in project["objects"] if item["id"]==result_id)
        metrics=record["precision"]
        assert metrics["protectedChanges"]==0 and metrics["changed"]>0
        assert (image["pixelWidth"],image["pixelHeight"])==(objects[0]["pixelWidth"],objects[0]["pixelHeight"])
        prefix,data=image["src"].split(",",1)
        assert prefix=="data:image/png;base64"
        (out/"result.png").write_bytes(base64.b64decode(data,validate=True))
        (out/"evidence.json").write_text(json.dumps({"case":key,"model":model,"job":record,
            "bindings":payload["bindings"],"dimensions":[image["pixelWidth"],image["pixelHeight"]]},
            ensure_ascii=False,indent=2),encoding="utf-8")
        click(page,"image-inspector")
        page.locator('[data-tab="versions"]').click()
        page.locator(f'[data-compare="{result_id}"]').click()
        expect(page.locator("#compare-stats")).to_contain_text("· 0 个保护像素变化")
        expect(page.locator("#toast")).to_be_hidden(timeout=5000)
        page.screenshot(path=str(out/"inspector.png"),animations="disabled")
    finally:
        page.close()


OUTPUT.mkdir(parents=True,exist_ok=True)
with sync_playwright() as runtime:
    launch={"headless":True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"]=os.environ["CHROMIUM_PATH"]
    browser=runtime.chromium.launch(**launch)
    if ARCHIVED:
        verify_archived(browser)
        browser.close()
        raise SystemExit(0)
    preflight=browser.new_page()
    response=preflight.request.get(URL+"/api/models")
    if (response.headers.get("x-zeno-fixture")=="1")!=FIXTURE:
        raise SystemExit("Fixture and live modes must use their respective servers.")
    if not FIXTURE:
        actual={item["id"]:item["remaining"] for item in response.json() if item["ready"] and item["id"]!="mock"}
        required={"seedream-4":3,**({"seedream":1} if FLASH else {})}
        if actual!=required:
            raise SystemExit(f"Enable exactly the authorized model limits: {required}. The gateway reported {actual}.")
    preflight.close()
    specs=cases(browser)
    plan=[(spec,"seedream-4") for spec in specs]
    if FLASH:
        plan.append((specs[-1],"seedream"))
    failures=[]
    for spec, model in plan:
        try:
            run_case(browser,spec,model)
        except Exception as error:
            failures.append(f"{spec[0]}/{model}: {error}")
            print(failures[-1],flush=True)
    browser.close()
    if failures:
        raise SystemExit("\n".join(failures))
    print("Release image cases finished.",flush=True)
