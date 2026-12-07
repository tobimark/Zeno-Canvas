"""State and recovery transaction matrix. Ordinary mode or the local test fixture only."""
import base64
import hashlib
import json
import os
from pathlib import Path
from urllib.parse import urlparse

from playwright.sync_api import expect, sync_playwright


MODE = os.environ.get("ZENO_R2_MODE", "local")
URL = os.environ.get("CANVAS_URL", "http://127.0.0.1:4173").rstrip("/")
ADDRESS = urlparse(URL)
assert MODE in {"local", "fixture", "extension"} and ADDRESS.scheme == "http" and ADDRESS.hostname in {"127.0.0.1", "localhost"}
OUT = Path(os.environ.get("ZENO_R2_OUTPUT", "test-results/g1-r2/candidate"))
OUT.mkdir(parents=True, exist_ok=True)
VIEWPORT = {"width": 1440, "height": 900}
EVIDENCE = {}


def click(page, action):
    page.locator(f'button[data-act="{action}"]:visible').first.click()


def saved(page):
    expect(page.locator("#save-state")).to_have_text("本地保存", timeout=25000)


def boot(browser):
    context = browser.new_context(viewport=VIEWPORT, accept_downloads=True)
    page = context.new_page()
    page.goto(URL)
    expect(page.locator('[data-obj="source"]')).to_be_visible(timeout=20000)
    saved(page)
    return page


def formal(page, ident=None):
    return page.evaluate("""async id => {
        const {loadProjectEntry}=await import('/src/storage.js');
        const {packProject}=await import('/src/project-file.js');
        const {project,revision,recovery}=await loadProjectEntry(id??undefined);
        return {revision,recovery,project:packProject(project).project};
    }""", ident)


def status(page):
    return formal(page)["project"]["jobs"][-1]


def context_text(page, value):
    if not page.locator("#composer").is_visible():
        click(page,"composer")
    click(page,"reference-menu")
    click(page,"creative-context")
    page.locator("#creative-context").fill(value)
    page.locator("#context-form button").click()
    saved(page)


def export(page, name):
    with page.expect_download() as downloaded:
        click(page,"export")
    path=OUT/name
    downloaded.value.save_as(path)
    return path


def set_file(page, doc):
    page.locator("#project-input").set_input_files({
        "name":"integrity.canvas.json","mimeType":"application/json","buffer":json.dumps(doc).encode()
    })


def import_doc(page, doc):
    set_file(page,doc)
    expect(page.locator("#project-name")).to_have_text(doc["name"],timeout=20000)
    saved(page)


def demo(page):
    return page.evaluate("async()=> (await import('/src/model.js')).demoProject()")


def draw_region(page, action=None, target="source"):
    if action:
        page.locator(f'#inspector button[data-act="{action}"]').click()
    if page.locator('[data-anno="rect"]:visible').count():
        page.locator('[data-anno="rect"]').click()
    bounds=page.locator(f'[data-obj="{target}"]').bounding_box()
    page.mouse.move(bounds["x"]+bounds["width"]*.39,bounds["y"]+bounds["height"]*.51)
    page.mouse.down()
    page.mouse.move(bounds["x"]+bounds["width"]*.66,bounds["y"]+bounds["height"]*.72,steps=6)
    page.mouse.up()


def edit_area(page, intent, reference=True):
    page.locator('[data-region="0"]').click()
    page.locator("#region-intent").fill(intent)
    if reference:
        page.locator('input[name="region-ref"][value="ref1"]').check()
    page.locator("#region-form button[type=submit]").click()
    saved(page)


def compare(page, ident):
    # A history read must have a separate lifecycle from the current source selection.
    if not page.locator("#inspector").is_visible():
        click(page,"panel")
    page.locator('[data-tab="versions"]').click()
    page.locator(f'[data-compare="{ident}"]').click()
    expect(page.locator("#compare-stats")).to_contain_text("0 个保护像素变化")


def original_source(doc):
    return next(object for object in doc["objects"] if object["id"]=="source")


