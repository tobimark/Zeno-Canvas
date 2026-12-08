"""Assert G1 fixes in Chrome with a local, credential-free server."""
import json
import os
import base64
from http.server import BaseHTTPRequestHandler,ThreadingHTTPServer
from pathlib import Path
from subprocess import run
from sys import executable
from urllib.parse import urlparse
from threading import Thread

from playwright.sync_api import expect, sync_playwright
from browser_fixtures import legacy_edit_project, write_backup_image


MODE = os.environ.get("ZENO_R1_MODE", "local")
URL = os.environ.get("CANVAS_URL", "http://127.0.0.1:4173/").rstrip("/")
assert urlparse(URL).scheme == "http" and urlparse(URL).hostname in {"127.0.0.1", "localhost"}
OUT = Path(os.environ.get("ZENO_R1_OUTPUT", "test-results/g1-r1/candidate"))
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
    expect(page.locator('[data-obj="source"]')).to_be_visible()
    saved(page)
    return page


def store(page, ident=None):
    return page.evaluate("""async id => {
        const {loadProjectEntry}=await import('/src/storage.js');
        const {project,revision,recovery}=await loadProjectEntry(id??undefined);
        return {id:project.id,name:project.name,revision,recovery,objects:project.objects.length,
          jobs:project.jobs.length,versions:Object.keys(project.versions).length,context:project.settings.creativeContext,
          assetCount:new Set(project.objects.filter(o=>o.kind==='image').map(o=>o.src)).size};
    }""", ident)


def set_context(page, value):
    if not page.locator("#composer").is_visible():
        click(page,"composer")
    click(page,"reference-menu")
    click(page,"creative-context")
    page.locator("#creative-context").fill(value)
    page.locator("#context-form button").click()


def draw_rect(page):
    page.keyboard.press("r")
    page.mouse.move(190,130)
    page.mouse.down()
    page.mouse.move(250,180)
    page.mouse.up()


def new_empty(page):
    click(page,"project-menu")
    click(page,"new-project")
    expect(page.locator("#project-name")).to_have_text("未命名画布")
    saved(page)


def project_input(page, name, project):
    page.locator("#project-input").set_input_files({
        "name":name+".canvas.json","mimeType":"application/json","buffer":json.dumps(project).encode()
    })
    expect(page.locator("#project-name")).to_have_text(project["name"])


def export(page, destination):
    with page.expect_download() as downloaded:
        click(page,"export")
    downloaded.value.save_as(destination)
    return downloaded.value.suggested_filename


