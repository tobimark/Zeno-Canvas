"""Exercise the compatible endpoint form and bounded fixed-sample route in isolated Chromium."""
import json
import os
from tempfile import TemporaryDirectory
from pathlib import Path
from workspace_fixtures import ledger_rows, fresh_example, fault_db
from playwright.sync_api import sync_playwright, expect
from browser_provider_admin import (OUT, FIXTURE_KEYS, gateway, open_models, unlock,
                                    add_channel, call_log, click, mh, prepare_grant, confirm)


def outpaint_inputs(page, url):
    page.goto(url)
    open_models(page)
    unlock(page, create=True)
    add_channel(page, "ark", "扩画测试", FIXTURE_KEYS[0], ["seedream-4"])
    choose = page.get_by_role("button", name="启用并选用", exact=True)
    binding = choose.get_attribute("data-id")
    page.once("dialog", lambda dialog: dialog.accept())
    choose.click()
    for index, (sketch, instruction) in enumerate([
        (False, "一艘白帆船"), (True, "一艘白帆船"), (False, ""), (True, ""),
    ], start=1):
        fresh_example(page)
        source_id = page.locator(".kind-image.selected").get_attribute("data-obj")
        object_count = page.locator(".kind-image").count()
        click(page, "expand-image")
        form = page.locator("#expand-form")
        form.locator("[name=editModel]").select_option(binding)
        box = form.locator("canvas").bounding_box()
        def point(x, y):
            return (box["x"] + x * box["width"], box["y"] + y * box["height"])
        page.mouse.click(*point(.1, .1))
        form.get_by_role("button", name="撤销一笔").click()
        if sketch:
            page.mouse.move(*point(.5, .25))
            page.mouse.down()
            for x, y in [(.5,.75), (.85,.6), (.5,.25)]:
                page.mouse.move(*point(x,y), steps=6)
            page.mouse.up()
            for name, left, right in [("矩形",.15,.35), ("椭圆",.65,.95)]:
                button = form.get_by_role("button", name=name, exact=True)
                button.click()
                expect(button).to_have_attribute("aria-pressed","true")
                page.mouse.move(*point(left,.08))
                page.mouse.down()
                page.mouse.move(*point(right,.18), steps=5)
                page.mouse.up()
            form.get_by_role("button", name="画笔", exact=True).click()
            page.mouse.move(*point(.1,.75))
            page.mouse.down()
            for x, y in [(.85,.75), (.72,.82), (.2,.82), (.1,.75)]:
                page.mouse.move(*point(x,y), steps=4)
            page.mouse.up()
        form.locator("[name=instruction]").fill(instruction)
        if sketch and instruction:
            page.screenshot(path=str(OUT/"outpaint-sailboat.png"), animations="disabled")
        with page.expect_request(lambda r: r.url == url+"/api/jobs" and r.method == "POST") as submitted:
            if index == 1:
                form.locator("[name=instruction]").press("Enter")
            else:
                form.get_by_role("button", name="生成扩画", exact=True).click()
        request = submitted.value.post_data_json
        expect(page.locator(".kind-image.selected")).to_contain_text("扩画版本", timeout=16000)
        result_image = page.locator(".kind-image.selected")
        result_id = result_image.get_attribute("data-obj")
        expect(page.locator(".kind-image")).to_have_count(object_count + 1)
        expect(page.locator(f'[data-obj="{request["sourceId"]}"]')).to_have_count(0)
        assert request["sourceId"] != source_id and not {"outpaintSourceId", "outpaintSettings"} & request.keys()
        if sketch and instruction:
            page.screenshot(path=str(OUT/"outpaint-sailboat-result.png"), animations="disabled")
        if sketch:
            assert len(set(request["imageAssets"])) == len(request["imageAssets"]) == 2
        else:
            assert len(request["imageAssets"]) == 1 and not request["referenceIds"]
        with page.expect_download() as downloaded:
            click(page, "export")
        project = json.loads(downloaded.value.path().read_bytes())
        job = next(item["request"] for item in project["jobs"] if item["request"]["id"] == request["id"])
        images = {item["id"]: item for item in project["objects"]}
        assert source_id in images and images[result_id]["sourceId"] == job["outpaintSourceId"] == source_id
        assert job["sourceId"] == request["sourceId"] and job["sourceId"] not in images
        stored = project["versions"][job["sourceId"]]
        paths = stored.get("outpaintSketchPaths", [])
        assert len(paths) == (4 if sketch else 0)
        if sketch:
            assert job["canvasGuide"]["paths"] == paths and job["canvasGuide"]["separate"]
            assert request["referenceIds"] == [job["outpaintGuideReference"]]
        else:
            assert not job.get("canvasGuide")
        result = result_image.locator(".image-body > img").first.get_attribute("src")
        evidence = page.evaluate("""async ({draft, fit, result, job}) => {
            const img = new Image(); img.src = draft;
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d', {willReadFrequently:true});
            ctx.drawImage(img, 0, 0);
            const pixel = (x,y) => [...ctx.getImageData(x,y,1,1).data].join(',');
            const {transportAsset} = await import('/src/remote.js');
            const {guidedImage} = await import('/src/outpaint.js');
            const {selectionMask} = await import('/src/precision.js');
            const digest = async source => {
                const png = await new Promise(resolve => source.toBlob(resolve));
                const hash = new Uint8Array(await crypto.subtle.digest('SHA-256', await png.arrayBuffer()));
                return [...hash].map(n=>n.toString(16).padStart(2,'0')).join('');
            };
            const digests = [await digest(transportAsset(img, fit))];
            const outlineAt = (x,y) => {
                const bytes=ctx.getImageData(x-2,y-2,5,5).data;
                return bytes.some((v,i)=>i%4===0 && v===32 && bytes[i+1]===32 && bytes[i+2]===32);
            };
            // Samples lie on a source-only shape, each side of the ellipse, and the mast.
            const outlines = () => [[300,53],[780,86],[1140,86],[600,330]].map(([x,y])=>outlineAt(x,y));
            const baseOutlines = outlines();
            const {width,height} = canvas;
            const before = ctx.getImageData(0,0,width,height).data;
            const mask = selectionMask(job.annotations,width,height).getContext('2d').getImageData(0,0,width,height).data;
            const originalRect = pixel(300,86), originalEllipse = pixel(900,86);
            const edgeContinues = pixel(1180,330)===pixel(959,330);
            let guideOutlines = [];
            if (job.canvasGuide) {
                const guide = guidedImage(img, job);
                ctx.drawImage(guide,0,0);
                guideOutlines = outlines();
                digests.push(await digest(transportAsset(guide,fit)));
            }
            const generated = new Image(); generated.src=result; await generated.decode();
            ctx.drawImage(generated,0,0);
            const after = ctx.getImageData(0,0,width,height).data;
            let protectedPixels=0, changedProtected=0;
            for(let i=0;i<mask.length;i+=4){
                if(mask[i+3])continue;
                protectedPixels++;
                if(before[i]!==after[i] || before[i+1]!==after[i+1] ||
                   before[i+2]!==after[i+2] || before[i+3]!==after[i+3])changedProtected++;
            }
            return {baseOutlines, guideOutlines, digests, edgeContinues,protectedPixels,changedProtected,
                    betweenShapes:pixel(480,86),
                    rect:pixel(300,86), ellipse:pixel(900,86), extension:pixel(1160,280), originalRect, originalEllipse};
        }""", {"draft":stored["src"], "fit":request["plan"]["fit"], "result":result, "job":job})
        fixture_color = "166,166,166,255"
        assert evidence["protectedPixels"] > 0 and evidence["changedProtected"] == 0, evidence
        assert evidence["edgeContinues"] and evidence["betweenShapes"] != fixture_color, evidence
        assert evidence["extension"] == fixture_color
        assert evidence["rect"] == (fixture_color if sketch else evidence["originalRect"]), evidence
        assert evidence["ellipse"] == (fixture_color if sketch else evidence["originalEllipse"]), evidence
        assert not any(evidence["baseOutlines"]), evidence
        assert evidence["guideOutlines"] == ([True]*4 if sketch else []), evidence
        calls = call_log(page, url)
        assert len(calls) == index and calls[-1]["imageDigests"] == evidence["digests"]
        prompt = calls[-1]["prompt"]
        assert "沿接缝延续原图" in prompt
        assert ("按整幅草图" in prompt) == sketch
        assert ("图2" in prompt and "干净底图" in prompt) == sketch, prompt
        assert (instruction or ("将草图按其位置" if sketch else "避免引入新的独立主体")) in prompt
    return binding


