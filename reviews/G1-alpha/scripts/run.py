"""Run only on an isolated git archive under test-results/run. No live API."""
from pathlib import Path
import os, sys, socket, subprocess as sp, time, shutil, urllib.request, json, psutil
R=Path(__file__).resolve().parents[1]
ROOT=R.parents[1]
D=R/'test-results/run'
E=R/'evidence'
def env():
    v={k:x for k,x in os.environ.items() if not k.upper().startswith(('ZENO_','ARK_','OPENAI_'))}
    v.update(PYTHONUTF8='1',PYTHONPATH=str(R/'test-results/python'),CHROMIUM_PATH=os.getenv('CHROMIUM_PATH',r'C:\Program Files\Google\Chrome\Application\chrome.exe'),ZENO_MAX_PAID_CALLS='0',ZENO_SCREENSHOTS=str(E/'screens'),ZENO_PERFORMANCE_OUTPUT=str(E/'performance'))
    return v
from contextlib import contextmanager
@contextmanager
def server(fixture=False):
    with socket.socket() as s:
        s.bind(('127.0.0.1',0))
        port=s.getsockname()[1]
    url=f'http://127.0.0.1:{port}/'
    v=dict(env(),PORT=str(port),CANVAS_URL=url)
    proc=sp.Popen(['node','tests/fixture-server.mjs'] if fixture else [shutil.which('npm.cmd'),'start'],cwd=D,env=v)
    try:
        for _ in range(100):
            if proc.poll()!=None:raise Exception('server exit')
            try:
                with urllib.request.build_opener(urllib.request.ProxyHandler({})).open(url+'api/models',timeout=1) as response:
                    assert (response.headers.get('x-zeno-fixture')=='1')==fixture
                    if not fixture:assert not any(x['ready'] and x['id']!='mock' for x in json.load(response))
                break
            except OSError:time.sleep(.1)
        else:raise Exception('server timeout')
        yield v
    finally:
        if proc.poll()==None:
            for child in reversed(psutil.Process(proc.pid).children(recursive=True)):
                try:child.terminate()
                except psutil.NoSuchProcess:pass
            proc.terminate()
if __name__=='__main__':
    for name in sys.argv[1:] or ['smoke','alpha','performance','release','gateway','evolution','archived']:
        fixture=name in ['release','gateway','evolution']
        if name=='archived':
            shutil.copytree(ROOT/'local-data/live-alpha-release',D/'local-data/live-alpha-release',dirs_exist_ok=True)
        with server(fixture) as v:
            v.update(ZENO_RELEASE_ACCEPTANCE='fixture' if fixture else 'verify-archived',ZENO_EVOLUTION_ACCEPTANCE='fixture')
            with open(E/(name+'.txt'),'w',encoding='utf8') as f:
                result=sp.run([sys.executable,'tests/browser_'+('release' if name=='archived' else name)+'.py'],cwd=D,env=v,stdout=f,stderr=sp.STDOUT,timeout=240)
                print('exit',result.returncode,file=f)
                print(name,result.returncode,flush=True)