def local_cases(browser):
    a=boot(browser)
    stale=a.context.new_page()
    stale.goto(URL)
    saved(stale)
    set_context(a,"来自 A 的项目约束")
    click(a,"run")
    expect(a.locator(".result-badge")).to_be_visible()
    saved(a)
    before=store(a)
    click(stale,"zoom-in")
    assert store(a)==before
    set_context(stale,"来自 B 的并行项目约束")
    expect(stale.locator("#project-name")).to_contain_text("冲突副本")
    saved(stale)
    fork=store(stale)
    assert fork["id"]!=before["id"] and fork["context"]=="来自 B 的并行项目约束"
    assert store(a,before["id"])==before
    a.reload()
    saved(a)
    assert store(a)==before
    stale.reload()
    saved(stale)
    assert store(stale)==fork
    EVIDENCE["G1-01"]={"original":before,"conflict":fork}
    stale.screenshot(path=str(OUT/"conflict-copy.png"))
    a.context.close()

    a=boot(browser)
    new_empty(a)
    expect(a.locator("#empty-canvas")).to_be_visible()
    a.screenshot(path=str(OUT/"empty-canvas.png"))
    click(a,"settings")
    click(a,"model-setup")
    expect(a.get_by_role("dialog",name="本机模型配置")).to_be_visible()
    a.screenshot(path=str(OUT/"model-setup.png"))
    click(a,"close-modal")
    click(a,"dismiss-empty")
    expect(a.locator("#empty-canvas")).to_be_hidden()
    draw_rect(a)
    for _ in range(11):
        a.keyboard.press("Control+a")
        a.keyboard.press("Control+d")
    expect(a.locator("#toast")).to_contain_text("超过 2,000")
    saved(a)
    assert store(a)["objects"]==1024
    a.reload()
    expect(a.locator(".kind-rect")).to_have_count(1024)
    saved(a)

    # A legacy edition wrote beyond the object cap before the loader rejected it.
    legacy=a.evaluate("""async () => {
        const {emptyProject}=await import('/src/model.js');
        const p=emptyProject();
        p.name='G1 旧超限项目';
        p.objects=Array.from({length:2048},(_,i)=>({id:'s'+i,kind:'rect',x:i%32*20,y:Math.floor(i/32)*20,w:10,h:10}));
        return p;
    }""")
    project_input(a,"oversize-legacy",legacy)
    expect(a.locator("#save-state")).to_have_text("只读恢复")
    expect(a.locator(".kind-rect")).to_have_count(2048)
    path=OUT/"rescued.canvas.json"
    export(a,path)
    assert len(json.loads(path.read_bytes())["objects"])==2048
    EVIDENCE["G1-02"]={"accepted":1024,"rescuedReadonly":2048}
    a.context.close()

    a=boot(browser)
    new_empty(a)
    cup=write_backup_image(OUT/"backup-source-2048.png")
    a.locator("#image-input").set_input_files(cup)
    expect(a.locator(".kind-image")).to_have_count(1)
    for _ in range(5):
        a.keyboard.press("Control+a")
        a.keyboard.press("Control+d")
    saved(a)
    assert store(a)["objects"]==32
    path=OUT/"32-images.zeno"
    assert export(a,path).endswith(".zeno")
    q=boot(browser)
    q.locator("#project-input").set_input_files(path)
    expect(q.locator(".kind-image")).to_have_count(32)
    saved(q)
    q.reload()
    expect(q.locator(".kind-image")).to_have_count(32)
    assert store(q)["assetCount"]==1
    measured=q.evaluate("""async () => {
        const {loadProject}=await import('/src/storage.js');
        const {assetForURL}=await import('/src/assets.js');
        const p=await loadProject();
        return assetForURL(p.objects[0].src).key.split(':')[1];
    }""")
    from hashlib import sha256
    assert measured==sha256(cup.read_bytes()).hexdigest()
    corrupted=bytearray(path.read_bytes())
    corrupted[-1]^=1
    q.locator("#project-input").set_input_files({
        "name":"corrupted.zeno","mimeType":"application/octet-stream","buffer":bytes(corrupted)
    })
    expect(q.locator("#toast")).to_contain_text("校验失败")
    assert store(q)["objects"]==32
    old=OUT/"alpha2-large.canvas.json"
    inline="data:image/png;base64,"+base64.b64encode(cup.read_bytes()).decode()
    with old.open("w",encoding="utf-8") as file:
        file.write('{"version":1,"id":"oversize","name":"旧版 32 实例备份","objects":[')
        for i in range(32):
            if i:file.write(",")
            json.dump(dict(id=f"old-{i}",kind="image",title='带引号的 "src": 文本',x=i*80,y=0,w=70,h=70,
                           pixelWidth=2048,pixelHeight=2048,src=inline),file)
        file.write("]}")
    assert old.stat().st_size>100*1024**2
    q.locator("#project-input").set_input_files(old)
    expect(q.locator("#project-name")).to_have_text("旧版 32 实例备份",timeout=30000)
    expect(q.locator(".kind-image")).to_have_count(32)
    saved(q)
    assert store(q)["assetCount"]==1
    EVIDENCE["G1-03"]={"objects":32,"uniqueAssets":1,"packedBytes":path.stat().st_size,
                       "legacyBytes":old.stat().st_size,"assetSha256":measured}
    q.context.close()
    a.context.close()

    a=boot(browser)
    initial=store(a)
    set_context(a,"有效检查点")
    saved(a)
    good=store(a)
    # Force a write failure after the transaction opens, before anything is published.
    a.evaluate("""() => {
        const put=IDBObjectStore.prototype.put;
        IDBObjectStore.prototype.put=function(value,key){
            if (this.name==='projects' && String(key).startsWith('project:') &&
                value?.project?.settings?.creativeContext==='额度耗尽写入') {
                this.transaction.abort();
                throw new DOMException('fixture quota','QuotaExceededError');
            }
            return put.call(this,value,key);
        };
    }""")
    set_context(a,"额度耗尽写入")
    expect(a.locator("#save-state")).to_have_text("保存失败")
    assert store(a)==good
    path=OUT/"unsaved-recovery.canvas.json"
    export(a,path)
    assert json.loads(path.read_bytes())["settings"]["creativeContext"]=="额度耗尽写入"
    a.context.close()

    a=boot(browser)
    set_context(a,"检查点保留")
    saved(a)
    click(a,"run")
    expect(a.locator(".result-badge")).to_be_visible()
    saved(a)
    await_name=a.locator("#project-name").inner_text()
    a.evaluate("""async () => {
        const {loadProject}=await import('/src/storage.js');
        const {assetForURL}=await import('/src/assets.js');
        const p=await loadProject();
        const key=assetForURL(p.objects.find(o=>o.mock).src).key;
        let request=indexedDB.open('intelligence-canvas',2);
        const db=await new Promise(resolve=>request.onsuccess=()=>resolve(request.result));
        await new Promise(resolve=>{
            const tx=db.transaction('assets','readwrite');
            tx.objectStore('assets').delete(key);
            tx.oncomplete=resolve;
        });
        db.close();
    }""")
    a.reload()
    expect(a.locator("#save-state")).to_have_text("只读恢复")
    assert a.locator("#project-name").inner_text()==await_name
    assert store(a)["context"]=="检查点保留" and store(a)["jobs"]==0
    EVIDENCE["recovery"]={"revisionBeforeAbort":good["revision"],"initial":initial["revision"],
                         "checkpoint":store(a)}
    a.context.close()
    posts=[]
    class NonFixture(BaseHTTPRequestHandler):
        def log_message(self,*_args):
            pass

        def do_GET(self):
            self.send_response(200)
            self.send_header("Content-Type","application/json")
            self.end_headers()
            self.wfile.write(b'[{"id":"seedream-4","ready":true,"remaining":5}]')

        def do_POST(self):
            posts.append(self.path)
            self.send_error(403)

    with ThreadingHTTPServer(("127.0.0.1",0),NonFixture) as server:
        thread=Thread(target=server.serve_forever,daemon=True)
        thread.start()
        try:
            process=run([executable,"tests/browser_gateway.py"],text=True,capture_output=True,timeout=25,
                        env={**os.environ,"CANVAS_URL":f"http://127.0.0.1:{server.server_port}"})
            assert process.returncode!=0 and "No jobs submitted" in process.stderr
        finally:
            server.shutdown()
            thread.join()
    assert not posts
    EVIDENCE["G1-11"]={"nonFixtureRefused":True,"posts":len(posts)}


