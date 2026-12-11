"""Reproduce the audited races against an isolated, credential-free provider fixture."""
import json
import os
from pathlib import Path
from tempfile import TemporaryDirectory
from urllib.parse import urlparse

from workspace_fixtures import ledger_rows, fresh_example, fault_db
from playwright.sync_api import expect, sync_playwright

from browser_fixtures import write_backup_image
from browser_provider_admin import (FIXTURE_KEYS, ROTATED_KEY, add_channel, call_log, click, confirm, gateway,
                                    mh, no_secret, open_models, prepare_grant, unlock)


OUT = Path(os.environ.get("ZENO_MH01_REMEDIATION_OUTPUT", "test-results/mh01-r1/targeted"))
OUT.mkdir(parents=True, exist_ok=True)


def ledger(folder):
    return sorted(ledger_rows(folder),
                  key=lambda row: row["sequence"])


def import_edit_project(page):
    project = page.evaluate("""async () => {
      const {demoProject} = await import('/src/model.js');
      const project = demoProject();
      const source = project.objects.find(item => item.id === 'source');
      const refs = ['qa-ref-one','qa-ref-two'];
      source.annotations = [
        {id:'qa-area',type:'ellipse',x:.22,y:.42,w:.55,h:.33,role:'edit',intent:'保留轮廓，匹配参考材质',referenceIds:refs},
        {id:'qa-protect',type:'rect',x:.43,y:.53,w:.09,h:.07,role:'protect'}
      ];
      const canvas = document.createElement('canvas');
      canvas.width = canvas.height = 64;
      const ctx = canvas.getContext('2d');
      for (const [index,id] of refs.entries()) {
        ctx.fillStyle = index ? '#9a7954' : '#283a31';
        ctx.fillRect(0,0,64,64);
        project.objects.push({id,title:id,kind:'image',src:canvas.toDataURL(),x:1200+index*155,y:70,
          w:120,h:120,pixelWidth:64,pixelHeight:64,annotations:[]});
      }
      project.name = '审计复验：双参考和保护区';
      project.settings.workspace = {model:'mock',mode:'image.edit',activeSource:'source',targetPinned:true,
        expanded:true,explicitRefs:refs,prompt:'A 渠道已确认的编辑'};
      return project;
    }""")
    previous=page.evaluate("sessionStorage.getItem('zeno:active-project')")
    page.locator("#project-input").set_input_files({
        "name":"mh01-race.canvas.json","mimeType":"application/json","buffer":json.dumps(project).encode()
    })
    page.wait_for_function("old=>sessionStorage.getItem('zeno:active-project')!==old",arg=previous)
    expect(page.locator("#project-name")).to_have_text(project["name"])
    expect(page.locator("#save-state")).to_have_text("本地保存")


def hold_refresh(page, keyboard=False):
    expect(page.locator("#toast")).to_be_hidden(timeout=8000)
    if keyboard:
        page.bring_to_front()
        page.wait_for_function("document.hasFocus() && document.visibilityState === 'visible'")
        page.locator("#prompt").focus()
        expect(page.locator("#prompt")).to_be_focused()
        # Drain the normal focus refresh before intercepting the execute refresh.
        with page.expect_response(lambda response: response.url.endswith("/api/models")):
            page.evaluate("window.dispatchEvent(new Event('focus'))")
    requests=[]
    page.route("**/api/models",lambda route: requests.append(route),times=1)
    if keyboard:
        page.keyboard.press("Control+Enter")
    else:
        click(page,"run")
    for _ in range(60):
        if requests:
            return requests[0]
        page.wait_for_timeout(25)
    raise AssertionError("Expected the model refresh triggered by execute")


def config(page, command):
    return page.evaluate("""async command => {
      const {adminApi} = await import('/src/remote.js');
      const catalog = await adminApi('catalog');
      if (command.defaultId) return adminApi('default',{method:'PUT',value:{bindingId:command.defaultId},revision:catalog.revision});
      const channel = catalog.channels.find(item => item.id === command.channelId);
      return adminApi('channels/'+channel.id,{method:'PATCH',revision:catalog.revision,value:{
        providerId:channel.providerId,label:channel.label,enabled:channel.enabled,bindings:channel.bindings,
        credentialAction:'replace',writeOnlyKey:command.key}});
    }""",command)


def screenshot(page,name):
    expect(page.locator("#toast")).to_be_hidden(timeout=8000)
    page.screenshot(path=str(OUT/(name+".png")),animations="disabled")


