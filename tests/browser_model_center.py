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
            page.mouse.move(*point(.1,.75))
            page.mouse.down()
            for x, y in [(.85,.75), (.72,.82), (.2,.82), (.1,.75)]:
                page.mouse.move(*point(x,y), steps=4)
            page.mouse.up()
        form.locator("[name=instruction]").fill(instruction)
        if sketch and instruction:
            page.screenshot(path=str(OUT/"outpaint-sailboat.png"), animations="disabled")
        with page.expect_request(lambda r: r.url == url+"/api/jobs" and r.method == "POST") as submitted:
            form.get_by_role("button", name="生成扩画", exact=True).click()
        request = submitted.value.post_data_json
        expect(page.locator(".kind-image.selected")).to_contain_text("编辑版本", timeout=16000)
        assert len(request["imageAssets"]) == 1 and not request["referenceIds"]
        draft = page.locator('[data-obj="'+request["sourceId"]+'"] .image-body > img').first
        evidence = draft.evaluate("""async (img, fit) => {
            await img.decode();
            const canvas = document.createElement('canvas');
            canvas.width = img.naturalWidth;
            canvas.height = img.naturalHeight;
            const ctx = canvas.getContext('2d', {willReadFrequently:true});
            ctx.drawImage(img, 0, 0);
            const pixel = x => [...ctx.getImageData(x, 330, 1, 1).data].join(',');
            const {transportAsset} = await import('/src/remote.js');
            const transport = transportAsset(img, fit);
            const png = await new Promise(resolve => transport.toBlob(resolve));
            const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', await png.arrayBuffer()));
            return {center:pixel(1080), edge:pixel(959),
                    digest:[...digest].map(n=>n.toString(16).padStart(2,'0')).join('')};
        }""", request["plan"]["fit"])
        assert evidence["center"] == ("32,32,32,255" if sketch else evidence["edge"]), evidence
        calls = call_log(page, url)
        assert len(calls) == index and calls[-1]["imageDigest"] == evidence["digest"]
        prompt = calls[-1]["prompt"]
        assert "沿接缝延续原图" in prompt
        assert ("按新增区域草图" in prompt) == sketch
        assert (instruction or ("将草图按其位置" if sketch else "避免引入新的独立主体")) in prompt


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
            outpaint_inputs(page,url)
            page.close()
            print("Four outpaint paths verified through Seedream fixture prompts and image bytes")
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
