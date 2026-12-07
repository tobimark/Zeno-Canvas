"""Use G1 tools as read-only libraries. All generated files live inside this review."""
import sys,os,runpy,shutil,subprocess,json,hashlib,traceback
from pathlib import Path
sys.dont_write_bytecode=True
R=Path(__file__).resolve().parents[1];ROOT=R.parents[1]
D=R/'test-results/run';E=R/'evidence';G=ROOT/'reviews/G1-alpha/scripts'
sys.path[:0]=[str(R/'test-results/python'),str(G)]
import run
run.R=R;run.ROOT=ROOT;run.D=D;run.E=E
from run import env,server
from stress import boot,click,shot,saved,export,settle,t,sample
from playwright.sync_api import sync_playwright,expect
def setup():
    assert json.loads((D/'package.json').read_bytes())['version']=='0.2.0-alpha.3'
    for name in ['live-alpha-release','live-acceptance']:
        shutil.copytree(ROOT/'local-data'/name,D/'local-data'/name,dirs_exist_ok=True)
    (E/'screens').mkdir(parents=True,exist_ok=True)
def unpack(buf):
    magic=b'ZENO-PROJECT/1\n'
    if not buf.startswith(magic):return json.loads(buf)
    i=len(magic)+4;j=i+int.from_bytes(buf[i-4:i],'big')
    m=json.loads(buf[i:j]);seen=set()
    for a in m['assets']:
        z=buf[j:j+a['size']];j+=a['size']
        assert a['key'].split(':')[1]==hashlib.sha256(z).hexdigest() and a['key'] not in seen
        seen.add(a['key'])
    assert j==len(buf)
    doc=m['project']
    for o in doc['objects']+list(doc['versions'].values()):
        if o.get('assetKey'):assert o['assetKey'] in seen
    return doc
def original(name):
    import types
    import stress
    # Only adapt the bytes-to-document reader for the new package. Do not change assertions.
    normal=json.loads
    def read(x,*a,**kw):
        if isinstance(x,bytes) and x.startswith(b'ZENO-PROJECT/1\n'):return unpack(x)
        return normal(x,*a,**kw)
    proxy=types.SimpleNamespace(**{**vars(json),'loads':read})
    if name in ('stress','restore'):stress.json=run.json=proxy
    try:runpy.run_path(str(G/(name+'.py')),run_name='__main__')
    finally:stress.json=run.json=json
def case(name):
    if name in ['stress','precision_chain','archive','restore']:return original(name)
    assert name in ['smoke','alpha','performance','release','evolution','gateway','archived','local','fixture']
    fixture=name in ['fixture','release','evolution','gateway']
    with server(fixture) as v:
        v.update(ZENO_R1_MODE=name,ZENO_RELEASE_ACCEPTANCE='fixture' if fixture else 'verify-archived',ZENO_EVOLUTION_ACCEPTANCE='fixture',ZENO_R1_OUTPUT=str(D/'r1'))
        script='reliability' if name in ['local','fixture'] else 'release' if name=='archived' else name
        with open(E/(name+'.txt'),'w',encoding='utf8') as f:
            c=subprocess.run([sys.executable,'tests/browser_'+script+'.py'],cwd=D,env=v,stdout=f,stderr=subprocess.STDOUT,timeout=260)
            print('exit',c.returncode,file=f)
        if script=='reliability':
            for f in (D/'r1').glob('*'):
                if f.suffix=='.png':shutil.copy2(f,E/'screens'/f.name)
                if f.name.startswith('reliability-'):shutil.copy2(f,E/f.name)
        c.check_returncode()
if __name__=='__main__':
    setup()
    for name in sys.argv[1:]:
        try:case(name);print(name,'OK',flush=True)
        except Exception:traceback.print_exc();print(name,'FAIL',flush=True)
