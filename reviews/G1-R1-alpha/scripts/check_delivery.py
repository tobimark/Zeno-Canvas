"""Offline consistency and link check. Does not need Chrome or the disposable lab."""
from pathlib import Path
import json,hashlib,re,subprocess,ast
from PIL import Image
r=Path(__file__).resolve().parents[1];root=r.parents[1];e=r/'evidence'
read=lambda f:json.loads(f.read_bytes())
docs=list(r.glob('*.md'));assert len(docs)==7
links=[p for f in docs for p in re.findall(r'\]\(([^)#]+)',f.read_text('utf8'))]
assert all((r/p).exists() for p in links),[p for p in links if not (r/p).exists()]
for f in e.rglob('*.png'):
    with Image.open(f) as im:im.verify()
for f in e.rglob('*.json'):read(f)
for f in (r/'scripts').glob('*.py'):ast.parse(f.read_text('utf8'))
a=read(e/'audit.json')
assert a['head']=='5e9a9ba3250f915541fe29459e0ac17da0561fb8' and not a['archiveDiffs']
assert a['protected']==14716068 and a['violations']==0 and a['signatureMatches']==11 and a['pngMatches']==12
assert a['backupChangedKeys']==['id']
assert len(set(re.findall(r'^\| (G1-\d\d) ',(r/'ISSUE_REGISTER.md').read_text('utf8'),re.M)))==14
assert len(re.findall(r'^### R1-\d\d ',(r/'ISSUE_REGISTER.md').read_text('utf8'),re.M))==5
scores=re.findall(r'^\| [^|]+ \| (\d+)% \| (\d+) \| (\d+) \| [^|]+ \| ([0-9.]+) \|',(r/'EXECUTIVE_REVIEW.md').read_text('utf8'),re.M)
assert len(scores)==7
assert all(int(w)*int(new)==round(float(s)*100) for w,old,new,s in scores)
assert [sum(int(row[0])*int(row[i]) for row in scores)/100 for i in (1,2)]==[67.9,76.7]
old=read(root/'docs/evidence/g1-r1/g1-original-sha256.json')
assert all(hashlib.sha256((root/p).read_bytes()).hexdigest()==h for p,h in old.items())
z=read(e/'revise-protect.json')
assert z['savedReopened']['protectCount']==1 and z['reloaded']['protectCount']==0 and not z['reloaded']['newContextAnywhere']
d=read(e/'probes.json')
assert d['capacity']['received']==[200,200] and d['capacity']['ui']==['进行中'] and d['parallel']['bothBeforeFirstResult']
assert d['unknown']['posts']==1 and d['corruptExistingBlob']['after']['state']=='只读恢复'
assert read(e/'workflow.json')['inspect_backup']['realAlpha2Export']['sameObjectsAndImageHash']
files=sorted(p for f in [e,r/'scripts'] for p in f.rglob('*') if p.is_file() and '__pycache__' not in p.parts)+sorted(docs)
assert not any(re.search(rb'(?:sk-[A-Za-z0-9_-]{24,}|-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----|Bearer [A-Za-z0-9._-]{24,})',p.read_bytes()) for p in files if p.suffix!='.png')
print('OK',len(docs),'documents,',len(links),'links,',len(list(e.rglob('*.png'))),'screenshots,',len(old),'previous G1 digests, score 67.9 -> 76.7')
(r/'SHA256SUMS.txt').write_text(''.join(hashlib.sha256(p.read_bytes()).hexdigest()+'  '+p.relative_to(r).as_posix()+'\n' for p in files),encoding='utf8')
