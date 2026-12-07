"""Run after the suites, before disposing of the test-results directory."""
from lab import *
import platform, re, importlib.metadata as md
from collections import Counter
def git(*args):return subprocess.check_output(['git',*args],cwd=ROOT)
def read(p):return json.loads(p.read_bytes())
def digest(p):return hashlib.sha256(p.read_bytes()).hexdigest()
def lines(*args):return git(*args).decode('utf8').splitlines()
paths=lines('ls-files','--','src','backend','scripts','assets','tests','index.html','package.json','server.mjs','docs')
diffs=[p for p in paths if (ROOT/p).read_bytes().replace(b'\r\n',b'\n')!=(D/p).read_bytes().replace(b'\r\n',b'\n')]
old=read(ROOT/'docs/evidence/g1-r1/g1-original-sha256.json')
a=read(E/'archive.json')['gateway']['rows'];s=read(E/'stress.json')
assert all(r['replayPNG'] and r.get('signature',True) and r.get('links',True) and r.get('fit',True) and not r.get('violation') for r in a)
assert len(a)==12 and len(s['edits'])==10 and s['chain'] and all(s['roundtrip'].values())
reports=['smoke','alpha','performance','local','fixture','gateway','release','evolution','archived']
assert all((E/(x+'.txt')).read_text('utf8').strip().endswith('exit 0') for x in reports)
assert not any(k.startswith('error-') for name in ('workflow','probes') for k in read(E/(name+'.json')))
metas=[unpack((D/(name+'.json')).read_bytes()) for name in ('final','recovered')]
files=[p for p in lines('ls-files','--','src','backend','index.html','server.mjs','package.json')]
text=[(ROOT/p).read_bytes() for p in files]
result=dict(head=lines('rev-parse','HEAD')[0],branch=lines('branch','--show-current')[0],app=read(D/'package.json')['version'],platform=platform.platform(),cpu=subprocess.check_output(['node','-p','require("os").cpus()[0].model']).decode().strip(),node=subprocess.check_output(['node','-v']).decode().strip(),python=platform.python_version(),chrome=s['chrome'],libraries={pkg:md.version(pkg) for pkg in ('playwright','numpy','Pillow','psutil')},physicalMiB=s['physicalMiB'],archiveFiles=len(paths),archiveDiffs=diffs,priorReviewHashes=len(old),priorReviewMismatch=[p for p,h in old.items() if digest(ROOT/p)!=h],trackedChanges=lines('diff','HEAD','--name-only'),runtimeFiles=len(files),secretPatternHits=sum(bool(re.search(rb'sk-[A-Za-z0-9_-]{24,}|-----BEGIN (?:RSA |OPENSSH )?PRIVATE KEY-----|Bearer [A-Za-z0-9._-]{24,}',v)) for v in text),design={p.name:digest(p) for p in (ROOT/'docs/design').glob('*.png')},browserSuites=reports,archiveOps=dict(Counter(r['op'] for r in a)),protected=sum(r.get('locked',0) for r in a),violations=sum(r.get('violation',0) for r in a),pngMatches=sum(r['replayPNG'] for r in a),signatureMatches=sum(r.get('signature',False) for r in a),backupChangedKeys=[k for k in set(metas[0])|set(metas[1]) if metas[0].get(k)!=metas[1].get(k)],stressLocked=sum(r['protectedPixels'] for r in s['lock']),stressViolations=sum(r['protectedChanges'] for r in s['lock']))
print(result);(E/'audit.json').write_text(json.dumps(result,ensure_ascii=False,indent=2),encoding='utf8')