def exercise(browser, url, folder, width, height):
    ctx=browser.new_context(viewport={"width":width,"height":height},accept_downloads=True)
    page=ctx.new_page()
    page.set_default_timeout(12000)
    posts=[]
    errors=[]
    nonlocal_requests=[]
    def request_seen(request):
        if not request.url.startswith((url+"/","blob:","data:")):
            nonlocal_requests.append(request.url)
        if request.method=="POST" and request.url in {url+"/api/jobs",url+"/api/assets",url+"/api/admin/grants"}:
            posts.append(request)
    page.on("pageerror",lambda failure:errors.append(str(failure)))
    page.on("request",request_seen)
    discard=[False]
    page.on("dialog",lambda dialog:dialog.accept() if discard[0] and dialog.message.startswith("放弃此渠道") else dialog.dismiss())
    assert page.goto(url).headers["x-zeno-fixture"]=="1"
    expect(page.locator('[data-obj="source"]')).to_be_visible()
    import_edit_project(page)
    open_models(page)
    unlock(page,create=True)
    first=add_channel(page,"ark","QA-A",FIXTURE_KEYS[0],["seedream"])
    second=add_channel(page,"ark","QA-B",FIXTURE_KEYS[1],["seedream"])
    third=add_channel(page,"openai","QA-C",FIXTURE_KEYS[2],["openai","openai-text"])
    fourth=add_channel(page,"openai","QA-D",FIXTURE_KEYS[2],["openai-text"])
    probes=[]
    for channel,statuses in [(third,["只读目录可用","目录为空","没有模型权限"]),(fourth,["试连超时"])]:
        mh(page,"channel",channel)
        page.locator(".mh-manual summary").click()
        page.get_by_label("能力模板").select_option("openai-text")
        page.get_by_label("上游型号").fill("qa-pending-model")
        for expected in statuses:
            mh(page,"models")
            expect(page.locator(".mh-probe")).to_contain_text(expected)
            expect(page.get_by_label("上游型号")).to_have_value("qa-pending-model")
            expect(page.get_by_label("能力模板")).to_have_value("openai-text")
            probes.append(expected)
        page.get_by_label("上游型号").fill("")

    before_grants=len(posts)
    a=prepare_grant(page,first,"create",["image.edit"],"Seedream 5.0 Flash",3,"0.20","0.60")
    mh(page,"channel",second)
    mh(page,"budget")
    expect(page.locator('[data-mh="confirm-grant"]')).to_have_count(0)
    expect(page.locator('select[name="channel"]')).to_have_value(second)
    expect(page.locator(".mh-message")).to_have_text("")
    assert len(posts)==before_grants
    screenshot(page,"grant-context-"+str(width))
    b=prepare_grant(page,second,"create",["image.edit"],"Seedream 5.0 Flash",3,"0.20","0.60")
    mh(page,"channel",third)
    mh(page,"budget",page.locator(".mh-binding").filter(has_text="gpt-5.4-mini").locator('[data-mh="budget"]').get_attribute("data-id"))
    expect(page.locator('[data-mh="confirm-grant"]')).to_have_count(0)
    expect(page.locator('select[name="channel"]')).to_have_value(third)
    expect(page.locator('input[name="total"]')).to_have_value("")
    expect(page.get_by_text("总预留 USD")).to_be_visible()
    prepare_grant(page,second,"create",["image.edit"],"Seedream 5.0 Flash",3,"0.20","0.60")
    confirm(page)
    prepare_grant(page,first,"create",["image.edit"],"Seedream 5.0 Flash",3,"0.20","0.60")
    confirm(page)
    mh(page,"channel",first)
    mh(page,"default",a)
    mh(page,"new-channel","ark")
    page.get_by_label("渠道名称").fill("QA-未保存")
    page.get_by_label("API Key").fill("mh-fixture-unsaved-key")
    expect(page.locator('[data-mh="default"][data-id="mock"]')).to_be_disabled()
    page.keyboard.press("Escape")
    expect(page.get_by_label("渠道名称")).to_have_value("QA-未保存")
    discard[0]=True
    page.keyboard.press("Escape")
    discard[0]=False
    expect(page.locator("#provider-settings")).to_have_count(0)

    page.locator("#model").select_option(a)
    click(page,"request-preview")
    page.locator(".request-brief + details > summary").click()
    preview=json.loads(page.locator(".json-view").first.inner_text())
    assert preview["target"]["channelLabel"]=="QA-A"
    assert preview["referenceIds"]==["qa-ref-one","qa-ref-two",preview["selectionGuidance"]["guideId"]]
    assert preview["annotations"][0]["intent"]=="保留轮廓，匹配参考材质"
    page.keyboard.press("Escape")
    startup_posts=len(posts)
    rejected=[]
    def rejected_intent(name, post_count, job_count):
        assert len(posts)==post_count and len(ledger(folder))==job_count
        assert len(call_log(page,url))==job_count
        rejected.append({"scenario":name,"newPosts":len(posts)-post_count,"newReserves":len(ledger(folder))-job_count})

    pending=hold_refresh(page)
    page.locator("#model").select_option(b)
    page.locator("#prompt").fill("B 渠道下一条尚未执行的草稿")
    pending.continue_()
    expect(page.locator("#toast")).to_contain_text("指令或画布已变更")
    expect(page.locator("#prompt")).to_have_value("B 渠道下一条尚未执行的草稿")
    rejected_intent("mouse-route-and-next-draft",startup_posts,0)
    page.screenshot(path=str(OUT/("stale-intent-"+str(width)+".png")),animations="disabled")
    page.locator("#model").select_option(a)
    page.locator("#prompt").fill("A 渠道已确认的编辑")
    pending=hold_refresh(page,keyboard=True)
    page.locator('[data-remove-ref="source"]').click()
    pending.continue_()
    expect(page.locator("#toast")).to_contain_text("指令或画布已变更")
    rejected_intent("keyboard-target",startup_posts,0)
    import_edit_project(page)
    page.locator("#model").select_option(a)
    click(page,"image-inspector")
    pending=hold_refresh(page,keyboard=True)
    page.locator('[data-remove-region="1"]').click()
    page.locator('[data-remove-ref="qa-ref-two"]').click()
    pending.continue_()
    expect(page.locator("#toast")).to_contain_text("指令或画布已变更")
    rejected_intent("keyboard-region-and-reference",startup_posts,0)

    import_edit_project(page)
    page.locator("#model").select_option(a)
    other=ctx.new_page()
    other.goto(url)
    open_models(other)
    unlock(other)
    pending=hold_refresh(page,keyboard=True)
    config(other,{"defaultId":b})
    pending.continue_()
    edited=page.locator(".object-label").get_by_text("编辑版本",exact=True)
    expect(edited).to_be_visible(timeout=18000)
    admitted=[request.post_data_json for request in posts[startup_posts:] if request.url==url+"/api/jobs"]
    assert len(admitted)==1
    body=admitted[0]
    for field in ("prompt","operation","sourceId","referenceIds","annotations"):
        assert body[field]==preview[field]
    assert body["model"]==a and body["routeRevision"]==preview["target"]["revision"]
    assert len(body["imageAssets"])==4 and len(set(body["imageAssets"]))==4
    actual=ledger(folder)
    assert len(actual)==1 and actual[0]["routeSnapshot"]["bindingId"]==a and actual[0]["reserveMicros"]==200000
    assert [entry["account"] for entry in call_log(page,url)]==[0]
    click(page,"image-inspector")
    page.locator('[data-tab="versions"]').click()
    result_id=edited.locator("xpath=../..").get_attribute("data-obj")
    page.locator('[data-compare="'+result_id+'"]').click()
    expect(page.locator("#compare-stats")).to_contain_text("0 个保护像素变化")
    assert int(page.locator("#compare-stats").inner_text().split(" ")[0].replace(",",""))>0
    screenshot(page,"dual-reference-"+str(width))
    page.keyboard.press("Escape")

    page.locator("#prompt").fill("旧 Key 授权必须失效")
    check_count=len(posts)
    pending=hold_refresh(page)
    config(other,{"channelId":first,"key":ROTATED_KEY})
    pending.continue_()
    expect(page.locator("#toast")).to_contain_text("渠道或授权已变更")
    rejected_intent("gateway-key-rotation",check_count,1)
    other.close()

    # Export an actual binary package after Key rotation and inspect its project manifest.
    asset=write_backup_image(folder/"archive-fixture.png")
    images_before=page.locator(".kind-image").count()
    page.locator("#image-input").set_input_files(asset)
    expect(page.locator(".kind-image")).to_have_count(images_before+1)
    page.locator('#tools [data-tool="select"]').click()
    for _ in range(3):
        page.keyboard.press("Control+a")
        page.keyboard.press("Control+d")
    expect(page.locator("#save-state")).to_have_text("本地保存")
    with page.expect_download() as downloaded:
        click(page,"export")
    package=Path(downloaded.value.path()).read_bytes()
    magic=b"ZENO-PROJECT/1\n"
    assert package.startswith(magic)
    offset=len(magic)+4
    length=int.from_bytes(package[len(magic):offset],"big")
    manifest=package[offset:offset+length].decode("utf-8")
    no_secret(manifest)
    no_secret(package.decode("latin-1"))
    assert json.loads(manifest)["project"]["jobs"]
    assert all(('"'+key+'"') not in manifest for key in ["grantId","credentialRef","providerSession","writeOnlyKey","apiKey","password"])
    assert not errors and not nonlocal_requests
    ctx.close()
    return {"viewport":[width,height],"probeOutcomes":probes,"staleIntent":rejected,
            "defaultOnly":{"account":0,"references":2,"selectionGuide":True,
                           "reservedMicros":200000,"protectedPixelsChanged":0},
            "archive":{"bytes":len(package),"secretHits":0},"realExecutions":0}