def failed_outpaint(page, url, binding):
    """Reopen an archived sketch after a known failed submission without adding a canvas node."""
    initial_calls = call_log(page, url)
    fresh_example(page)
    source_id = page.locator(".kind-image.selected").get_attribute("data-obj")
    object_count = page.locator(".kind-image").count()
    click(page, "expand-image")
    form = page.locator("#expand-form")
    form.locator("[name=editModel]").select_option(binding)
    form.locator("[name=side]").select_option("left")
    form.locator("[name=amount]").select_option(".50")
    instruction = "在左边补一盏落地灯"
    form.locator("[name=instruction]").fill(instruction)
    canvas = form.locator("canvas")
    box = canvas.bounding_box()
    page.mouse.move(box["x"] + box["width"] * .1, box["y"] + box["height"] * .2)
    page.mouse.down()
    page.mouse.move(box["x"] + box["width"] * .2, box["y"] + box["height"] * .5, steps=8)
    page.mouse.up()
    sketch = canvas.evaluate("canvas => canvas.toDataURL()")
    failure = "测试网关拒绝本轮扩画"
    page.route(url + "/api/jobs", lambda route: route.fulfill(status=400, json={"error": failure}), times=1)
    form.get_by_role("button", name="生成扩画", exact=True).click()
    expect(page.locator("#toast")).to_have_text(failure)
    expect(page.locator(".kind-image")).to_have_count(object_count)
    if not page.locator("#inspector").is_visible():
        click(page, "panel")
    page.locator('#inspector [data-tab="jobs"]').click()
    row = page.locator(".job-row").filter(has_text=instruction)
    expect(row.locator(".job-status")).to_have_class("job-status error")
    row.locator("[data-retry]").click()
    expect(form).to_be_visible()
    expect(form.locator("[name=side]")).to_have_value("left")
    expect(form.locator("[name=amount]")).to_have_value(".50")
    expect(form.locator("[name=instruction]")).to_have_value(instruction)
    expect(form.locator("[name=editModel]")).to_have_value(binding)
    expect(form.get_by_role("button", name="撤销一笔")).to_be_enabled()
    assert canvas.evaluate("canvas => canvas.toDataURL()") == sketch
    page.keyboard.press("Escape")
    expect(form).to_have_count(0)
    expect(page.locator(".kind-image")).to_have_count(object_count)
    assert call_log(page, url) == initial_calls
    with page.expect_download() as downloaded:
        click(page, "export")
    saved = json.loads(downloaded.value.path().read_bytes())
    job = next(item for item in saved["jobs"] if item["request"]["prompt"] == instruction)
    assert job["request"]["outpaintSourceId"] == source_id
    assert saved["versions"][job["request"]["sourceId"]]["outpaintSketchPaths"]