def draft_matrix(browser):
    page=boot(browser)
    context_text(page,"历史约束")
    click(page,"run")
    expect(page.locator(".result-badge")).to_be_visible()
    saved(page)
    result=status(page)["resultId"]
    click(page,"image-inspector")
    page.locator('[data-tab="versions"]').click()
    page.locator('[data-version="source"]').click()
    page.locator('[data-tab="image"]').click()
    edit_area(page,"新稿区域 · 保留原木")
    draw_region(page,"protect-region")
    page.keyboard.press("Escape")
    saved(page)
    context_text(page,"正式约束 · 保留木纹")
    page.reload()
    saved(page)
    base=formal(page)
    assert sum(a.get("role")=="protect" for a in original_source(base["project"])["annotations"])==1
    assert original_source(base["project"])["annotations"][0]["referenceIds"]==["ref1"]
    before_export=export(page,"official-before.json").read_bytes()
    compare(page,result)
    page.locator('[data-compare-view="revise"]').click()
    expect(page.locator("#hint-bar")).to_contain_text("历史修订草稿")
    page.locator("#draft-context").check()
    draw_region(page,"edit-image")
    edit_area(page,"只存在于草稿中的指令")
    page.locator("#viewport").focus()
    page.keyboard.press("Control+z")
    assert formal(page)==base
    page.keyboard.press("Control+y")
    assert formal(page)==base
    assert export(page,"official-during-draft.json").read_bytes()==before_export
    page.screenshot(path=str(OUT/"history-draft.png"))
    page.keyboard.press("Escape")
    assert formal(page)==base
    assert export(page,"official-after-escape.json").read_bytes()==before_export
    compare(page,result)
    page.locator('[data-compare-view="revise"]').click()
    page.reload()
    saved(page)
    expect(page.locator("#draft-context")).to_have_count(0)
    assert formal(page)==base

    compare(page,result)
    page.locator('[data-compare-view="revise"]').click()
    page.locator("#draft-context").check()
    click(page,"apply-revision")
    saved(page)
    applied=formal(page)
    branch=next(item for item in applied["project"]["objects"] if item.get("restoredFrom")=="source")
    assert branch["revisionContext"]=="历史约束"
    assert applied["project"]["settings"]["creativeContext"]=="正式约束 · 保留木纹"
    assert original_source(applied["project"])==original_source(base["project"])
    assert applied["revision"]==base["revision"]+1
    page.locator("#viewport").focus()
    page.keyboard.press("Control+z")
    saved(page)
    assert formal(page)["project"]["objects"]==base["project"]["objects"]
    page.keyboard.press("Control+y")
    saved(page)
    assert any(item["id"]==branch["id"] for item in formal(page)["project"]["objects"])

    latest=formal(page)
    click(page,"project-menu")
    click(page,"checkpoint")
    expect(page.locator("#save-state")).to_have_text("只读恢复")
    expect(page.locator("#hint-bar")).to_contain_text("检查点")
    assert formal(page)==latest
    page.screenshot(path=str(OUT/"checkpoint-preview.png"))
    click(page,"project-menu")
    click(page,"current-project")
    saved(page)
    assert formal(page)==latest
    expect(page.locator('[data-act="undo"]')).to_be_enabled()
    page.locator("#viewport").focus()
    page.keyboard.press("Control+z")
    saved(page)
    assert formal(page)["project"]["objects"]==base["project"]["objects"]
    page.keyboard.press("Control+y")
    saved(page)
    assert formal(page)["project"]["objects"]==latest["project"]["objects"]
    EVIDENCE["draft"]={"unchangedRevision":base["revision"],"appliedRevision":applied["revision"],
                       "officialAreaCount":len(original_source(base["project"])["annotations"]),
                       "optionalContextScope":"branch","formalExportUnchanged":True,"checkpointRetainsUndo":True}
    page.context.close()


def gesture_matrix(browser):
    page=boot(browser)
    base=formal(page)
    source=page.locator('[data-obj="source"]')
    rect=source.bounding_box()
    page.mouse.move(rect["x"]+rect["width"]*.2,rect["y"]+rect["height"]*.25)
    page.mouse.down()
    page.mouse.move(rect["x"]+rect["width"]*.45,rect["y"]+rect["height"]*.33,steps=8)
    assert source.bounding_box()["x"]>rect["x"]+20
    # Export during a held pointer. Geometry preview is visible but the document is unchanged.
    with page.expect_download() as download:
        page.evaluate("document.querySelector('button[data-act=export]').click()")
    snapshot=json.loads(Path(download.value.path()).read_bytes())
    original=original_source(base["project"])
    assert original_source(snapshot)["x"]==original["x"]
    assert formal(page)==base
    page.keyboard.press("Escape")
    page.mouse.up()
    assert abs(source.bounding_box()["x"]-rect["x"])<1
    assert formal(page)==base

    page.locator("#viewport").focus()
    page.keyboard.press("t")
    page.mouse.click(180,160)
    expect(page.get_by_role("dialog",name="编辑对象")).to_be_visible()
    page.locator("#edit-title").fill("未确认新增")
    page.keyboard.press("Escape")
    assert formal(page)==base
    page.mouse.click(180,160)
    page.locator("#edit-title").fill("正式文字卡")
    page.locator('#edit-form button[type="submit"]').click()
    saved(page)
    after=formal(page)
    assert after["revision"]==base["revision"]+1
    assert any(item.get("title")=="正式文字卡" for item in after["project"]["objects"])
    EVIDENCE["gesture"]={"exportDuringDrag":True,"cancelledDrag":True,"cancelledNewText":True}
    page.context.close()


