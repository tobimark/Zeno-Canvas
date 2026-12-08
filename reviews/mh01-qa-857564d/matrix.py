"""Run from an isolated checkout with Playwright, Chrome and Node on PATH."""
import os, sys, json, socket, time, subprocess as sp
from pathlib import Path
from urllib.request import build_opener, ProxyHandler
from tempfile import TemporaryDirectory
OUT=Path(__file__).resolve().parent/'evidence'
OUT.mkdir(exist_ok=True)
fetch=build_opener(ProxyHandler({})).open
groups={'local':['smoke','alpha','reliability','integrity','performance'],
        'fixture':['gateway','reliability','integrity','release','evolution'],'extension':['integrity']}
def run(name,mode):
    env={k:v for k,v in os.environ.items() if not k.startswith(('ZENO_','ARK_','OPENAI_'))}
    with socket.socket() as sock:
        sock.bind(('127.0.0.1',0))
        port=sock.getsockname()[1]
    url=f'http://127.0.0.1:{port}'
    env.update(PORT=str(port),CANVAS_URL=url,ZENO_R1_MODE=mode,ZENO_R2_MODE=mode,
               ZENO_EVOLUTION_ACCEPTANCE='fixture',ZENO_RELEASE_ACCEPTANCE='fixture')
    script={'local':'server.mjs','fixture':'tests/fixture-server.mjs','extension':'tests/fixture-extension.mjs'}[mode]
    key=name+'-'+mode
    with TemporaryDirectory(dir='test-results') as tmp:
        for var in ['ZENO_R1_OUTPUT','ZENO_R2_OUTPUT','ZENO_PERFORMANCE_OUTPUT','ZENO_SCREENSHOTS','ZENO_FIXTURE_DIRECTORY']:
            env[var]=str(Path(tmp).resolve()/('data' if var.endswith('DIRECTORY') else 'results'))
        server=sp.Popen(['node',script],env=env,stdout=sp.DEVNULL)
        try:
            for i in range(60):
                if server.poll() is not None: raise RuntimeError('own server unavailable')
                try:
                    with fetch(url+'/api/models',timeout=1) as r:
                        assert r.headers.get('x-zeno-fixture')=={'local':None,'fixture':'1','extension':'extension'}[mode]
                        if mode=='local': assert [m['id'] for m in json.load(r) if m['ready']]==['mock']
                    break
                except OSError: time.sleep(.15)
            else: raise TimeoutError(key)
            started=time.monotonic()
            result=sp.run([sys.executable,'tests/browser_'+name+'.py'],env=env,capture_output=True,timeout=240)
            if result.returncode:
                print(result.stderr.decode('utf-8','replace')[-1600:],flush=True)
            else:
                (OUT/(key+'.txt')).write_bytes(result.stdout)
                for f in (Path(tmp)/'results').glob('*.png'):
                    if name=='alpha' or f.name in ['capacity-ready-reopened.png','conflict-copy.png','history-draft.png']:
                        (OUT/f.name).write_bytes(f.read_bytes())
            print(key,result.returncode,flush=True)
            return dict(test=key,exit=result.returncode,seconds=round(time.monotonic()-started,2))
        finally:
            server.terminate()
            server.wait(timeout=10)
if __name__=='__main__':
    Path('test-results').mkdir(exist_ok=True)
    for mode in sys.argv[1:] or groups:
        rows=[]
        for name in groups[mode]:
            rows.append(run(name,mode))
            (OUT/('matrix-'+mode+'.json')).write_text(json.dumps(rows,indent=2)+'\n')
        if any(row['exit'] for row in rows): sys.exit(1)
