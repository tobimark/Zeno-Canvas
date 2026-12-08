from stress import *
import io, numpy as np
from PIL import ImageCms
def encoded(im):
    s=io.BytesIO()
    im.save(s,format='PNG',icc_profile=ImageCms.ImageCmsProfile(ImageCms.createProfile('sRGB')).tobytes())
    return 'data:image/png;base64,'+base64.b64encode(s.getvalue()).decode()
def run(b,v):
    p=boot(b,v)
    a=np.random.default_rng(2026).integers(0,256,(90,320,4),dtype=np.uint8)
    a[:,0,3]=0;a[:,1,3]=255
    before=encoded(Image.fromarray(a));candidate=encoded(Image.new('RGBA',(320,90),(50,200,255,180)))
    x=p.evaluate("""async ([src,donor])=>{
    const {composeSelection,selectionMask,inspectImages}=await import('/src/precision.js');
    const {providerMask,fitTransport}=await import('/src/remote.js');
    const shape=[{type:'brush',width:.045,points:[[.1,.5],[.9,.5]]},{type:'rect',role:'protect',x:.25,y:.45,w:.2,h:.1}];
    let norm=selectionMask(shape,320,90),fit=fitTransport(320,90,1024,1024);
    const alpha=(c,x,y)=>c.getContext('2d').getImageData(x,y,1,1).data[3];
    const col=norm.getContext('2d').getImageData(200,0,1,90).data;
    const transport=providerMask(norm,fit);
    let result=await composeSelection({src},donor,shape),errs=[];
    for(const [s,m] of [[shape,fit],[shape.concat({type:'rect',role:'protect',x:0,y:0,w:1,h:1}),null]]){
    try{await composeSelection({src},donor,s,m)}catch(e){errs.push(e.message)}}
    const metrics=await inspectImages({src},result.src,shape);delete metrics.diffSrc;
    return {metrics,fit,errors:errs,rows:[...col].filter((v,i)=>i%4===3&&v).length,svgNominal:90*.045,rasterNominal:320*.045,mask:norm.toDataURL(),out:result.src,providerAlpha:[alpha(transport,640,512),alpha(transport,336,512),alpha(transport,512,20)]}
    }""",[before,candidate])
    pix=lambda s:np.array(Image.open(io.BytesIO(base64.b64decode(s.split(',')[1]))).convert('RGBA'))
    m=pix(x.pop('mask'));after=pix(x.pop('out'))
    x['fileVsCanvasProtectedDifferences']=int(((m[:,:,3]==0)&(a!=after).any(2)).sum())
    x['alphaDifferencesLocked']=int(((m[:,:,3]==0)&(a[:,:,3]!=after[:,:,3])).sum())
    x['opaqueDifferencesLocked']=int(((m[:,:,3]==0)&(a[:,:,3]==255)&(a!=after).any(2)).sum())
    def obj(id,src,left):
        return dict(id=id,title=id,kind='image',x=left,y=1,w=480,h=135,src=src,pixelWidth=320,pixelHeight=90,annotations=[])
    base=obj('base',before,10);d=obj('donor',candidate,525);d['sourceId']='base'
    base['annotations']=[dict(id='a',type='brush',role='edit',width=.045,points=[[.1,.5],[.9,.5]])]
    doc=dict(name='G1 画笔与历史',version=1,id='chain',objects=[base,d],settings=dict(workspace=dict(activeSource='base',expanded=True,prompt='检查选区')))
    p.locator('#project-input').set_input_files(dict(name='chain.json',mimeType='application/json',buffer=json.dumps(doc).encode()));settle(p,2)
    click(p,'image-inspector');shot(p,'brush');click(p,'selection-coverage');p.wait_for_selector('[data-coverage-editable]');shot(p,'brush-effective')
    st=t()
    for i in range(32):
        if i:
            click(p,'edit-image');p.locator('[data-anno=rect]').click()
            box=p.locator('.kind-image.selected').bounding_box()
            pos=lambda u:(box['x']+box['width']*u,box['y']+box['height']*u)
            p.mouse.move(*pos(.2));p.mouse.down();p.mouse.move(*pos(.7),steps=3);p.mouse.up();p.keyboard.press('Escape')
        click(p,'merge');p.select_option('#merge-donor','donor' if i%2==0 else 'base');p.locator('#merge-form button').click()
        expect(p.locator('.kind-image')).to_have_count(i+3,timeout=5000)
    saved(p);dur=t()-st
    path=D/'long.json';export(p,path);doc=json.loads(path.read_bytes());jobs=doc['jobs']
    st=t();p.reload();settle(p,34);reopen=t()-st
    export(p,D/'long-after.json');y=json.loads((D/'long-after.json').read_bytes())
    click(p,'panel');p.locator('[data-tab=versions]').click();shot(p,'long-history')
    x['history']=dict(ms=dur,jobs=len(jobs),versions=len(doc['versions']),chain=all(j['request']['sourceId']==('base' if i==0 else jobs[i-1]['resultId']) for i,j in enumerate(jobs)),violations=sum(j['precision']['protectedChanges'] for j in jobs),reloadMs=reopen,bytes=path.stat().st_size,unchanged={k:doc[k]==y[k] for k in ['jobs','versions','objects']})
    print(x);(E/'precision.json').write_text(json.dumps(x,ensure_ascii=False,indent=2),encoding='utf8')
with server() as v,sync_playwright() as pw:
    b=pw.chromium.launch(executable_path=v['CHROMIUM_PATH']);run(b,v);b.close()
