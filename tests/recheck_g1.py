"""Replay the preserved G1 observers in a disposable copy of the current candidate."""
import hashlib
import json
import os
from pathlib import Path
import runpy
import shutil
import subprocess
import sys
from contextlib import contextmanager


ROOT = Path(__file__).resolve().parents[1]
G1 = ROOT / "reviews" / "G1-alpha"
LAB = Path(os.environ.get("ZENO_G1_LAB", str(ROOT / "test-results" / "g1-r2" / "g1-lab"))).resolve()
OBSERVERS = {"stress", "precision_chain", "restore", "archive", "verify"}
BROWSER_TESTS = {"smoke", "alpha", "performance", "release", "gateway", "evolution", "archived"}
MAGIC = b"ZENO-PROJECT/1\n"


def install():
    review=LAB / "reviews" / "G1-alpha"
    app=review / "test-results" / "run"
    review_screens=review / "evidence" / "screens"
    review_screens.mkdir(parents=True,exist_ok=True)
    (review / "test-results").mkdir(parents=True,exist_ok=True)
    for name in ("src","backend","assets","tests","docs","scripts"):
        shutil.copytree(ROOT / name,app / name,dirs_exist_ok=True,ignore=shutil.ignore_patterns("__pycache__"))
    tracked=subprocess.check_output(["git","ls-files","-z"],cwd=ROOT).decode().split("\0")
    for name in filter(None,tracked):
        source=ROOT / name
        if source.is_file():
            target=app / name
            target.parent.mkdir(parents=True,exist_ok=True)
            shutil.copy2(source,target)
    shutil.copytree(G1 / "scripts",review / "scripts",dirs_exist_ok=True,
                    ignore=shutil.ignore_patterns("__pycache__"))
    shutil.copytree(ROOT / "local-data" / "live-alpha-release",app / "local-data" / "live-alpha-release",dirs_exist_ok=True)
    return review,app


@contextmanager
def canonical_package_reader():
    # G1 expected every download to be inline JSON. Keep its document comparison
    # and counts, while substituting stable asset digests for repeated byte strings.
    normal_loads=json.loads
    def loads(data,*args,**kwargs):
        if not isinstance(data,bytes) or not data.startswith(MAGIC):
            return normal_loads(data,*args,**kwargs)
        length=int.from_bytes(data[len(MAGIC):len(MAGIC)+4],"big")
        start=len(MAGIC)+4
        manifest=normal_loads(data[start:start+length])
        offset=start+length
        for asset in manifest["assets"]:
            mime,digest=asset["key"].split(":")
            assert hashlib.sha256(data[offset:offset+asset["size"]]).hexdigest()==digest,mime
            offset+=asset["size"]
        assert offset==len(data)
        return manifest["project"]
    json.loads=loads
    try:
        yield
    finally:
        json.loads=normal_loads


def run_cases(names):
    review,app=install()
    sys.path.insert(0,str(review / "scripts"))
    import run as harness
    harness.ROOT=ROOT
    env=harness.env
    def configured_env():
        variables=env()
        variables["PYTHONPATH"]=os.environ.get("PYTHONPATH","")
        return variables
    harness.env=configured_env

    for name in names:
        if name in BROWSER_TESTS:
            fixture=name in {"release","gateway","evolution"}
            with harness.server(fixture) as variables:
                variables.update(ZENO_RELEASE_ACCEPTANCE="fixture" if fixture else "verify-archived",
                                 ZENO_EVOLUTION_ACCEPTANCE="fixture",
                                 ZENO_PERFORMANCE_OUTPUT=str(review / "evidence" / "performance"))
                script="release" if name=="archived" else name
                with (review / "evidence" / (name+".txt")).open("w",encoding="utf-8") as log:
                    result=subprocess.run([sys.executable,"tests/browser_"+script+".py"],cwd=app,env=variables,
                                          stdout=log,stderr=subprocess.STDOUT,timeout=240)
                    print("exit",result.returncode,file=log)
                result.check_returncode()
        elif name in OBSERVERS:
            if name in {"stress","restore"}:
                with canonical_package_reader():
                    script=review / "scripts" / (name+".py")
                    if name=="restore":
                        # The archived version now opens read-only. Add the explicit publication action.
                        text=script.read_text(encoding="utf-8")
                        step='p.locator(f\'[data-version="{image}"]\').click();saved(p)'
                        assert step in text
                        enabled=step.replace(";saved(p)", """;assert not state()['branch'];p.locator(f'[data-restore-version="{image}"]').click();saved(p)""")
                        patched=script.with_name("restore_explicit.py")
                        patched.write_text(text.replace(step,enabled),encoding="utf-8")
                        script=patched
                    runpy.run_path(str(script),run_name="__main__")
                if name=="restore":
                    record=json.loads((review/"evidence"/"restore.json").read_bytes())
                    assert record["restored"]["branch"] and record["restored"]["regions"]==record["before"]["regions"]
                    assert record["restored"]["title"].startswith(record["before"]["title"])
                    assert all(all(record[backup].values()) for backup in ("out2","final")),record
                else:
                    record=json.loads((review/"evidence"/"stress.json").read_bytes())
                    assert len(record["edits"])==len(record["lock"])==10 and record["chain"],record
                    assert all(edit["protectedChanges"]==0 for edit in record["lock"]),record
                    assert all(record["roundtrip"].values()),record
            else:
                runpy.run_path(str(review / "scripts" / (name+".py")),run_name="__main__")
                if name=="precision_chain":
                    record=json.loads((review/"evidence"/"precision.json").read_bytes())["history"]
                    assert record["jobs"]==32 and record["versions"]==34 and record["chain"],record
                    assert record["violations"]==0 and all(record["unchanged"].values()),record
                if name=="archive":
                    record=json.loads((review/"evidence"/"archive.json").read_bytes())
                    assert all(case["matches"] and case["protectedChanges"]==0 for case in record["release"].values()),record
                    assert record["gateway"]["count"]==11,record
                    assert all(case["replayPNG"] and case.get("violation",0)==0 and case.get("donorError",0)==0
                               for case in record["gateway"]["rows"]),record
                if name=="verify":
                    record=json.loads((review/"evidence"/"verification.json").read_bytes())
                    assert record["archiveMismatches"]==record["secretPatternHits"]==0,record
                    assert len(record["sequence"])==2 and all(
                        operation["op"]=="image.edit" and operation["target"] and operation["refs"]==1
                        for operation in record["sequence"]),record
        else:
            raise SystemExit("Unknown G1 observer: "+name)
        print(name+" finished",flush=True)


if __name__=="__main__":
    run_cases(sys.argv[1:] or ["smoke","alpha","performance","release","gateway","evolution","archived",
                               "stress","precision_chain","restore","archive","verify"])
