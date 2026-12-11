"""Run the MH-01 acceptance loop against a fresh injected fixture in real Chrome."""
from contextlib import contextmanager
import hashlib
import json
import os
from pathlib import Path
import re
import socket
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib.request import urlopen

from workspace_fixtures import ledger_rows, fresh_example, fault_db
from playwright.sync_api import expect, sync_playwright


OUT = Path(os.environ.get("ZENO_MH01_OUTPUT", "test-results/mh01-release"))
OUT.mkdir(parents=True, exist_ok=True)
PASSWORD = "mh01-fixture-vault-passphrase"
FIXTURE_KEYS = ["mh-fixture-ark-test", "mh-fixture-ark-create", "mh-fixture-openai"]
ROTATED_KEY = "mh-fixture-ark-rotated"
UNSAVED_KEY = "mh-fixture-unsaved-key"


@contextmanager
def gateway(directory, probe_plan="", port=None, delay_ms=900):
    if port is None:
        with socket.socket() as sock:
            sock.bind(("127.0.0.1", 0))
            port = sock.getsockname()[1]
    url = f"http://127.0.0.1:{port}"
    log_path = Path(directory)/"gateway.log"
    with log_path.open("ab") as log:
        process = subprocess.Popen(
            ["node", "tests/fixture-server.mjs", "--provider-admin"],
            env={**os.environ, "PORT": str(port), "ZENO_FIXTURE_DIRECTORY": str(directory),
                 "ZENO_FIXTURE_PROBE_PLAN":probe_plan,"ZENO_FIXTURE_DELAY_MS":str(delay_ms)},
            stdout=log, stderr=subprocess.STDOUT, creationflags=getattr(subprocess, "CREATE_NO_WINDOW", 0),
        )
        try:
            for _ in range(80):
                try:
                    with urlopen(url + "/api/models", timeout=1) as response:
                        assert response.headers.get("x-zeno-fixture") == "1"
                    break
                except OSError:
                    time.sleep(.10)
            else:
                raise RuntimeError("The isolated fixture did not start")
            yield url
        finally:
            process.terminate()
            process.wait(timeout=10)
    no_secret(log_path.read_text(encoding="utf-8",errors="replace"))


def click(page, name):
    page.locator(f'button[data-act="{name}"]:visible').first.click()


def open_local_media(page):
    if not page.locator('button[data-act="animate"]:visible').count():
        page.locator(".kind-image .image-body").first.click()
    click(page, "animate")
    click(page, "open-local-media")


def mh(page, action, id=None):
    item = page.locator(f'[data-mh="{action}"]' + (f'[data-id="{id}"]' if id is not None else ""))
    expect(page.locator("#provider-settings")).not_to_have_attribute("aria-busy","true",timeout=10000)
    if action in {"budget", "default", "clear", "remove", "disable-canvas"}:
        closed = item.first.locator("xpath=ancestor::details[not(@open)][1]")
        if closed.count():
            closed.locator("summary").click()
    item.first.click()
    expect(page.locator("#provider-settings")).not_to_have_attribute("aria-busy","true",timeout=10000)


def unlock(page, create=False):
    page.locator('input[name=password]').fill(PASSWORD)
    if create:
        page.locator('input[name=repeat]').fill(PASSWORD)
    page.get_by_role('button', name='创建凭据库' if create else '解锁', exact=True).click()
    expect(page.get_by_role('button', name='锁定凭据库')).to_be_visible(timeout=12000)


def add_channel(page, template, title, key, profiles):
    mh(page, "new-channel", template)
    page.get_by_label("渠道名称").fill(title)
    page.get_by_label("API Key").fill(key)
    for profile in profiles:
        mh(page, "preset", profile)
    page.get_by_role("button", name="保存渠道", exact=True).click()
    expect(page.get_by_role("status").filter(has_text="渠道已保存")).to_be_visible()
    return page.locator('.mh-channel').filter(has_text=title).get_attribute("data-id")


