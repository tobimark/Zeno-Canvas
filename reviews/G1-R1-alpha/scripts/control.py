"""Reproduce original G1 failures on a separate alpha.2 export and keep all output separate."""
from lab import *
import stress
def control():
    old=R/'test-results/control'
    old.mkdir(exist_ok=True)
    rev='bb73c513c5f02c691601aab9a54c4f91e5fccb79'
    subprocess.run(['git','archive','-o',str(old/'base.tar'),rev,'src','backend','scripts','assets','tests','index.html','package.json','server.mjs'],check=True,cwd=ROOT)
    subprocess.run(['tar','-xf','base.tar'],cwd=old,check=True)
    run.D=stress.D=old
    run.E=stress.E=E/'control'
    (stress.E/'screens').mkdir(exist_ok=True,parents=True)
    assert json.loads((old/'package.json').read_bytes())['version']=='0.2.0-alpha.2'
    for test in ['edges','restore','precision_chain']:
        runpy.run_path(str(G/(test+'.py')),run_name='__main__')
if __name__=='__main__':control()