def legacy_canvas_sketch(page, url, binding):
    """Reopen a saved gray outpaint with separate brush objects, as in older workspaces."""
    src = page.evaluate("""() => {
        const c = document.createElement('canvas');
        c.width=400; c.height=200;
        const ctx=c.getContext('2d');
        ctx.fillStyle='#192ec4'; ctx.fillRect(0,0,320,200);
        ctx.fillStyle='#d7d7d7'; ctx.fillRect(320,0,80,200);
        // A stroke baked into the original image by a previous version.
        ctx.fillStyle='#202020'; ctx.fillRect(270,110,24,3);
        return c.toDataURL();
    }""")
    historical = page.evaluate("""async src => {
        const {guidedImage,canvasOutpaintGuide} = await import('/src/outpaint.js');
        const {beginRevision,branchFromRevision} = await import('/src/edit-session.js');
        const image = new Image(); image.src=src; await image.decode();
        const guide={regionId:'strip',paths:[[{x:0,y:.1},{x:0,y:.9}],[{x:.5,y:.1},{x:.5,y:.9}]]};
        const request={sourceId:'old',annotations:[{id:'strip',type:'rect',role:'edit',x:.8,y:0,w:.2,h:1}],canvasGuide:guide};
        const ctx=guidedImage(image,request).getContext('2d');
        const source={id:'old',kind:'image',src,pixelWidth:400,pixelHeight:200,x:10,y:15,w:400,h:200};
        const draft=beginRevision({id:'archived',objects:[source]},request,{});
        const branch=branchFromRevision(draft,{x:2000,y:2000});
        const restored=guidedImage(image,{annotations:branch.annotations,canvasGuide:canvasOutpaintGuide(branch,[branch])});
        const pixels=ctx.getImageData(0,0,400,200).data;
        const after=restored.getContext('2d').getImageData(0,0,400,200).data;
        return {identical:pixels.every((v,i)=>v===after[i]),samples:[319,320,360]
            .map(x=>[...ctx.getImageData(x,100,1,1).data].slice(0,3))};
    }""",src)
    assert historical == {"identical":True,"samples":[[25,46,196],[32,32,32],[32,32,32]]}, historical
    image = dict(id="old", kind="image", title="晚风市集 · 横屏海报 · 扩画底图", src=src,
                 x=60,y=20,w=400,h=200,pixelWidth=400,pixelHeight=200,
                 annotations=[dict(id="strip",type="rect",role="edit",x=.8,y=0,w=.2,h=1)])
    strokes = [dict(id="mast",kind="stroke",x=420,y=60,w=1,h=100,points=[[0,0],[0,1]]),
               dict(id="sail",kind="stroke",x=420,y=60,w=30,h=100,points=[[0,0],[1,.85],[0,1]]),
               dict(id="hull",kind="stroke",x=370,y=160,w=85,h=20,points=[[0,0],[1,0],[.8,1],[.2,1],[0,0]]),
               dict(id="on-original",kind="stroke",x=100,y=100,w=90,h=30,points=[[0,0],[1,1]]),
               dict(id="off-image",kind="stroke",x=-90,y=100,w=20,h=30,points=[[0,0],[1,1]]),
               dict(id="rect",kind="rect",x=390,y=40,w=20,h=10),
               dict(id="ellipse",kind="ellipse",x=420,y=40,w=20,h=10)]
    legacy = dict(version=1,id="old-canvas",name="旧版帆船扩画",updatedAt=1,objects=[image,*strokes],
                  jobs=[],relations=[],settings=dict(defaultModel="mock"))
    page.locator("#project-input").set_input_files(dict(name="old.canvas.json",mimeType="application/json",
                                                       buffer=json.dumps(legacy).encode()))
    expect(page.locator("#project-name")).to_have_text(legacy["name"])
    page.locator('[data-obj="old"]').click(position={"x":30,"y":30})
    if not page.locator("#composer").is_visible():
        click(page,"composer")
    page.locator("#model").select_option(binding)
    page.locator("#prompt").fill("白色的帆船")
    click(page,"request-preview")
    expect(page.locator(".request-brief")).to_contain_text("已叠入 6 项草图")
    thumb = page.locator(".request-brief img").first
    page.wait_for_function("""original => {
        const img=document.querySelector('.request-brief img');
        return img.src.startsWith('data:') && img.src!==original && img.complete;
    }""",arg=src)
    page.screenshot(path=str(OUT/"old-canvas-sailboat-input.png"))
    preview_src = thumb.get_attribute("src")
    page.keyboard.press("Escape")
    with page.expect_request(lambda r:r.url==url+"/api/jobs" and r.method=="POST") as submitted:
        click(page,"run")
    expect(page.locator(".kind-image.selected")).to_contain_text("编辑版本",timeout=16000)
    wire = submitted.value.post_data_json
    assert "canvasGuide" not in wire and len(wire["imageAssets"])==1
    pixels, digest = page.evaluate("""async ([src,fit]) => {
        const img=new Image(); img.src=src; await img.decode();
        const ctx=new OffscreenCanvas(400,200).getContext('2d');
        ctx.drawImage(img,0,0);
        const pixel=(x,y)=>[...ctx.getImageData(x,y,1,1).data].slice(0,3);
        const {transportAsset}=await import('/src/remote.js');
        const c=transportAsset(img,fit);
        const png=await new Promise(r=>c.toBlob(r));
        const hash=await crypto.subtle.digest('SHA-256',await png.arrayBuffer());
        return [[pixel(360,80),pixel(340,20),pixel(370,20),pixel(315,140),pixel(85,95),pixel(398,8),pixel(282,111)],
                [...new Uint8Array(hash)].map(v=>v.toString(16).padStart(2,'0')).join('')];
    }""",[preview_src,wire["plan"]["fit"]])
    assert pixels[:2] == [[32,32,32]]*2 and all(max(p)<50 for p in pixels[2:5]) and pixels[5]==[25,46,196], pixels
    assert pixels[6] == [32,32,32]
    result = page.locator(".kind-image.selected .image-body > img").first
    samples = result.evaluate("""async img => {
        await img.decode();
        const ctx=new OffscreenCanvas(400,200).getContext('2d'); ctx.drawImage(img,0,0);
        const pixel=(x,y)=>[...ctx.getImageData(x,y,1,1).data].slice(0,3);
        return [pixel(85,95),pixel(160,40),pixel(398,8),pixel(282,111)];
    }""")
    assert samples == [[166]*3,[25,46,196],[166]*3,[32]*3], samples
    with page.expect_download() as downloaded:
        click(page,"export")
    saved = json.loads(downloaded.value.path().read_bytes())
    old = next(item for item in saved["objects"] if item["id"] == "old")
    assert old["src"] == src and not old.get("outpaintSketchPaths")
    actual=call_log(page,url)[-1]
    assert actual["imageDigests"]==[digest] and "白色的帆船" in actual["prompt"] and "草图的位置" in actual["prompt"]
    # Revise the historical input while its original, independently movable
    # strokes are still on the canvas. They must be collected exactly once.
    historical_job=next(job for job in saved["jobs"] if job["request"]["id"]==wire["id"])
    snapshot=historical_job["request"]
    click(page,"image-inspector")
    page.locator('[data-tab="versions"]').click()
    page.locator(f'[data-compare="{historical_job["resultId"]}"]').click()
    page.locator('[data-compare-view="revise"]').click()
    click(page,"request-preview")
    page.locator(".request-brief + details summary").click()
    preview=json.loads(page.locator(".json-view").first.inner_text())
    assert preview["canvasGuide"]["paths"]==snapshot["canvasGuide"]["paths"]
    assert preview["canvasGuide"]["count"]==snapshot["canvasGuide"]["count"]
    assert [a["id"] for a in preview["annotations"]]==[a["id"] for a in snapshot["annotations"]]
    page.keyboard.press("Escape")
    page.locator('[data-remove-region="0"]').click()
    click(page,"apply-revision")
    click(page,"request-preview")
    page.locator(".request-brief + details summary").click()
    revised=json.loads(page.locator(".json-view").first.inner_text())
    assert revised["sourceId"]!="old" and revised["canvasGuide"]["paths"]==snapshot["canvasGuide"]["paths"]
    assert [a["id"] for a in revised["annotations"]]==[a["id"] for a in snapshot["annotations"][1:]]
    page.wait_for_function("src => document.querySelector('.request-brief img')?.src===src",arg=preview_src)
    page.keyboard.press("Escape")