def prepare_grant(page, channel, purpose, scope, profile, count, reserve, total, additional_profiles=()):
    mh(page, "tab", "grants")
    details = page.locator('.mh-content details').first
    if details.count() and details.get_attribute("open") is None:
        details.locator("summary").click()
    page.locator('select[name=channel]').select_option(channel)
    page.locator('select[name=purpose]').select_option(purpose)
    page.locator('input[name=calls]').fill(str(count))
    page.locator('input[name=total]').fill(str(total))
    for name in (profile, *additional_profiles):
        field = page.locator(".mh-rule").filter(has_text=name)
        for op in scope:
            field.locator(f'input[name=scope][value="{op}"]').check()
        field.locator("input[name=reserve]").fill(str(reserve))
    route = page.locator(".mh-rule").filter(has_text=profile).get_attribute("data-binding")
    page.get_by_role("button", name="预览授权", exact=True).click()
    expect(page.get_by_text("本机最多预留",exact=False)).to_be_visible()
    expect(page.get_by_text("实际费用未知。",exact=False).first).to_be_visible()
    return route


def confirm(page):
    mh(page, "confirm-grant")
    expect(page.get_by_role("status").filter(has_text="授权已保存")).to_be_visible()


def fix_mask(page):
    click(page, "image-inspector")
    click(page, "protect-region")
    page.locator('[data-anno="rect"]').click()
    source=page.locator('[data-obj="source"]').bounding_box()
    coords=[(.44,.55),(.57,.65)]
    a,b=[(source["x"]+source["width"]*x,source["y"]+source["height"]*y) for x,y in coords]
    page.mouse.move(*a)
    page.mouse.down()
    page.mouse.move(*b,steps=8)
    page.mouse.up()
    page.keyboard.press("Escape")


def no_secret(text):
    assert all(value not in text for value in [PASSWORD,*FIXTURE_KEYS,ROTATED_KEY,UNSAVED_KEY])


def scan_responses(pending):
    count=0
    while pending:
        response=pending.pop(0)
        no_secret(response.text())
        count+=1
    return count


def scan_storage(page):
    no_secret(page.evaluate("JSON.stringify([Object.entries(localStorage),Object.entries(sessionStorage)])"))
    persisted=page.evaluate("""async () => {
      const request = indexedDB.open('intelligence-canvas');
      const db = await new Promise((resolve,reject) => {
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error);
      });
      try {
        const stores = [...db.objectStoreNames];
        const tx = db.transaction(stores,'readonly');
        return JSON.stringify(await Promise.all(stores.map(name => new Promise((resolve,reject) => {
          const query = tx.objectStore(name).getAll();
          query.onsuccess = () => resolve(query.result);
          query.onerror = () => reject(query.error);
        }))));
      } finally {db.close();}
    }""")
    no_secret(persisted)
    assert "grantId" not in persisted and "credentialRef" not in persisted


def ledger_summary(directory, expected_bindings, calls):
    jobs = sorted(ledger_rows(directory),
                  key=lambda job: job["sequence"])
    assert [job["routeSnapshot"]["bindingId"] for job in jobs] == expected_bindings
    assert [job["purpose"] for job in jobs] == ["test","test","create","create","test"]
    assert [job.get("caseId") for job in jobs] == ["gen-v1","edit-v1",None,None,"gen-v1"]
    assert [job["status"] for job in jobs] == ["success","success","success","success","cancelled"]
    assert all(job["billing"]["actual"] is None for job in jobs)
    totals = {"test":{},"create":{}}
    for job in jobs:
        group=totals[job["purpose"]]
        group[job["grantId"]]=group.get(job["grantId"],0)+job["reserveMicros"]
    assert list(totals["test"].values()) == [400000,200000]
    assert list(totals["create"].values()) == [200000,10000]
    assert [call["account"] for call in calls] == [0,0,1,2,3]
    return {"testReservedMicros":list(totals["test"].values()),
            "createReservedMicros":list(totals["create"].values()),
            "ledgerSteps":[{"purpose":job["purpose"],"case":job.get("caseId"),"status":job["status"],
                "reservedMicros":job["reserveMicros"],"account":call["account"]} for job,call in zip(jobs,calls,strict=True)]}


def call_log(page,url):
    return [entry for entry in page.request.get(url+"/fixture-calls").json() if entry["type"]=="execution"]


def take(page, name, section=None):
    expect(page.locator("#toast")).to_be_hidden(timeout=8000)
    if section:
        page.locator(section).scroll_into_view_if_needed()
    page.screenshot(path=str(OUT / (name+".png")), animations="disabled")