def image_package(doc, png, width, height):
    key="image/png:"+hashlib.sha256(png).hexdigest()
    o=original_source(doc)
    del o["src"]
    o.update(assetKey=key,pixelWidth=width,pixelHeight=height)
    manifest=json.dumps({"project":doc,"assets":[{"key":key,"size":len(png)}]}).encode()
    return b"ZENO-PROJECT/1\n"+len(manifest).to_bytes(4,"big")+manifest+png


def recovery_matrix(browser):
    page=boot(browser)
    click(page,"run")
    expect(page.locator(".result-badge")).to_be_visible()
    saved(page)
    project=formal(page)
    path=export(page,"good-backup.json")
    original=json.loads(path.read_bytes())
    original["name"]="同键共享项目"
    import_doc(page,original)
    copied=formal(page)
    key=copied["project"]["versions"][copied["project"]["jobs"][0]["resultId"]]["assetKey"]
    # Preserve the key, corrupt only the stored value. This must not be hidden by a live object URL.
    page.evaluate("""async key=>{
        const db=await new Promise(resolve=>{const request=indexedDB.open('intelligence-canvas');request.onsuccess=()=>resolve(request.result);});
        const tx=db.transaction('assets','readwrite');
        tx.objectStore('assets').put(new Blob(['invalid-content'],{type:'image/png'}),key);
        await new Promise(resolve=>tx.oncomplete=resolve);
        db.close();
    }""",key)
    assert page.evaluate("""async id=>{
        try {await (await import('/src/storage.js')).loadProjectEntry(id,{strict:true});return false;}
        catch {return true;}
    }""",copied["project"]["id"])

    original["name"]="候选修复备份"
    page.evaluate("""() => {
        const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(value,key){
            if (this.name==='assets') {
                this.transaction.abort();
                throw new DOMException('fixture interrupted repair','QuotaExceededError');
            }
            return put.call(this,value,key);
        };
        window.stopWriteFailure=()=>{IDBObjectStore.prototype.put=put;};
    }""")
    set_file(page,original)
    expect(page.locator("#toast")).to_contain_text("fixture interrupted repair")
    assert page.locator("#project-name").inner_text()=="同键共享项目"
    assert page.evaluate("""async()=>!(await (await import('/src/storage.js')).listProjects()).some(p=>p.name==='候选修复备份')""")
    page.evaluate("window.stopWriteFailure()")
    page.reload()
    expect(page.locator("#save-state")).to_have_text("只读恢复")
    import_doc(page,original)
    fixed=formal(page)
    page.reload()
    saved(page)
    assert formal(page)==fixed
    for old in [project,copied]:
        reopened=formal(page,old["project"]["id"])
        assert reopened==old

    live=fixed
    invalid=demo(page)
    invalid["name"]="不可解码的旧文件"
    original_source(invalid)["src"]="data:image/png;base64,"+base64.b64encode(b"not-a-png").decode()
    set_file(page,invalid)
    expect(page.locator("#toast")).to_contain_text("原始设计")
    assert formal(page)==live
    png_url=page.evaluate("""()=>{
        const c=document.createElement('canvas');c.width=16;c.height=8;
        c.getContext('2d').fillRect(0,0,16,8);return c.toDataURL();
    }""")
    png=base64.b64decode(png_url.split(",")[1])
    wrong=demo(page)
    wrong["name"]="摘要正确但尺寸不符"
    package=image_package(wrong,png,15,8)
    page.locator("#project-input").set_input_files({"name":"wrong.zeno","mimeType":"application/octet-stream","buffer":package})
    expect(page.locator("#toast")).to_contain_text("实际尺寸 16×8")
    assert formal(page)==live
    click(page,"import-readable")
    expect(page.locator("#project-name")).to_have_text("摘要正确但尺寸不符 · 可读素材副本")
    saved(page)
    assert len(formal(page)["project"]["objects"])==8
    assert formal(page,live["project"]["id"])==live
    EVIDENCE["recovery"]={"sharedProjectsRepaired":2,"coldRead":True,"abortedImportAtomic":True,
                          "badInlineRejected":True,"verifiedHashWrongDimensionsRejected":True,"explicitRescue":True}
    page.context.close()