def restart_history(browser, folder):
    page=browser.new_page(viewport={"width":1280,"height":720})
    ids=["qa-history-"+str(index).zfill(3) for index in range(31,0,-1)]
    with gateway(folder,delay_ms=1) as url:
        port=urlparse(url).port
        page.goto(url)
        open_models(page)
        unlock(page,create=True)
        channel=add_channel(page,"openai","QA 历史批次",FIXTURE_KEYS[2],["openai-text"])
        binding=prepare_grant(page,channel,"test",["nodes-v1"],"GPT-5.4 mini",34,"0.20","6.80")
        confirm(page)
        grant=page.locator('[data-mh="test"]').get_attribute("data-id")
        page.evaluate("""async ({ids,grant,binding}) => {
          const {adminApi} = await import('/src/remote.js');
          for (const id of ids) {
            await adminApi('runs',{method:'POST',value:{runId:id,grantId:grant,steps:[{bindingId:binding,caseId:'nodes-v1'}]}});
            for (let retry=0;retry<60;retry++) {
              const status = (await adminApi('runs/'+id)).status;
              if (status === 'complete') break;
              if (status !== 'running' || retry === 59) throw Error('Fixture batch did not complete');
              await new Promise(resolve=>setTimeout(resolve,35));
            }
          }
        }""",{"ids":ids,"grant":grant,"binding":binding})
        assert len(call_log(page,url))==31

    with gateway(folder,port=port,delay_ms=4000) as url:
        page.reload()
        open_models(page)
        unlock(page)
        mh(page,"tab","grants")
        expect(page.locator('[data-mh="open-run"]').first).to_have_attribute("data-id",ids[-1])
        mh(page,"next-batches")
        expect(page.locator('[data-mh="open-run"]').first).to_have_attribute("data-id",ids[0])
        mh(page,"prev-batches")
        expect(page.locator('[data-mh="open-run"]').first).to_have_attribute("data-id",ids[-1])
        lost=[]
        def drop_response(route):
            reply=route.fetch()
            lost.append(reply.status)
            route.abort()
        page.route("**/api/admin/runs",drop_response,times=1)
        interrupted="qa-history-interrupted"
        assert page.evaluate("""async ({interrupted,grant,binding}) => {
          const {adminApi} = await import('/src/remote.js');
          const step={bindingId:binding,caseId:'nodes-v1'};
          try { await adminApi('runs',{method:'POST',value:{runId:interrupted,grantId:grant,steps:[step,step]}}); }
          catch { return true; }
          return false;
        }""",{"interrupted":interrupted,"grant":grant,"binding":binding})
        assert lost==[200]
        for _ in range(60):
            if call_log(page,url):
                break
            page.wait_for_timeout(25)
        assert [entry["account"] for entry in call_log(page,url)]==[2]
        assert ledger(folder)[-1]["status"]=="running"

    with gateway(folder,port=port) as url:
        page.reload()
        open_models(page)
        unlock(page)
        mh(page,"tab","grants")
        expect(page.locator('[data-mh="open-run"]').first).to_have_attribute("data-id",interrupted)
        mh(page,"open-run",interrupted)
        expect(page.locator("#mh-run-report")).to_contain_text("网关重启")
        expect(page.locator("#mh-run-report")).to_contain_text("未执行")
        page.locator("#mh-run-report").scroll_into_view_if_needed()
        screenshot(page,"history-restart")
        assert not call_log(page,url) and len(ledger(folder))==32
        assert sum(job["reserveMicros"] for job in ledger(folder))==6400000
    page.close()
    return {"persistedBatches":32,"initialPage":30,"responseLostAfterAccepted":True,
            "newExecutionsAfterRestart":0,"reservedMicros":6400000}


if __name__ == "__main__":
    Path("test-results").mkdir(exist_ok=True)
    launch={"headless":True}
    if os.environ.get("CHROMIUM_PATH"):
        launch["executable_path"]=os.environ["CHROMIUM_PATH"]
    with sync_playwright() as runtime:
        browser=runtime.chromium.launch(**launch)
        evidence=[]
        for width,height in [(1440,900),(1280,720)]:
            with TemporaryDirectory(dir="test-results") as directory, gateway(directory,"success,empty,denied,timeout") as url:
                evidence.append(exercise(browser,url,Path(directory),width,height))
                print(f"{width}×{height} MH-01 independent defect scenarios passed",flush=True)
        with TemporaryDirectory(dir="test-results") as directory:
            history=restart_history(browser,Path(directory))
            print("MH-QA-03 history pagination and cold restart passed",flush=True)
        browser.close()
    (OUT/"targeted.json").write_text(json.dumps({"viewports":evidence,"history":history},ensure_ascii=False,indent=2)+"\n",encoding="utf-8")
