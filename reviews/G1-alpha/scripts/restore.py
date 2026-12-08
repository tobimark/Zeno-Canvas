from stress import *
def run(b,v):
    p=boot(b,v);click(p,'run');p.wait_for_selector('.result-badge');saved(p)
    image=p.locator('.kind-image.selected').get_attribute('data-obj')
    click(p,'image-inspector');click(p,'rename-image');p.fill('#edit-title','G1-renamed');p.locator('#edit-form button[type=submit]').click()
    click(p,'edit-image');p.locator('[data-anno=rect]').click();box=p.locator('.kind-image.selected').bounding_box()
    p.mouse.move(box['x']+55,box['y']+44);p.mouse.down();p.mouse.move(box['x']+140,box['y']+122,steps=5);p.mouse.up();p.keyboard.press('Escape');saved(p)
    def state():
        return p.evaluate("""async()=>{const {loadProject}=await import('/src/storage.js');const x=await loadProject();const o=x.objects.at(-1);return {title:o.title,regions:o.annotations.length,branch:!!o.restoredFrom}}""")
    initial=state();click(p,'delete');p.locator('[data-tab="versions"]').click();p.locator(f'[data-version="{image}"]').click();saved(p)
    r={'before':initial,'restored':state()};p.close()
    for name in ['out2','final']:
        path=D/(name+'.json')
        if not path.exists():continue
        original=json.loads(path.read_bytes());q=boot(b,v)
        q.locator('#project-input').set_input_files(path);settle(q,len(original['objects']));q.reload();settle(q,len(original['objects']))
        export(q,D/'recovered.json');recovered=json.loads((D/'recovered.json').read_bytes())
        r[name]={k:original[k]==recovered[k] for k in ['objects','versions','jobs','settings']};q.close()
    print(r);(E/'restore.json').write_text(json.dumps(r,indent=2,ensure_ascii=False),encoding='utf8')
with server() as v,sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=v['CHROMIUM_PATH']);run(b,v);b.close()
