from run import *
import hashlib
from PIL import Image
files=sp.check_output(['git','ls-files'],cwd=ROOT,text=True).splitlines()
raw=lambda p:p.read_bytes()
norm=lambda p:raw(p).replace(b'\r\n',b'\n')
inventory={f:{'bytes':(ROOT/f).stat().st_size,'sha256':hashlib.sha256(raw(ROOT/f)).hexdigest(),'sameAfterEOL':norm(ROOT/f)==norm(D/f)} for f in files}
data=dict(files=inventory,commits=sp.check_output(['git','log','--format=%h %s','-8'],cwd=ROOT,text=True).splitlines(),preReview='main, clean (git status --short --branch)',machine='Windows 10.0.26200 / Intel Core Ultra 5 125H / 18 logical processors / 32405 MiB',versions='Node 22.22.2 npm 11.6.2 Python 3.12.1 Playwright 1.65.3 Chrome 158.0.8127.38',originalPerformance=json.loads((ROOT/'test-results/performance/benchmark.json').read_bytes()))
(E/'inventory.json').write_text(json.dumps(data,indent=2,ensure_ascii=False),encoding='utf8')
print(len(files),sum(not x['sameAfterEOL'] for x in inventory.values()))
images=sorted((ROOT/'docs/screenshots').glob('*.png'))
sheet=Image.new('RGB',(4*336,6*210))
for i,path in enumerate(images):
    im=Image.open(path);im.thumbnail((334,208));sheet.paste(im,(336*(i%4),210*(i//4)))
sheet.save(R/'test-results/contact.jpg')
