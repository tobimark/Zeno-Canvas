"""Crash, migration and restore acceptance in a disposable real SQLite + browser workspace."""
import base64
import hashlib
import json
import os
from pathlib import Path
import socket
import sqlite3
from contextlib import closing
import subprocess
from tempfile import TemporaryDirectory
import time
from urllib.request import urlopen
from playwright.sync_api import sync_playwright, expect
from browser_fixtures import legacy_edit_project
from browser_provider_admin import click

OUT=Path("test-results/workspace")
OUT.mkdir(parents=True,exist_ok=True)
def start(home,port):
    (home/"fault-fixture").touch()
    proc=subprocess.Popen(["node","tests/workspace-server.mjs",str(home),str(port)],creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
    for _ in range(120):
        try:
            urlopen(f"http://127.0.0.1:{port}/",timeout=.5).close()
            return proc
        except OSError:
            time.sleep(.1)
    proc.kill()
    raise RuntimeError("Fixture startup failed")

def stop(proc):
    if proc.poll() is None: proc.kill()
    proc.wait(10)

def req(page,action,data=None):
    return page.evaluate("""async ([path,data])=>(await import('/src/workspace-client.js')).workspaceRequest(path,data??undefined)""",[action,data])

def rename(page,name):
    click(page,"project-menu")
    page.locator("#rename").fill(name)
    page.locator("#rename-form button").click()

def open_storage(page,screenshot):
    models=page.get_by_role("dialog",name="模型",exact=True)
    entry=models.get_by_role("button",name="数据与存储")
    expect(models.locator(".modal-head").get_by_role("button",name="数据与存储")).to_be_visible()
    expect(models.locator(".modal-body > *")).to_have_count(1)
    assert entry.bounding_box()["height"] < 48
    page.screenshot(path=str(OUT/screenshot),animations="disabled")
    entry.click()
    expect(page.get_by_role("dialog",name="数据与存储",exact=True)).to_be_visible()

with TemporaryDirectory(dir="test-results") as temp, sync_playwright() as pw:
    base=Path(temp).resolve()
    home=base/"first"
    home.mkdir()
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
    url=f"http://127.0.0.1:{port}"
    legacy=legacy_edit_project()
    ident=legacy["id"]
    payload=base64.b64decode(legacy["objects"][0]["src"].split(",")[1])
    job="req_workspace-fixture"
    (home/(job+".image")).write_bytes(payload)
    (home/(job+".json")).write_text(json.dumps({"id":job,"status":"success","result":{"type":"image","contentType":"image/png"}}))
    interrupted="req_interrupted-fixture"
    (home/(interrupted+".json")).write_text(json.dumps({"id":interrupted,"status":"running"}))
    subprocess.run(["node","--input-type=module","-e","import {createProviderStore} from './backend/provider-store.mjs';const s=createProviderStore(process.argv[1]);const {token}=await s.unlock('workspace-fixture-password',true);await s.update(token,'0',v=>{v.channels.push({id:'c-fixture',providerId:'ark',label:'Fixture',key:'fixture-preserve-only',bindings:[]})});s.lock()",str(home)],check=True)
    originals={p.name:hashlib.sha256(p.read_bytes()).digest() for p in home.iterdir()}
    proc=start(home,port)
    browser=pw.chromium.launch(executable_path=os.environ.get("CHROMIUM_PATH"))
    try:
        page=browser.new_page(viewport={"width":1440,"height":900})
        page.route("**/seed-old",lambda route:route.fulfill(body="<title>Seed</title>",content_type="text/html"))
        page.goto(url+"/seed-old")
        page.evaluate("""async p=>{
          const open=(name,v,stores)=>new Promise(resolve=>{const r=indexedDB.open(name,v);
            r.onupgradeneeded=()=>stores.forEach(s=>r.result.createObjectStore(s));r.onsuccess=()=>resolve(r.result);});
          const db=await open('intelligence-canvas',2,['projects','assets','meta']);
          const source=p.objects[0].src;
          const blob=await (await fetch(source)).blob();
          const key='image/png:'+await (await import('/src/workspace-client.js')).blobHash(blob);
          const tx=db.transaction(['projects','assets','meta'],'readwrite');
          for(const image of [p.objects[0],p.versions['archived-edit']]){image.assetKey=key;delete image.src;}
          tx.objectStore('assets').put(blob,key);
          tx.objectStore('projects').put({project:{...p,name:'检查点'},revision:7},'checkpoint:'+p.id);
          tx.objectStore('projects').put({project:p,revision:8},'project:'+p.id);
          tx.objectStore('meta').put(p.id,'active');
          await new Promise(resolve=>tx.oncomplete=resolve);db.close();
          const media=await open('zeno-media',1,['sequences']);
          const seq=media.transaction('sequences','readwrite');
          seq.objectStore('sequences').put({revision:4,fps:13,frames:[new File([blob],'frame.png',{type:blob.type})],videos:[]},p.id);
          await new Promise(resolve=>seq.oncomplete=resolve);media.close();
        }""",legacy)
        page.goto(url)
        expect(page.locator("#project-name")).not_to_have_text("")
        if page.locator("#project-name").inner_text()=="项目恢复":
            page.evaluate("async()=>(await import('/src/storage.js')).loadProjectEntry()")
        expect(page.locator("#project-name")).to_have_text(legacy["name"])
        entry="entry?kind=project&id="+ident
        head=req(page,entry)
        assert head["revision"]==8 and req(page,entry+"&previous=1")["revision"]==7
        doc=head["document"]
        assert doc["objects"][0]["annotations"]==legacy["objects"][0]["annotations"]
        assert doc["jobs"]==legacy["jobs"] and set(doc["versions"])==set(legacy["versions"])
        assert doc["objects"][0]["sourceId"]=="source" and doc["objects"][0]["assetKey"].endswith(hashlib.sha256(payload).hexdigest())
        assert req(page,"entry?kind=media&id="+ident)["document"]["frames"][0]["hash"]==hashlib.sha256(payload).hexdigest()
        stats=req(page,"check",{})
        assert req(page,"outputs")==[{"name":job+".image","hash":hashlib.sha256(payload).hexdigest()}]
        assert stats["projects"]==1 and stats["revisions"]==3 and stats["assets"]==2
        page.reload()
        expect(page.locator("#project-name")).to_have_text(legacy["name"])
        assert req(page,entry)==head and req(page,"stats")["revisions"]==3
        assert page.request.get(url+"/api/jobs/"+job+"/result").body()==payload
        assert page.request.get(url+"/api/jobs/"+interrupted).json()["status"]=="error"
        assert all(hashlib.sha256((home/name).read_bytes()).digest()==value for name,value in originals.items())
        (home/"fault.txt").write_text("full")
        rename(page,"空间耗尽时的草稿")
        expect(page.locator("#save-state")).to_have_text("保存失败")
        assert req(page,entry)==head and (home/"sqlite-full.observed").read_text()=="SQLITE_FULL"
        page.reload()
        expect(page.locator("#save-state")).to_have_text("只读恢复")
        expect(page.locator("#project-name")).to_have_text("空间耗尽时的草稿")
        (home/"fault.txt").unlink()
        stop(proc)
        proc=start(home,port)
        browser.close()
        browser=pw.chromium.launch(executable_path=os.environ.get("SECOND_BROWSER_PATH") or os.environ.get("CHROMIUM_PATH"))
        page=browser.new_page(viewport={"width":1440,"height":900})
        page.goto(url)
        expect(page.locator("#project-name")).not_to_have_text("")
        if page.locator("#project-name").inner_text()=="项目恢复":
            page.evaluate("async()=>(await import('/src/storage.js')).loadProjectEntry()")
        expect(page.locator("#project-name")).to_have_text(legacy["name"])
        assert req(page,entry)==head
        rename(page,"持久化验收")
        expect(page.locator("#save-state")).to_have_text("本地保存")
        committed=req(page,entry)
        (home/"fault.txt").write_text("crash")
        rename(page,"崩溃中的未提交修改")
        proc.wait(15)
        (home/"fault.txt").unlink()
        proc=start(home,port)
        page=browser.new_page(viewport={"width":1440,"height":900})
        page.goto(url)
        expect(page.locator("#project-name")).to_have_text("持久化验收")
        assert req(page,entry)==committed
        cdp=page.context.new_cdp_session(page)
        cdp.send("Storage.clearDataForOrigin",{"origin":url,"storageTypes":"all"})
        page.reload()
        expect(page.locator("#project-name")).to_have_text("持久化验收")
        page.set_viewport_size({"width":826,"height":713})
        click(page,"settings")
        expect(page.get_by_role("button",name="解锁",exact=True)).to_be_visible()
        open_storage(page,"model-storage-locked.png")
        page.set_viewport_size({"width":1440,"height":900})
        page.locator('[data-storage="check"]').click()
        expect(page.locator("#storage-message")).to_contain_text("校验通过")
        page.locator('[data-storage="backup"]').click()
        expect(page.locator("#storage-message")).to_contain_text("备份已校验")
        backup=Path(page.locator("#storage-backup").input_value())
        with closing(sqlite3.connect(backup.as_uri()+"?mode=ro",uri=True)) as db:
            envelope=db.execute("SELECT ciphertext FROM vault WHERE id=1").fetchone()[0].encode()
            assert hashlib.sha256(envelope).digest()==originals["providers.enc"]
        assert b"fixture-preserve-only" not in backup.read_bytes()
        assert backup.exists() and any(name.startswith("auto-") for name in req(page,"stats")["backups"])
        page.screenshot(path=str(OUT/"storage.png"))
        target=base/"relocated"
        page.locator("#storage-destination").fill(str(target))
        page.locator('[data-storage="move"]').click()
        expect(page.locator("#storage-message")).to_contain_text("下次启动")
        stop(proc)
        proc=start(home,port)
        page.reload()
        expect(page.locator("#project-name")).to_have_text("持久化验收")
        assert Path(req(page,"stats")["directory"])==target and req(page,entry)==committed
        stop(proc)
        home=base/"second"
        home.mkdir()
        proc=start(home,port)
        page=browser.new_page()
        page.goto(url)
        expect(page.locator("#project-name")).to_have_text("空间改造实验")
        expect(page.locator("#save-state")).to_have_text("本地保存")
        portable=home/"import.sqlite"
        import shutil
        shutil.copyfile(backup,portable)
        req(page,"configure",{"source":str(portable)})
        stop(proc)
        proc=start(home,port)
        page=browser.new_page()
        page.goto(url)
        expect(page.locator("#project-name")).to_have_text("持久化验收")
        assert req(page,"check",{})["assets"]==2 and req(page,entry)==committed
        assert req(page,"entry?kind=media&id="+ident)["revision"]==4
        assert page.request.get(url+"/api/jobs/"+job+"/result").body()==payload
        click(page,"settings")
        page.get_by_label("本机口令").fill("workspace-fixture-password")
        page.get_by_role("button",name="解锁",exact=True).click()
        expect(page.get_by_role("button",name="锁定凭据库")).to_be_visible()
        open_storage(page,"model-storage-unlocked.png")
        print("PASS v2 IDB + checkpoint + sequence + encrypted vault + legacy jobs, idempotency, actual SQLITE_FULL, draft, process kill inside transaction, browser data clear, second profile, relocation, verified portable backup restore")
    finally:
        stop(proc)
        browser.close()
