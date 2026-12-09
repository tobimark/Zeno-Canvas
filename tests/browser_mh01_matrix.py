"""Reproduce the local, injected and extension browser regressions without live accounts."""
import json
import os
from pathlib import Path
import socket
import subprocess
import sys
from tempfile import TemporaryDirectory
import time
from urllib.request import build_opener, ProxyHandler


GROUPS={
    "local":["smoke","design","alpha","reliability","integrity","performance"],
    "fixture":["gateway","reliability","integrity","release","evolution","game_prop"],
    "extension":["integrity"],
}
OUT=Path(os.environ.get("ZENO_MH01_MATRIX_OUTPUT","test-results/mh01-r1/matrix"))
fetch=build_opener(ProxyHandler({})).open


def execute(name,mode,output=OUT):
    env={key:value for key,value in os.environ.items()
         if not key.startswith(("ZENO_","ARK_","OPENAI_","CANVAS_URL"))}
    with socket.socket() as sock:
        sock.bind(("127.0.0.1",0))
        port=sock.getsockname()[1]
    url=f"http://127.0.0.1:{port}"
    env.update(PORT=str(port),CANVAS_URL=url,ZENO_R1_MODE=mode,ZENO_R2_MODE=mode,ZENO_MAX_PAID_CALLS="0",
               ZENO_EVOLUTION_ACCEPTANCE="fixture",ZENO_RELEASE_ACCEPTANCE="fixture",ZENO_GAME_PROP="fixture",
               PYTHONUTF8="1")
    key=name+"-"+mode
    with TemporaryDirectory(dir="test-results") as directory:
        folder=Path(directory).resolve()
        env["ZENO_FIXTURE_DIRECTORY"]=str(folder/"data")
        env["ZENO_DATA_DIR"]=str(folder/"workspace")
        (folder/"fault-fixture").touch()
        env["ZENO_DISPOSABLE_MARKER"]=str(folder/"fault-fixture")
        for variable in ["ZENO_R1_OUTPUT","ZENO_R2_OUTPUT","ZENO_PERFORMANCE_OUTPUT","ZENO_SCREENSHOTS"]:
            env[variable]=str(folder/"results")
        script={"local":"server.mjs","fixture":"tests/fixture-server.mjs","extension":"tests/fixture-extension.mjs"}[mode]
        server=subprocess.Popen(["node",script],env=env,stdout=subprocess.DEVNULL,
                                creationflags=getattr(subprocess,"CREATE_NO_WINDOW",0))
        try:
            for _ in range(60):
                if server.poll() is not None:
                    raise RuntimeError("The isolated server exited")
                try:
                    with fetch(url+"/api/models",timeout=1) as response:
                        assert response.headers.get("x-zeno-fixture")=={"local":None,"fixture":"1","extension":"extension"}[mode]
                        if mode=="local":
                            assert [item["id"] for item in json.load(response) if item["ready"]]==["mock"]
                    break
                except OSError:
                    time.sleep(.15)
            else:
                raise TimeoutError(key)
            started=time.monotonic()
            result=subprocess.run([sys.executable,"tests/browser_"+name+".py"],env=env,capture_output=True,timeout=240)
            (output/(key+".txt")).write_bytes(result.stdout+result.stderr)
            print(key,result.returncode,flush=True)
            return {"test":key,"exit":result.returncode,"seconds":round(time.monotonic()-started,2)}
        finally:
            server.terminate()
            server.wait(timeout=10)


if __name__=="__main__":
    modes=sys.argv[1:] or list(GROUPS)
    if any(mode not in GROUPS for mode in modes):
        raise SystemExit("Available groups: local, fixture, extension")
    OUT.mkdir(parents=True,exist_ok=True)
    Path("test-results").mkdir(exist_ok=True)
    rows=[execute(name,mode) for mode in modes for name in GROUPS[mode]]
    (OUT/("matrix-"+"-".join(modes)+".json")).write_text(json.dumps(rows,indent=2)+"\n",encoding="utf-8")
    sys.exit(1 if any(row["exit"] for row in rows) else 0)