def direct_canvas(page, url, directory, width):
    outside = []
    page.on("request", lambda request: outside.append(request.url)
            if not request.url.startswith((url+"/", "blob:", "data:")) else None)
    page.goto(url)
    expect(page.locator("#project-name")).not_to_have_text("")
    click(page, "project-menu")
    click(page, "new-project")
    expect(page.locator("#empty-canvas")).to_be_visible()
    if not page.locator("#composer").is_visible():
        click(page, "composer")
    open_models(page)
    unlock(page, create=True)
    add_channel(page, "openai", "Studio · 日常", FIXTURE_KEYS[2], ["openai-text"])
    row = page.locator(".mh-binding").filter(has_text="GPT-5.4 mini")
    choose = row.get_by_role("button", name="启用并选用", exact=True)
    binding = choose.get_attribute("data-id")
    assert not call_log(page, url)
    page.once("dialog", lambda dialog: dialog.dismiss())
    choose.click()
    expect(page.get_by_role("dialog", name="模型")).to_be_visible()
    assert not call_log(page, url)
    page.locator(".mh-content").evaluate("el => el.scrollTop=0")
    page.screenshot(path=str(OUT/f"channels-{width}.png"))

    confirmations = []
    def enable(dialog):
        confirmations.append(dialog.message)
        dialog.accept()
    page.route("**/api/admin/canvas-access", lambda route: route.fulfill(status=404,
               json={"error":"管理端点不存在","code":"not_found"}), times=1)
    page.once("dialog", enable)
    choose.click()
    expect(page.locator(".mh-message")).to_contain_text("当前网关不支持画布调用设置")
    expect(page.locator(".mh-message")).to_contain_text("npm start")
    expect(page.get_by_role("dialog", name="模型")).to_be_visible()
    assert not call_log(page, url)

    page.once("dialog", enable)
    choose.click()
    expect(page.get_by_role("dialog", name="模型")).to_have_count(0)
    assert "供应商可能计费" in confirmations[0]
    expect(page.locator("#model")).to_have_value(binding)
    assert not call_log(page, url)
    page.locator("#mode").select_option("diagram")
    page.locator("#prompt").fill("用流程图说明从配置模型到执行")
    with page.expect_response(lambda response: response.url == url+"/api/jobs" and
                              response.request.method == "POST") as submission:
        click(page, "run")
    assert submission.value.ok, submission.value.text()
    expect(page.locator(".kind-rect").first).to_be_visible(timeout=14000)
    assert len(call_log(page, url)) == 1
    job = ledger_rows(directory)[0]
    assert job["purpose"] == "create" and "grantId" not in job
    assert job["billing"]["actual"] is None and job["billing"]["estimated"] is None

    open_models(page)
    mh(page, "tab", "usage")
    mh(page, "job", job["id"])
    expect(page.locator(".mh-budget-totals")).to_contain_text("实际费用")
    expect(page.locator(".mh-budget-totals")).to_contain_text("未知")
    expect(page.locator(".mh-budget-totals")).not_to_contain_text("本机预留")
    mh(page, "tab", "channels")
    mh(page, "disable-canvas", binding)
    expect(page.locator(".mh-message")).to_contain_text("已停用该模型的画布调用")
    page.keyboard.press("Escape")
    page.locator("#prompt").fill("停用后不得继续从这个渠道执行")
    click(page, "run")
    expect(page.get_by_role("dialog", name="模型")).to_be_visible()
    assert len(call_log(page, url)) == 1 and not outside