def fill_objects(doc,count):
    doc["objects"] += [dict(kind="rect",title="容量样本",x=5,y=5,w=2,h=2,id=f"fill{i}")
                       for i in range(count-len(doc["objects"]))]


def approve_fixture(dialog):
    if dialog.type=="confirm" and any(provider in dialog.message for provider in ("火山方舟","OpenAI")):
        dialog.accept()
    else:
        dialog.dismiss()


def submit(page,model,prompt):
    page.select_option("#model",model)
    page.locator("#prompt").fill(prompt)
    with page.expect_response(lambda response: response.status==202 and urlparse(response.url).path=="/api/jobs") as admitted:
        click(page,"run")
    return admitted.value.request.post_data_json["id"]


def capacity_matrix(browser):
    page=boot(browser)
    page.on("dialog",approve_fixture)
    doc=demo(page);doc["name"]="图像结果容量 1,999"
    fill_objects(doc,1999)
    import_doc(page,doc)
    posts=[];downloads=[]
    page.on("request",lambda req:posts.append(req.post_data_json["id"])
            if req.method=="POST" and urlparse(req.url).path=="/api/jobs" else None)
    page.on("response",lambda response:downloads.append(response.status) if response.url.endswith("/result") else None)
    release=[False]
    page.route("**/api/jobs/**",lambda route:route.continue_() if release[0] else
               route.fulfill(status=200,json={"status":"running"}))
    identifier=submit(page,"seedream-4","容量期间完成")
    page.locator("#viewport").focus()
    page.keyboard.press("Control+d")
    saved(page)
    assert len(formal(page)["project"]["objects"])==2000
    release[0]=True
    expect(page.locator(".job-status.ready")).to_have_text("待放置",timeout=20000)
    saved(page)
    held=status(page)
    assert held["request"]["id"]==identifier and held["output"]["image"]["assetKey"]
    export_path=export(page,"pending-backup.json")
    archive=json.loads(export_path.read_bytes())
    assert archive["jobs"][-1]["output"]["image"]["src"].startswith("data:image/png;")
    page.reload()
    saved(page)
    assert status(page)==held
    click(page,"panel")
    page.locator('[data-tab="jobs"]').click()
    page.screenshot(path=str(OUT/"capacity-ready-reopened.png"))
    page.locator('[data-tab="objects"]').click()
    page.locator('[data-focus="fill0"]').click()
    page.keyboard.press("Delete")
    saved(page)
    page.locator('[data-tab="jobs"]').click()
    page.locator("[data-place]").click()
    expect(page.locator(".job-status.success")).to_have_text("已完成")
    saved(page)
    placed=formal(page)["project"]
    assert len(placed["objects"])==2000 and len(placed["jobs"])==1
    assert placed["jobs"][0]["request"]["id"]==identifier and placed["jobs"][0]["precision"]["protectedChanges"]==0
    assert posts==[identifier] and downloads==[200]
    independent=boot(browser)
    independent.locator("#project-input").set_input_files(export_path)
    expect(independent.locator("#project-name")).to_have_text(doc["name"],timeout=20000)
    saved(independent)
    assert status(independent)["output"]["image"]["assetKey"]==held["output"]["image"]["assetKey"]
    independent.context.close()
    EVIDENCE["capacity-image"]={"requestId":identifier,"post":len(posts),"resultGets":len(downloads),
                                "readyAfterColdReload":True,"backupRestored":True,"placedObjects":len(placed["objects"])}
    page.context.close()

    page=boot(browser);page.on("dialog",approve_fixture)
    doc=demo(page);doc["name"]="多节点容量边界"
    fill_objects(doc,1998);import_doc(page,doc)
    page.locator("[data-remove-ref]").first.click()
    page.select_option("#model","openai-text");page.select_option("#mode","diagram")
    identifier=submit(page,"openai-text","生成三个可编辑节点")
    expect(page.locator(".job-status.ready")).to_have_text("待放置",timeout=20000)
    saved(page)
    output=status(page)["output"]
    assert output["type"]=="nodes" and len(output["nodes"])==3
    page.locator("[data-copy-output]").click()
    expect(page.locator("#project-name")).to_contain_text("任务结果")
    saved(page)
    assert status(page)["request"]["id"]==identifier and status(page)["status"]=="success"
    assert len(formal(page)["project"]["objects"])==4
    EVIDENCE["capacity-nodes"]={"readyNodes":3,"placedInNewProject":4}
    page.context.close()

    page=boot(browser);page.on("dialog",approve_fixture)
    doc=demo(page);doc["name"]="版本上限就绪结果"
    source=original_source(doc)
    doc["versions"]={source["id"]:source}
    doc["versions"].update({f"old{index}":{**source,"id":f"old{index}"} for index in range(3999)})
    import_doc(page,doc)
    submit(page,"seedream-4","达到版本上限")
    expect(page.locator(".job-status.ready")).to_have_text("待放置",timeout=20000)
    saved(page)
    assert len(formal(page)["project"]["versions"])==4000
    EVIDENCE["capacity-versions"]={"priorVersions":4000,"durableReady":status(page)["status"]=="ready"}
    page.context.close()


