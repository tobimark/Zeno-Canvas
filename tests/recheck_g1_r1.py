"""Re-run the relevant G1-R1 Chrome observations against the current candidate."""
import json
import os
from pathlib import Path
import runpy
import shutil
import sys


sys.dont_write_bytecode=True
ROOT=Path(__file__).resolve().parents[1]
LAB=ROOT/"test-results"/"g1-r2"/"r1-lab"
REVIEW=LAB/"reviews"/"G1-R1-alpha"
APP=REVIEW/"test-results"/"run"
EVIDENCE=REVIEW/"evidence"


def install():
    for path in (APP,EVIDENCE/"screens"):
        path.mkdir(parents=True,exist_ok=True)
    for name in ("src","backend","assets","tests","docs","scripts"):
        shutil.copytree(ROOT/name,APP/name,dirs_exist_ok=True,ignore=shutil.ignore_patterns("__pycache__"))
    for name in ("package.json","server.mjs","index.html"):
        shutil.copy2(ROOT/name,APP)
    for name in ("G1-alpha","G1-R1-alpha"):
        shutil.copytree(ROOT/"reviews"/name/"scripts",LAB/"reviews"/name/"scripts",dirs_exist_ok=True,
                        ignore=shutil.ignore_patterns("__pycache__"))


def replay():
    install()
    sys.path.insert(0,str(REVIEW/"scripts"))
    import lab
    lab.run.ROOT=ROOT

    # The preserved runner redirects all outputs into the disposable review and
    # retains its provider credential scrubbing. Use the caller's Playwright installation.
    base_env=lab.run.env
    def configured_env():
        env=base_env()
        env["PYTHONPATH"]=os.environ.get("PYTHONPATH","")
        return env
    lab.run.env=configured_env

    for suffix in ("","--protect"):
        sys.argv=["revise.py"]+([suffix] if suffix else [])
        runpy.run_path(str(REVIEW/"scripts"/"revise.py"),run_name="__main__")
        name="revise-protect" if suffix else "revise"
        observed=json.loads((EVIDENCE/(name+".json")).read_bytes())
        assert observed["savedReopened"]==observed["reviseEscape"]==observed["reloaded"],observed

    sys.argv=["probes.py","parallel","unknown","cap","corruption"]
    runpy.run_path(str(REVIEW/"scripts"/"probes.py"),run_name="__main__")
    observed=json.loads((EVIDENCE/"probes.json").read_bytes())
    assert not any(name.startswith("error-") for name in observed),observed
    assert observed["parallel"]["admissions"]==[202,202] and observed["parallel"]["reloadedSame"]
    assert observed["unknown"]["posts"]==1 and observed["unknown"]["final"]["jobs"][0]["result"]
    assert observed["capacity"]["received"]==[200] and observed["capacity"]["reopen"]["jobs"][0]["status"]=="ready"
    assert observed["corruptExistingBlob"]["after"]["images"]==4 and observed["corruptExistingBlob"]["after"]["state"]=="本地保存"

    import workflow
    with lab.server(True) as env,lab.sync_playwright() as runtime:
        browser=runtime.chromium.launch(executable_path=env["CHROMIUM_PATH"])
        flow=workflow.flow(browser,env)
        fresh=workflow.recover(browser,env)
        assert fresh["n"]==10 and fresh["jobs"][0]["result"]
        assert len(flow["afterAdd"]["areas"])==len(flow["beforeAdd"]["areas"])+1
        assert flow["afterAdd"]["refs"]==flow["beforeAdd"]["refs"]==["ref1"]
        assert flow["undoAdd"]==flow["beforeAdd"]
        assert flow["contextAfterReload"]==flow["beforeAdd"]["context"]
        evidence={"flow":flow,"recover":fresh}
        legacy=Path(os.environ.get("ZENO_LEGACY_BACKUP",
            ROOT/"test-results"/"g1-r1"/"baseline"/"reviews"/"G1-alpha"/"test-results"/"run"/"large.json"))
        if legacy.is_file():
            page=lab.boot(browser,env)
            page.locator("#project-input").set_input_files(legacy)
            lab.settle(page,32)
            page.reload()
            lab.settle(page,32)
            exported=APP/"restored-alpha2.zeno"
            lab.export(page,exported)
            old=json.loads(legacy.read_bytes())
            new=lab.unpack(exported.read_bytes())
            for obj in old["objects"]:
                if "src" in obj:
                    obj["assetKey"]="image/png:"+lab.hashlib.sha256(workflow.base64.b64decode(obj.pop("src").split(",")[1])).hexdigest()
            assert old["objects"]==new["objects"]
            evidence["originalAlpha2Backup"]={"bytes":legacy.stat().st_size,"newBytes":exported.stat().st_size,
                                               "objects":len(new["objects"]),"sameAssetHashes":True}
        browser.close()
    (EVIDENCE/"workflow.json").write_text(json.dumps(evidence,ensure_ascii=False,indent=2),encoding="utf-8")
    print("G1-R1 observations and Alpha.4 invariants verified.",flush=True)


if __name__=="__main__":
    replay()