def open_models(page):
    expect(page.locator("#project-name")).not_to_have_text("")
    click(page,"settings")
    expect(page.get_by_role("dialog",name="模型")).to_be_visible()


def canvas_state(page):
    return page.evaluate("""() => {
      const byId = selector => document.querySelector(selector);
      return {
        canvas: [...document.querySelectorAll('.canvas-object')].map(node=>[
          node.getAttribute('data-obj'), node.className.baseVal || node.className]),
        instruction: byId('#prompt').value,
        undoDisabled: byId('button[data-act=undo]').disabled,
        redoDisabled: byId('button[data-act=redo]').disabled
      };
    }""")


def exercise(browser, url, directory, width, height):
    key = str(width)
    context = browser.new_context(viewport={"width":width,"height":height},accept_downloads=True)
    page = context.new_page()
    page.set_default_timeout(10000)
    errors, unexpected, offsite, pending_responses, console_messages = [], [], [], [], []
    checked_responses=0
    def watch_responses(response):
        if response.url.startswith(url+"/api/") and "application/json" in response.headers.get("content-type",""):
            pending_responses.append(response)
    def on_dialog(dialog):
        if dialog.message.startswith("放弃此渠道") or dialog.message.startswith("撤销授权"):
            dialog.accept()
        else:
            unexpected.append(dialog.message)
            dialog.dismiss()
    page.on("dialog",on_dialog)
    page.on("pageerror",lambda failure:errors.append(str(failure)))
    page.on("response",watch_responses)
    page.on("console",lambda entry:console_messages.append(entry.text))
    page.on("request",lambda req: offsite.append(req.url) if not req.url.startswith((url,"blob:","data:")) else None)
    response=page.goto(url)
    assert response.headers.get("x-zeno-fixture") == "1"
    expect(page.locator('[data-obj="source"]')).to_be_visible()
    source_before=hashlib.sha256(page.request.get(url+"/assets/studio-original.svg").body()).hexdigest()
    fix_mask(page)
    click(page,"run")
    expect(page.locator(".result-badge")).to_have_count(1,timeout=14000)
    expect(page.locator("#save-state")).to_have_text("本地保存")
    before=canvas_state(page)

    open_models(page)
    unlock(page,create=True)
    test_channel=add_channel(page,"ark","方舟·测试",FIXTURE_KEYS[0],["seedream","seedream-4"])
    mh(page,"probe")
    expect(page.locator(".mh-probe")).to_contain_text("本机配置有效")
    create_channel=add_channel(page,"ark","方舟·创作",FIXTURE_KEYS[1],["seedream"])
    openai_channel=add_channel(page,"openai","OpenAI·工作",FIXTURE_KEYS[2],["openai","openai-text"])
    page.get_by_label("API Key").fill(UNSAVED_KEY)
    expect(page.get_by_role("button",name="拉取模型")).to_be_disabled()
    page.get_by_label("API Key").fill(FIXTURE_KEYS[2])
    with page.expect_response(lambda response: response.request.method=="PATCH" and "/api/admin/channels/" in response.url) as patch:
        page.get_by_role("button",name="保存渠道",exact=True).click()
    assert patch.value.ok
    expect(page.locator("#provider-settings")).not_to_have_attribute("aria-busy","true")
    expect(page.get_by_role("button",name="拉取模型")).to_be_enabled()
    mh(page,"models")
    expect(page.locator(".mh-probe")).to_contain_text("只读目录可用")
    page.locator(".mh-manual summary").click()
    page.get_by_label("上游型号").fill("unverified-custom-model")
    mh(page,"manual")
    page.get_by_role("button",name="保存渠道",exact=True).click()
    expect(page.locator(".mh-bindings")).to_contain_text("候选型号")
    text_binding=page.locator(".mh-binding").filter(has_text="gpt-5.4-mini-2026-03-17").locator('[data-mh=default]').get_attribute("data-id")
    mh(page,"default",text_binding)
    mh(page,"channel",test_channel)
    expect(page.locator(".mh-title h3")).to_have_text("方舟·测试")
    expect(page.locator(".mh-bindings")).not_to_contain_text(re.compile(r"¥|CNY|USD|公开价|按用量计费"))
    take(page,"providers-"+key)

    second=context.new_page()
    second.on("response",watch_responses)
    second.goto(url)
    open_models(second)
    unlock(second)
    mh(second,"channel",create_channel)
    long_label="方舟·第二标签的长渠道名称 <script>仅作文本</script>"
    second.get_by_label("渠道名称").fill(long_label)
    second.get_by_role("button",name="保存渠道",exact=True).click()
    expect(second.get_by_role("status").filter(has_text="渠道已保存")).to_be_visible()
    expect(second.locator(".mh-sidebar").get_by_text(long_label,exact=True)).to_be_visible()
    assert not second.locator("#provider-settings script").count()
    mh(page,"channel",create_channel)
    page.get_by_label("渠道名称").fill("方舟·创作")
    page.get_by_role("button",name="保存渠道",exact=True).click()
    expect(page.get_by_text("另一标签已保存新版本。",exact=False)).to_be_visible()
    mh(page,"sync")
    expect(page.get_by_label("渠道名称")).to_have_value("方舟·创作")
    page.get_by_role("button",name="保存渠道",exact=True).click()
    expect(page.get_by_role("status").filter(has_text="渠道已保存")).to_be_visible()
    checked_responses+=scan_responses(pending_responses)
    second.close()

    test_binding=prepare_grant(page,test_channel,"test",["gen-v1","edit-v1"],"Seedream 5.0 Flash",2,"0.20","0.40")
    reserve_details=page.locator(".mh-budget-details")
    expect(reserve_details.locator("ul")).not_to_be_visible()
    reserve_details.locator("summary").click()
    expect(reserve_details.get_by_text("CNY 0.20 / 次",exact=False)).to_be_visible()
    reserve_details.locator("summary").click()
    take(page,"authorization-"+key)
    confirm(page)
    page.keyboard.press("Escape")
    assert canvas_state(page)==before
    expect(page.locator(f'#model option[value="{test_binding}"]')).to_have_count(0)
    # A saved project can still refer to a route that now only has a test grant.
    with page.expect_download() as downloaded:
        click(page,"export")
    saved=json.loads(Path(downloaded.value.path()).read_text(encoding="utf-8"))
    saved["settings"]["workspace"]["model"]=test_binding
    page.locator("#project-input").set_input_files({
        "name":"saved-route.canvas.json","mimeType":"application/json","buffer":json.dumps(saved).encode()
    })
    expect(page.locator("#model")).to_have_value(test_binding)
    expect(page.locator("#model option:checked")).to_contain_text("原渠道不可用")
    click(page,"run")
    expect(page.get_by_role("dialog",name="模型")).to_be_visible()
    assert len(call_log(page,url))==0
    mh(page,"tab","grants")
    mh(page,"test",page.locator('[data-mh="test"]').first.get_attribute("data-id"))
    page.locator('input[name=step][value$="edit-v1"]').check()
    page.get_by_role("button",name="启动测试").click()
    expect(page.get_by_role("button",name="停止批次")).to_be_visible()
    expect(page.locator("#mh-run-report")).to_contain_text("本机像素检查",timeout=18000)
    expect(page.locator("#mh-run-report")).to_contain_text("保护区变化 0")
    expect(page.get_by_text("占用 2/2 次",exact=False)).to_be_visible()
    expect(page.get_by_role("button",name="启动测试")).to_be_disabled()
    take(page,"budget-exhausted-"+key,"#mh-run-report")
    assert [entry["account"] for entry in call_log(page,url)]==[0,0]
    checked_responses+=scan_responses(pending_responses)
    page.reload()
    expect(page.locator(".result-badge")).to_have_count(1)
    expect(page.locator("#model option:checked")).to_have_text("原渠道不可用")
    open_models(page)
    page.keyboard.press("Tab")
    unlock(page)
    expect(page.locator(".mh-sidebar")).to_contain_text("方舟·创作")
    mh(page,"tab","grants")
    expect(page.get_by_text("占用 2/2 次",exact=False)).to_be_visible()
    assert canvas_state(page)["canvas"]==before["canvas"]

    text=prepare_grant(page,openai_channel,"create",["diagram"],"GPT-5.4 mini",1,"0.01","0.01")
    confirm(page)
    assert text==text_binding
    create_binding=prepare_grant(page,create_channel,"create",["image.edit"],"Seedream 5.0 Flash",1,"0.20","0.20")
    confirm(page)
    page.keyboard.press("Escape")
    page.locator("#model").select_option(create_binding)
    expect(page.locator("#mock-label")).to_contain_text("余 1 次")
    expect(page.locator("#mock-label")).not_to_contain_text(re.compile(r"¥|CNY|USD|/ 次"))
    click(page,"request-preview")
    preview=page.get_by_role("dialog",name="请求预览")
    expect(preview).to_contain_text("方舟·创作 · ark.cn-beijing.volces.com")
    page.locator(".request-brief + details > summary").click()
    original_plan=json.loads(preview.locator(".json-view").first.inner_text())
    assert original_plan["target"]["upstreamModel"]=="doubao-seedream-5-0-flash-260915"
    no_secret(preview.inner_text())
    take(page,"canvas-route-"+key)
    page.keyboard.press("Escape")
    page.locator("#model").select_option(text_binding)
    click(page,"request-preview")
    expect(preview.locator(".request-error")).to_contain_text("请选择模型支持的任务类型")
    page.locator(".request-brief + details > summary").click()
    switched=json.loads(preview.locator(".json-view").first.inner_text())
    assert switched["operation"]==original_plan["operation"]
    assert switched["annotations"]==original_plan["annotations"]
    assert switched["referenceIds"]==original_plan["referenceIds"][:-1]
    assert original_plan["referenceIds"][-1]==original_plan["selectionGuidance"]["guideId"]
    page.keyboard.press("Escape")
    page.locator("#model").select_option(create_binding)
    click(page,"run")
    edited = page.locator(".object-label").get_by_text("编辑版本",exact=True)
    expect(edited).to_be_visible(timeout=18000)
    expect(page.locator("#save-state")).to_have_text("本地保存")
    assert [entry["account"] for entry in call_log(page,url)]==[0,0,1]
    assert hashlib.sha256(page.request.get(url+"/assets/studio-original.svg").body()).hexdigest()==source_before
    click(page,"image-inspector")
    page.locator('[data-tab="versions"]').click()
    result=edited.locator("xpath=../..").get_attribute("data-obj")
    page.locator(f'[data-compare="{result}"]').click()
    expect(page.locator("#compare-stats")).to_contain_text("0 个保护像素变化")
    assert re.search(r"[1-9][\d,]* 个变化像素",page.locator("#compare-stats").inner_text())
    take(page,"pixel-compare-"+key)
    page.keyboard.press("Escape")

    with page.expect_download() as downloaded:
        click(page,"export")
    file=Path(downloaded.value.path())
    backup=OUT/f"candidate-{key}.canvas.json"
    backup.write_bytes(file.read_bytes())
    # Downloaded backup remains outside the committed evidence.
    no_secret(backup.read_text(encoding="utf-8"))
    data=json.loads(backup.read_text(encoding="utf-8"))
    assert any(item["request"].get("target",{}).get("channelLabel")=="方舟·创作" for item in data["jobs"])
    assert "grantId" not in backup.read_text(encoding="utf-8")

    open_models(page)
    scan_storage(page)
    mh(page,"tab","usage")
    expect(page.locator(".mh-usage-list")).to_contain_text("方舟·创作")
    expect(page.locator(".mh-usage-list")).not_to_contain_text(re.compile(r"¥|CNY|USD|实际费用"))
    mh(page,"job")
    expect(page.get_by_text("请求详情",exact=True)).to_be_visible()
    expect(page.locator(".mh-budget-totals")).to_contain_text("实际费用")
    expect(page.locator(".mh-budget-totals")).to_contain_text("未知")
    take(page,"usage-"+key)

    page.keyboard.press("Escape")
    click(page,"project-menu")
    click(page,"new-project")
    expect(page.locator("#empty-canvas")).to_be_visible()
    expect(page.locator("#model")).to_have_value(text_binding)
    click(page,"composer")
    page.locator("#mode").select_option("diagram")
    page.locator("#prompt").fill("创建三个流程节点")
    click(page,"run")
    expect(page.locator(".kind-rect")).to_have_count(1,timeout=14000)
    assert [entry["account"] for entry in call_log(page,url)]==[0,0,1,2]

    open_models(page)
    mh(page,"channel",test_channel)
    page.get_by_label("API Key").fill(ROTATED_KEY)
    page.get_by_role("button",name="保存渠道",exact=True).click()
    expect(page.get_by_role("status").filter(has_text="渠道已保存")).to_be_visible()
    prepare_grant(page,test_channel,"test",["gen-v1","edit-v1"],"Seedream 5.0 Flash",2,"0.20","0.40")
    expect(page.get_by_text("已撤销",exact=False)).to_be_visible()
    confirm(page)
    page.locator('input[name=step][value$="edit-v1"]').check()
    page.get_by_role("button",name="启动测试").click()
    expect(page.get_by_role("button",name="停止批次")).to_be_visible()
    deadline=time.monotonic()+5
    while len(call_log(page,url))<5 and time.monotonic()<deadline:
        time.sleep(.03)
    mh(page,"stop")
    expect(page.locator("#mh-run-report")).to_contain_text("批次已停止")
    expect(page.locator("#mh-run-report")).to_contain_text("未执行")
    assert [entry["account"] for entry in call_log(page,url)]==[0,0,1,2,3]
    take(page,"batch-stopped-"+key,"#mh-run-report")

    mh(page,"lock")
    expect(page.get_by_role("button",name="解锁",exact=True)).to_be_visible()
    page.keyboard.press("Escape")
    page.locator("#model").select_option("mock")
    page.locator("#mode").select_option("text.generate")
    page.locator("#prompt").fill("凭据库锁定后 Mock 仍可运行")
    click(page,"run")
    expect(page.get_by_text("Mock · 指令摘要",exact=True).first).to_be_visible(timeout=10000)
    assert len(call_log(page,url))==5
    scan_storage(page)
    for path in directory.rglob("*"):
        if path.is_file():
            no_secret(path.read_bytes().decode("latin-1"))
    for message in console_messages:
        no_secret(message)
    if os.name == "nt":
        acl=subprocess.run(["icacls",str(directory/"data")],check=True,capture_output=True).stdout
        assert b"(F)" in acl and b"(I)" not in acl
    assert not errors and not unexpected and not offsite, (errors,unexpected,offsite)
    checked_responses+=scan_responses(pending_responses)
    measured_calls=call_log(page,url)
    reserves=ledger_summary(directory,[test_binding,test_binding,create_binding,text_binding,test_binding],measured_calls)
    record={"viewport":[width,height],"chromium":browser.version,"evidence":"fixture","externalServiceInvocations":0,
            "fixtureCalls":measured_calls,"directoryCalls":sum(x["type"]=="directory" for x in page.request.get(url+"/fixture-calls").json()),
            "protectedPixelsChanged":0,"sourceUnchanged":True,"scannedResponses":checked_responses,
            **reserves,"unexpectedDialogs":unexpected,"browserErrors":errors}
    context.close()
    with TemporaryDirectory(dir="test-results") as fresh, gateway(fresh) as imported_url:
        imported=browser.new_page(viewport={"width":width,"height":height})
        imported.goto(imported_url)
        expect(imported.locator('[data-obj="source"]')).to_be_visible()
        imported.locator("#project-input").set_input_files(backup)
        expect(imported.locator(".object-label").get_by_text("编辑版本",exact=True)).to_be_visible(timeout=16000)
        open_models(imported)
        expect(imported.get_by_role("button",name="创建凭据库",exact=True)).to_be_visible()
        assert call_log(imported,imported_url)==[]
        imported.close()
    backup.unlink()
    return record


if __name__ == "__main__":
    launch={"headless":True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"]=os.environ["CHROMIUM_PATH"]
    Path("test-results").mkdir(exist_ok=True)
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(**launch)
        records=[]
        for width,height in [(1440,900),(1280,720)]:
            with TemporaryDirectory(dir="test-results") as folder, gateway(folder) as url:
                records.append(exercise(browser,url,Path(folder),width,height))
                print(f"{width}×{height} MH-01 delivered fixture loop passed",flush=True)
        browser.close()
    (OUT/"browser-fixture.json").write_text(json.dumps(records,ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
