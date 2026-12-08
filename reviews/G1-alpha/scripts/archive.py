"""Offline only. Rebuild canonical transport signatures, replay stored candidates, and compare independent RGBA arrays. No ledger fields are exported."""
from stress import *
import numpy as np, io, cv2
from collections import Counter
L=ROOT/'local-data'
def decode(s):return base64.b64decode(s.split(',')[1])
def pix(data):return np.asarray(Image.open(io.BytesIO(data)).convert('RGBA'))
def load(f):return json.loads(f.read_bytes())
def release():
    results={}
    for f in sorted((L/'live-alpha-release').iterdir()):
        src=load(f/'input.canvas.json')['objects'][0]
        a=pix(decode(src['src']));b=pix((f/'result.png').read_bytes())
        m=pix((f/'mask.png').read_bytes())[:,:,3]
        diff=(a!=b).any(axis=2);lock=m==0
        e=load(f/'evidence.json')
        vals=dict(changed=int(diff.sum()),protectedPixels=int(lock.sum()),protectedChanges=int((diff&lock).sum()),editablePixels=int((~lock).sum()))
        r=dict(**vals,partial=int(((m>0)&(m<255)).sum()),matches=vals==e['job']['precision'],trackedMatches=e==load(ROOT/'docs/evidence/alpha-release'/(f.name+'.json')),regeneratedMaskEqual=bool(np.array_equal(m,pix((D/'local-data/live-alpha-release'/f.name/'mask.png').read_bytes())[:,:,3])))
        if f.name.startswith('ui'):
            green=(b[:,:,:3]==[183,250,82]).all(axis=2)
            for z in src['annotations']:
                x,y,w,h=[round(z[k]*s) for k,s in zip('xywh',[1280,720,1280,720])]
                r[z['role']]=[x,y,w,h];r[z['role']+'Green']=int(green[y:y+h,x:x+w].sum())
        if f.name.startswith('person'):
            for z in src['annotations']:
                polygon=np.rint(np.array(z['points'])*[2048,1152]).astype('int32')
                zone=cv2.fillPoly(np.zeros_like(m),[polygon],1).astype(bool)&~lock
                color=np.array([170,104,72] if z['id']=='shoulder' else [32,107,130])
                r[z['id']]={k:[round(c,1) for c in x[zone,:3].mean(0).tolist()] for k,x in [('src',a),('out',b)]}
                r[z['id']]['meanDistance']=[round(float(np.linalg.norm(x[zone,:3]-color,axis=1).mean()),2) for x in (a,b)]
        results[f.name]=r
    return results
def movie():
    v=cv2.VideoCapture(str(L/'live-game-prop/zeno-game-prop.webm'));frames=0;fps=v.get(cv2.CAP_PROP_FPS)
    samples=[]
    while True:
        ok,frame=v.read()
        if not ok:break
        if frames in [round(n*fps) for n in [2,12,22,35,48,60,70,79]]:
            samples.append(cv2.resize(frame,(480,300),interpolation=cv2.INTER_AREA))
        frames+=1
    v.release()
    if len(samples)==8:cv2.imwrite(str(R/'test-results/video-review.jpg'),np.vstack([np.hstack(samples[i:i+2]) for i in range(0,8,2)]))
    return dict(fps=fps,frames=frames,seconds=frames/fps,dimensions=[int(cv2.VideoCapture(str(L/'live-game-prop/zeno-game-prop.webm')).get(i)) for i in (3,4)])