def fixture_cases(browser):
    page=boot(browser)
    dialogs=[]
    def approve(dialog):
        if dialog.type=="confirm" and "火山方舟" in dialog.message:
            dialogs.append(dialog.message)
            dialog.accept()
        else:
            dialog.dismiss()
    page.on("dialog",approve)
    incoming=[]
    page.on("request",lambda req: incoming.append(req.post_data_json) if req.method=="POST" and urlparse(req.url).path=="/api/jobs" else None)
    demo=page.evaluate("async()=> (await import('/src/model.js')).demoProject()")
    demo["name"]="G1 区域编译复验"
    source=next(obj for obj in demo["objects"] if obj["id"]=="source")
    regions=[dict(id=str(i),role="edit",type="rect",x=(i%7)*.13,y=(i//7)*.15,w=.09,h=.09,intent="区域"+str(i)) for i in range(21)]
    regions[0].update(intent="长"*160,referenceIds=["ref1"])
    demo["settings"]["workspace"]=dict(activeSource="source",expanded=True,mode="image.edit",prompt="仅修改指定范围",model="seedream-4")

    source["annotations"]=regions
    project_input(page,"over-limit",demo)
    saved(page)
    click(page,"run")
    expect(page.locator("#toast")).to_contain_text("20 条区域绑定")
    assert not dialogs and not incoming
    demo["name"]+=" · 冲突"
    source["annotations"]=[regions[0],{**regions[1],"x":0}]
    project_input(page,"overlap",demo)
    saved(page)
    click(page,"run")
    expect(page.locator("#toast")).to_contain_text("范围可能重叠")
    assert not dialogs and not incoming
    demo["name"]+=" · 有效"
    source["annotations"]=regions[:20]
    project_input(page,"exact-limit",demo)
    saved(page)
    click(page,"request-preview")
    assert "参考图 2" in page.locator(".modal-body pre").last.text_content()
    click(page,"close-modal")
    click(page,"run")
    expect(page.locator(".kind-image")).to_have_count(4,timeout=20000)
    saved(page)
    result=page.locator(".kind-image.selected").get_attribute("data-obj")
    page.reload()
    expect(page.locator("#run-button #effective-operation")).to_have_text("继续编辑")
    expect(page.locator(".primary-chip .target-scope")).to_have_text("20 个编辑区")
    click(page,"run")
    expect(page.locator(".kind-image")).to_have_count(5,timeout=20000)
    saved(page)
    assert len(incoming)==2 and len(dialogs)==2
    assert all(req["operation"]=="image.edit" and len(req["bindings"])==20 for req in incoming)
    assert incoming[0]["bindings"][0]["intent"]=="长"*160 and incoming[0]["bindings"][0]["referenceSlots"]==[2]
    assert incoming[1]["sourceId"]==result and incoming[1]["referenceIds"]==incoming[0]["referenceIds"]
    assert all("局部编辑" in message and "20 个编辑区" in message for message in dialogs)
    EVIDENCE["G1-05-06"]={"rejectedBeforeConfirm":["21 regions","overlap"],"sent":[req["operation"] for req in incoming],
                           "bindingCount":len(incoming[0]["bindings"]),"referenceSlots":incoming[0]["bindings"][0]["referenceSlots"]}
    page.screenshot(path=str(OUT/"continued-selection.png"))
    page.context.close()

    page=boot(browser)
    page.on("dialog", approve)
    page.select_option("#model","seedream-4")
    admissions=[]
    def lose(route):
        reply=route.fetch()
        admissions.append(reply.status)
        route.abort()
    page.route("**/api/jobs",lose)
    click(page,"run")
    expect(page.locator("#toast")).to_contain_text("查询原任务")
    click(page,"panel")
    page.locator('[data-tab="jobs"]').click()
    expect(page.locator(".job-status.unknown")).to_have_text("状态未知")
    expect(page.locator("[data-retry]")).to_have_count(0)
    page.screenshot(path=str(OUT/"unknown-admission.png"))
    page.locator("[data-recover]").click()
    expect(page.locator(".kind-image")).to_have_count(4,timeout=20000)
    saved(page)
    assert admissions==[202]
    EVIDENCE["G1-12"]={"admissions":admissions,"recovered":store(page)}
    page.context.close()

    page=boot(browser)
    page.on("dialog",approve)
    page.select_option("#model","seedream-4")
    release=[False]
    page.route("**/api/jobs/**",lambda route: route.continue_() if release[0] else
               route.fulfill(status=200,json={"status":"running"}))
    with page.expect_response(lambda response: response.status==202 and
                              urlparse(response.url).path=="/api/jobs"):
        click(page,"run")
    rival=page.context.new_page()
    rival.route("**/api/jobs/**",lambda route: route.abort())
    rival.goto(URL)
    saved(rival)
    set_context(rival,"另一个标签提交的上下文")
    saved(rival)
    original=store(rival)
    release[0]=True
    expect(page.locator(".kind-image")).to_have_count(4,timeout=20000)
    saved(page)
    fork=store(page)
    assert fork["id"]!=original["id"] and store(page,original["id"])==original
    assert fork["jobs"]==1 and original["context"]=="另一个标签提交的上下文"
    EVIDENCE["G1-01-background"]={"original":original,"completedTaskFork":fork}
    page.context.close()


def visual_cases(browser):
    p=boot(browser)
    samples=[]
    for width,height in [(320,90),(90,320),(128,128)]:
        image=p.evaluate("""([width,height]) => {
            const canvas=document.createElement('canvas');
            canvas.width=width;canvas.height=height;
            const ctx=canvas.getContext('2d');ctx.fillStyle='#809080';ctx.fillRect(0,0,width,height);
            return canvas.toDataURL();
        }""",[width,height])
        project={"id":"brush","version":1,"name":f"笔划 {width}×{height}","objects":[{
            "id":"brush","kind":"image","x":0,"y":0,"w":360,"h":360*height/width,
            "pixelWidth":width,"pixelHeight":height,"title":"源图","src":image,
            "annotations":[{"id":"line","type":"brush","role":"edit","width":.045,"points":[[.2,.5],[.8,.5]]}]
        }],"settings":{"workspace":{"activeSource":"brush","targetPinned":True,"expanded":True,"prompt":"检查笔划"}}}
        project_input(p,"brush",project)
        saved(p)
        for zoom in ("fit","zoom-in"):
            click(p,zoom)
            data=p.evaluate("""async ([w,h])=>{
                const {selectionMask}=await import('/src/precision.js');
                const shape={type:'brush',width:.045,points:[[.2,.5],[.8,.5]]};
                const line=document.querySelector('.annotation-layer polyline');
                const matrix=line.getScreenCTM();
                const object=line.closest('.kind-image').getBoundingClientRect();
                const visible=Number(line.getAttribute('stroke-width'))*Math.hypot(matrix.c,matrix.d)*h/object.height;
                const column=selectionMask([shape],w,h).getContext('2d').getImageData(w>>1,0,1,h).data;
                return {visible,covered:[...column].filter((v,i)=>i%4===3&&v>0).length,
                  nominal:Math.max(3,.045*w)};
            }""",[width,height])
            assert abs(data["visible"]-data["nominal"])<.05
            assert abs(data["visible"]-data["covered"])<=2
            samples.append({"size":[width,height],"zoom":zoom,**data})
        if width==320:
            p.screenshot(path=str(OUT/"wide-brush.png"))
    EVIDENCE["G1-04"]=samples
    p.context.close()

    p=boot(browser)
    click(p,"run")
    expect(p.locator(".result-badge")).to_be_visible()
    click(p,"image-inspector")
    click(p,"rename-image")
    p.locator("#edit-title").fill("G1-renamed")
    p.locator("#edit-form button[type=submit]").click()
    result=p.locator(".kind-image.selected")
    result_id=result.get_attribute("data-obj")
    click(p,"edit-image")
    p.locator('[data-anno="rect"]').click()
    box=result.bounding_box()
    p.mouse.move(box["x"]+box["width"]*.2,box["y"]+box["height"]*.2)
    p.mouse.down()
    p.mouse.move(box["x"]+box["width"]*.48,box["y"]+box["height"]*.47,steps=6)
    p.mouse.up()
    p.keyboard.press("Escape")
    click(p,"object-menu")
    p.locator("#context-menu [data-act=delete]").click()
    p.locator('[data-tab="versions"]').click()
    saved(p)
    archived_state=store(p)
    p.locator(f'[data-version="{result_id}"]').click()
    expect(p.get_by_role("dialog",name="归档版本")).to_be_visible()
    assert store(p)==archived_state
    p.locator(f'[data-restore-version="{result_id}"]').click()
    restored=p.locator(".kind-image.selected")
    expect(restored.locator(".object-label")).to_contain_text("G1-renamed")
    assert restored.locator(".annotation-layer rect").count()>=1
    restored_box=restored.bounding_box()
    assert restored_box["x"]+restored_box["width"]<=p.locator("#inspector").bounding_box()["x"]
    expect(p.locator('[data-tab="versions"]')).to_be_visible()
    EVIDENCE["G1-08-10"]={"restoredTitle":restored.locator(".object-label").inner_text(),
                            "annotationRects":restored.locator(".annotation-layer rect").count(),
                            "fitsBesideInspector":True}
    p.context.close()

    p=boot(browser)
    result_project=legacy_edit_project()
    ident=result_project["jobs"][-1]["resultId"]
    project_input(p,"archive-ui-offline",result_project)
    expect(p.locator(f'[data-obj="{ident}"]')).to_be_visible()
    click(p,"image-inspector")
    p.locator('[data-tab="versions"]').click()
    p.locator(f'[data-compare="{ident}"]').click()
    expect(p.locator("#compare-stats")).to_contain_text("0 个保护像素变化")
    p.locator('[data-compare-view="region"]').click()
    p.locator('[data-compare-view="actual"]').click()
    expect(p.locator("#compare-view output")).to_have_text("100%")
    assert p.locator(".compare-stage").first.evaluate("(node)=>node.offsetWidth")==1280
    p.locator('[data-compare-view="overlay"]').click()
    expect(p.locator(".diff-overlay")).to_be_hidden()
    p.screenshot(path=str(OUT/"ui-inspector-original-size.png"))
    p.locator('[data-compare-view="revise"]').click()
    expect(p.locator("#viewport")).to_have_attribute("data-tool","annotate")
    EVIDENCE["G1-09"]={"uiCase":"archived original result","pixelZoom":100,"overlayToggle":True,"revisionAction":True}
    p.context.close()


with sync_playwright() as runtime:
    launch={"headless":True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"]=os.environ["CHROMIUM_PATH"]
    browser=runtime.chromium.launch(**launch)
    preflight=browser.new_page()
    response=preflight.request.get(URL+"/api/models")
    assert response.ok and (response.headers.get("x-zeno-fixture")=="1")== (MODE=="fixture")
    if MODE=="local":
        assert not any(item["ready"] and item["id"]!="mock" for item in response.json())
    preflight.context.close()
    if MODE=="fixture":
        fixture_cases(browser)
    else:
        local_cases(browser)
        visual_cases(browser)
    browser.close()
    (OUT/("reliability-"+MODE+".json")).write_text(json.dumps(EVIDENCE,ensure_ascii=False,indent=2),encoding="utf-8")
    print(json.dumps(EVIDENCE,ensure_ascii=False),flush=True)
