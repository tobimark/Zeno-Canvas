"""No upstream calls. Check whether entering 'revise' alone changes a newer saved draft."""
from workflow import *
protected='--protect' in sys.argv
def inventory(p,name):
    dest=D/('draft-'+name+'.json');export(p,dest)
    d=unpack(dest.read_bytes());a=next(o for o in d['objects'] if o['id']=='source')['annotations'][0]
    raw=json.dumps(d,ensure_ascii=False)
    return dict(project=d['id'],context=d['settings']['creativeContext'],draft=a.get('intent'),refs=a.get('referenceIds'),jobs=len(d['jobs']),objects=len(d['objects']),newContextAnywhere='新稿-只保留原木' in raw,newIntentAnywhere='新稿-深蓝' in raw,undo=p.locator('button[data-act=undo]').is_enabled(),protectCount=sum(z.get('role')=='protect' for z in next(o for o in d['objects'] if o['id']=='source')['annotations']))
def check(b,v):
    p=boot(b,v);report={};confirms=[]
    p.on('dialog',lambda d:(confirms.append(d.type),d.dismiss()))
    context(p,'旧稿-浅色布艺');click(p,'run');settle(p,4)
    res=p.locator('.kind-image.selected').get_attribute('data-obj')
    click(p,'image-inspector');p.locator('[data-tab=versions]').click();p.locator('[data-version=source]').click()
    p.locator('[data-tab=image]').click();edit_area(p,'新稿-深蓝');context(p,'新稿-只保留原木')
    prefix='protected-' if protected else ''
    if protected:
        click(p,'protect-region');p.locator('[data-anno=rect]').click();box=p.locator('[data-obj=source]').bounding_box()
        p.mouse.move(box['x']+box['width']*.4,box['y']+box['height']*.52);p.mouse.down()
        p.mouse.move(box['x']+box['width']*.64,box['y']+box['height']*.7,steps=7);p.mouse.up();p.keyboard.press('Escape');saved(p)
    p.reload();settle(p,4)
    report['savedReopened']=inventory(p,'before');click(p,'image-inspector');shot(p,prefix+'draft-before')
    if protected:assert report['savedReopened']['protectCount']==1
    p.locator('[data-tab=versions]').click();p.locator(f'[data-compare="{res}"]').click()
    expect(p.locator('#compare-stats')).to_contain_text('0 个保护像素变化')
    p.locator('[data-compare-view=revise]').click();p.keyboard.press('Escape');saved(p)
    report['reviseEscape']=inventory(p,'escape');report['dialogs']=confirms
    p.reload();settle(p,4);report['reloaded']=inventory(p,'after')
    click(p,'image-inspector');shot(p,prefix+'draft-after')
    assert report['savedReopened']['newIntentAnywhere'] and report['savedReopened']['newContextAnywhere']
    p.close()
    return report
with server() as v,sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=v['CHROMIUM_PATH']);r=check(b,v)
    print(r);(E/('revise-protect.json' if protected else 'revise.json')).write_text(json.dumps(r,ensure_ascii=False,indent=2),encoding='utf8');b.close()
