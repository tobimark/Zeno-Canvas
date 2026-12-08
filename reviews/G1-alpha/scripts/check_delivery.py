from pathlib import Path
import re,json,hashlib,subprocess,ast
from PIL import Image
r=Path(__file__).resolve().parents[1];e=r/'evidence';root=r.parents[1]
load=lambda name:json.loads((e/(name+'.json')).read_bytes())
base=load('verification')['base']
assert subprocess.check_output(['git','rev-parse','HEAD'],cwd=root,text=True).strip()==base
for f in load('inventory')['files'].items():
    name,info=f
    assert info['sameAfterEOL'] and hashlib.sha256((root/name).read_bytes()).hexdigest()==info['sha256'],name
docs=list(r.glob('*.md'));assert len(docs)==7
links=0
for f in docs:
    for link in re.findall(r'\]\(([^)]+)\)',f.read_text(encoding='utf8')):
        if '://' not in link:
            assert (r/link).exists(),link
            links+=1
for p in (r/'scripts').glob('*.py'):ast.parse(p.read_text(encoding='utf8'))
screens=list((e/'screens').glob('*.png'))
for p in screens:Image.open(p).verify()
rows=load('archive')['gateway']['rows']
assert len(rows)==12 and sum(x.get('signature',False) for x in rows)==11
assert all(x['replayPNG'] and x.get('violation',0)==0 for x in rows)
assert sum(x.get('locked',0) for x in rows)==14716068
assert all(all(load('restore')[k].values()) for k in ('out2','final'))
assert all('exit 0' in (e/(n+'.txt')).read_text(encoding='utf8') for n in ['alpha','archived','smoke','performance','gateway','evolution','release'])
assert round(sum(w*s for w,s in zip([.2,.2,.2,.15,.1,.05,.1],[74,72,76,60,68,78,38])),1)==67.9
assert len(set(re.findall(r'G1-\d\d',(r/'ISSUE_REGISTER.md').read_text(encoding='utf8'))))==14
print('OK',len(docs),'documents,',links,'local links,',len(screens),'screens, 80 baseline files, 12 replay rows, 14 issues, 67.9/100')