def background_matrix(browser):
    page=boot(browser)
    page.on("dialog",approve_fixture)
    context_text(page,"背景任务不能采用草稿约束")
    click(page,"run")
    expect(page.locator(".result-badge")).to_be_visible(timeout=12000)
    saved(page)
    historical=status(page)["resultId"]
    click(page,"image-inspector")
    edit_area(page,"保留历史参考")
    selected=page.locator(".kind-image.selected").get_attribute("data-obj")
    draw_region(page,"protect-region",selected)
    page.keyboard.press("Escape")
    saved(page)
    draw_region(page,"edit-image",selected)
    page.keyboard.press("Escape")
    saved(page)
    live=formal(page)
    regions=next(o["annotations"] for o in live["project"]["objects"] if o["id"]==selected)
    assert len(regions)==3 and regions[0]["intent"]=="保留历史参考" and regions[0]["referenceIds"]==["ref1"]
    assert any(area.get("role")=="protect" for area in regions)
    EVIDENCE["region-append"]={"confirmedIntent":regions[0]["intent"],"references":regions[0]["referenceIds"],
                              "retainedRegions":len(regions)}

    allow=[False]
    page.route("**/api/jobs/**",lambda route:route.continue_() if allow[0] else
               route.fulfill(status=200,json={"status":"running"}))
    identifier=submit(page,"seedream-4","从后台落图")
    compare(page,historical)
    page.locator('[data-compare-view="revise"]').click()
    edit_area(page,"只能留在临时草稿")
    allow[0]=True
    expect(page.locator(".kind-image")).to_have_count(5,timeout=20000)
    expect(page.locator("#hint-bar")).to_contain_text("历史修订草稿")
    saved(page)
    finished=formal(page)
    assert finished["project"]["jobs"][-1]["request"]["id"]==identifier
    assert finished["project"]["jobs"][-1]["status"]=="success"
    assert "只能留在临时草稿" not in json.dumps(finished,ensure_ascii=False)
    page.keyboard.press("Escape")
    assert formal(page)==finished
    EVIDENCE["background"]={"jobPublishedWhileDraftOpen":True,"draftExcludedFromSave":True}
    page.context.close()


def extension_matrix(browser):
    page=boot(browser)
    page.on("dialog",lambda dialog:dialog.accept() if dialog.type=="confirm" and "测试扩展" in dialog.message else dialog.dismiss())
    page.locator("[data-remove-ref]").first.click()
    page.select_option("#mode","diagram")
    identifier=submit(page,"fixture-blueprint","通过扩展适配器生成节点")
    expect(page.locator(".frame-title").get_by_text("测试扩展 · 已回写")).to_be_visible(timeout=20000)
    saved(page)
    page.reload()
    expect(page.locator(".kind-rect").get_by_text("入口")).to_be_visible()
    assert status(page)["request"]["id"]==identifier
    assert status(page)["providerRequestId"]=="fixture-blueprint-wire"
    EVIDENCE["extension"]={"model":"fixture-blueprint","gatewayWire":"blueprint","coldReload":True}
    page.context.close()


with sync_playwright() as runtime:
    launch={"headless":True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"]=os.environ["CHROMIUM_PATH"]
    browser=runtime.chromium.launch(**launch)
    preflight=browser.new_page()
    response=preflight.request.get(URL+"/api/models",max_redirects=0)
    assert response.ok and response.headers.get("x-zeno-fixture")=={"fixture":"1","extension":"extension","local":None}[MODE]
    if MODE=="local":
        assert not any(item["ready"] and item["id"]!="mock" for item in response.json())
    preflight.context.close()
    if MODE=="fixture":
        capacity_matrix(browser)
        background_matrix(browser)
    elif MODE=="extension":
        extension_matrix(browser)
    else:
        draft_matrix(browser)
        gesture_matrix(browser)
        recovery_matrix(browser)
    browser.close()
    (OUT/("integrity-"+MODE+".json")).write_text(json.dumps(EVIDENCE,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(EVIDENCE,ensure_ascii=False),flush=True)