JS="""async ({req,objects,fit,raw,expected,donor})=>{
const {executeRemote}=await import('/src/remote.js'),{composeSelection,selectionMask}=await import('/src/precision.js');
const hash=async b=>[...new Uint8Array(await crypto.subtle.digest('SHA-256',b))].map(x=>x.toString(16).padStart(2,'0')).join('');
const original=window.fetch;let digest,bind,actualFit,rawURL=raw;
const src=objects.find(o=>o.id===req.sourceId);
try{
if(raw){
 window.fetch=async(url,opts)=>{
 if(url==='/api/assets')return Response.json({id:await hash(await opts.body.arrayBuffer())});
 if(url==='/api/jobs'){digest=await hash(new TextEncoder().encode(opts.body));bind=JSON.parse(opts.body).bindings;throw Error('G1-stop')}
 throw Error('unexpected path')};
 try{await executeRemote(req,{objects,signal:new AbortController().signal,onSubmitted:({fit})=>actualFit=fit},{id:req.model,mask:'system'})}catch(e){if(e.message!=='G1-stop')throw e}
}
}finally{window.fetch=original}
let out;
if(src){
 out=await composeSelection(src,donor||rawURL,req.annotations,fit);
}else{
 let im=new Image();im.src=rawURL;await im.decode();let c=document.createElement('canvas');c.width=im.width;c.height=im.height;c.getContext('2d').drawImage(im,0,0);out={src:c.toDataURL()};
}
let extra={};
if(src){
 let im=new Image();im.src=src.src;await im.decode();let w=im.width,h=im.height;
 let c=document.createElement('canvas');c.width=w;c.height=h;c.getContext('2d').drawImage(im,0,0);
 let cpu=document.createElement('canvas');cpu.width=w;cpu.height=h;cpu.getContext('2d',{willReadFrequently:true}).drawImage(im,0,0);
 extra={mask:selectionMask(req.annotations,w,h).toDataURL(),before:cpu.toDataURL(),defaultCanvas:c.toDataURL()};
}
return {digest,bind,sameFit:JSON.stringify(fit)===JSON.stringify(actualFit),replay:out.src===expected,...extra}
}"""
def replay(b,v):
    files=[*L.glob('live-acceptance/*.canvas.json'),*L.glob('live-evolution/seedream-evolution.canvas.json'),*L.glob('live-game-prop/*acceptance.canvas.json'),*sorted(L.glob('live-alpha-release/*/result.canvas.json'))]
    led={j['id']:j for j in map(load,(L/'gateway').glob('*.json'))}
    summary=dict(count=len(led),models=dict(Counter(j['model'] for j in led.values())),unknown=sum(j['billing']['actual'] is None for j in led.values()),uniqueProviderIDs=len(set(j.get('providerRequestId') for j in led.values())),statuses=dict(Counter(j['status'] for j in led.values())),rows=[])
    p=boot(b,v);p.route('**/api/jobs**',lambda r:r.abort())
    for path in files:
        doc=load(path);imgs={o['id']:o for o in doc['objects'] if o['kind']=='image'}
        for j in doc['jobs']:
            req=j['request'];local=req['operation']=='image.merge'
            o=imgs[j['resultId']];refs=[imgs[id] for id in [req.get('sourceId'),*req['referenceIds']] if id];raw=None
            row=dict(case=path.parent.name,op=req['operation'],model=req['model'],context=bool(req.get('creativeContext')),regions=len(req['annotations']),references=len(req['referenceIds']))
            if not local:
                g=led[req['id']];raw='data:'+g['result']['contentType']+';base64,'+base64.b64encode((L/'gateway'/(req['id']+'.image')).read_bytes()).decode()
                row['links']=bool(g['providerRequestId'] and g['providerRequestId']==j['providerRequestId'] and g['model']==req['model'] and j['billing']==g['billing'])
            res=p.evaluate(JS,dict(req=req,objects=refs,raw=raw,expected=o['src'],donor=refs[-1]['src'] if local else None,**({'fit':j['fit']} if j.get('fit') else {})))
            if not local:row.update(signature=res['digest']==g['signature'],fit=res['sameFit'])
            if path.name=='result.canvas.json':
                row.update(bindingsEqual=res['bind']==load(path.parent/'evidence.json')['bindings'],pngEqual=decode(o['src'])==(path.parent/'result.png').read_bytes(),sourceEqual=refs[0]['src']==load(path.parent/'input.canvas.json')['objects'][0]['src'])
            row['replayPNG']=res['replay']
            if 'mask' in res:
                m=pix(decode(res['mask']))[:,:,3];a=pix(decode(res['before']));z=pix(decode(o['src']));diff=(a!=z).any(2)
                row.update(locked=int((m==0).sum()),violation=int(((m==0)&diff).sum()),changed=int(diff.sum()))
                if refs[0]['src'].endswith('.svg'):
                    default=pix(decode(res['defaultCanvas']))
                    row.update(defaultVsReadback=int(((default!=a).any(2)&(m==0)).sum()),maxChannelDelta=int(np.abs(default.astype(int)-a)[m==0].max()))
                if local:
                    donor=pix(decode(refs[-1]['src']));row.update(fullDonor=int((m==255).sum()),donorError=int(((m==255)&(donor!=z).any(2)).sum()))
            summary['rows'].append(row);print(row,flush=True)
        if path.parent.name in ['ui-seedream4','live-evolution','product-seedream4']:
            q=boot(b,v);q.route('**/api/jobs**',lambda r:r.abort());q.locator('#project-input').set_input_files(path);q.locator('[data-obj="'+j['resultId']+'"]').wait_for(state='attached');saved(q)
            q.reload();expect(q.locator('#project-name')).to_have_text(doc['name'],timeout=30000);saved(q);click(q,'panel');q.locator('[data-tab=versions]').click()
            shot(q,path.parent.name+'-history');q.locator('[data-compare="'+j['resultId']+'"]').click();q.wait_for_selector('#compare-stats:not(:empty)');shot(q,path.parent.name+'-inspect');q.close()
    return summary
if __name__=='__main__':
    data={'release':release(),'video':movie()}
    with server() as v,sync_playwright() as pw:
        b=pw.chromium.launch(executable_path=v['CHROMIUM_PATH']);data['gateway']=replay(b,v);b.close()
    (E/'archive.json').write_text(json.dumps(data,indent=2),encoding='utf8')