def same_model_channels(page, url):
    page.goto(url)
    options = page.locator("#model option")
    expect(options).to_have_text(["本地模拟"])
    open_models(page)
    unlock(page, create=True)
    bindings = []
    for label, key in zip(["方舟1", "方舟2"], FIXTURE_KEYS):
        profiles = ["seedream-4", "seedream"] if not bindings else ["seedream-4"]
        add_channel(page, "ark", label, key, profiles)
        choose = page.locator(".mh-binding").filter(has_text="Seedream 4.0").get_by_role(
            "button", name="启用并选用", exact=True)
        bindings.append(choose.get_attribute("data-id"))
        page.once("dialog", lambda dialog: dialog.accept())
        choose.click()
        expect(page.locator("#model")).to_have_value(bindings[-1])
        if len(bindings) == 1:
            expect(options).to_have_text(["本地模拟", "Seedream 4.0"])
            expect(options.last).to_have_attribute("data-detail", "火山方舟 · 方舟1")
        else:
            expect(options).to_have_text(["本地模拟", "Seedream 4.0 · 方舟1", "Seedream 4.0 · 方舟2"])
        page.locator("#model").click()
        expect(page.locator("#model:open")).to_be_visible()
        page.screenshot(path=str(OUT/f"seedream-picker-{len(bindings)}.png"), animations="disabled")
        page.keyboard.press("Escape")
        if len(bindings) == 1:
            open_models(page)
            rows = page.locator(".mh-binding")
            available = rows.filter(has_text="Seedream 4.0").get_by_role("button", name="在画布选用", exact=True)
            inactive = rows.filter(has_text="Seedream 5.0 Flash").get_by_role("button", name="启用并选用", exact=True)
            expect(available).to_have_class("secondary-btn")
            expect(inactive).to_have_class("primary-btn")
            expect(inactive.locator("..")).to_contain_text("尚未启用")
            inactive.scroll_into_view_if_needed()
            page.screenshot(path=str(OUT/"seedream-action-states.png"), animations="disabled")
            available.click()
            expect(page.get_by_role("dialog", name="模型")).to_have_count(0)
            expect(page.locator("#model")).to_have_value(bindings[0])
            assert not call_log(page, url)
            open_models(page)
    page.select_option("#model", bindings[0])
    expect(page.locator("#mock-label")).to_contain_text("方舟1")
    expect(page.locator("#save-state")).to_have_text("本地保存")
    page.reload()
    expect(page.locator("#model option:checked")).to_have_text("原渠道不可用")
    expect(page.locator("#model")).to_have_value(bindings[0])
    open_models(page)
    unlock(page)
    page.keyboard.press("Escape")
    expect(page.locator("#model option:checked")).to_have_text("Seedream 4.0 · 方舟1")
    assert not call_log(page, url)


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
    page.get_by_text("连接选项",exact=True).click()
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
        with TemporaryDirectory(dir="test-results") as directory, gateway(directory) as url:
            page=browser.new_page(viewport={"width":1280,"height":800}, reduced_motion="reduce")
            binding = outpaint_inputs(page,url)
            failed_outpaint(page,url,binding)
            legacy_canvas_sketch(page,url,binding)
            page.close()
            print("Direct outpaint, failed-task retry and legacy canvas strokes passed with Seedream fixtures")
        with TemporaryDirectory(dir="test-results") as directory, gateway(directory) as url:
            page=browser.new_page(viewport={"width":1280,"height":800}, reduced_motion="reduce")
            same_model_channels(page,url)
            page.close()
            print("Seedream picker, distinct bindings and saved selection passed")
        for width,height in [(1440,900),(1280,720)]:
            with TemporaryDirectory(dir="test-results") as directory, gateway(directory) as url:
                page=browser.new_page(viewport={"width":width,"height":height})
                exercise(page,url,width)
                page.close()
                print(f"{width}x{height} compatible channel fixture passed")
            with TemporaryDirectory(dir="test-results") as directory, gateway(directory) as url:
                page=browser.new_page(viewport={"width":width,"height":height})
                direct_canvas(page,url,directory,width)
                page.close()
                print(f"{width}x{height} manual canvas access fixture passed")
        browser.close()
