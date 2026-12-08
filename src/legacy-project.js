import {assetByKey,readInlineAsset,projectImages} from './assets.js';
import {safeImage,validateProject} from './model.js';

const referencePrefix='zeno-legacy-asset:';
const maxMetadata=24*1024**2;

// Alpha.2 emitted the same Base64 string in every object and version. Keep one
// JSON string token in memory at a time and replace image tokens before parsing.
export async function readLargeLegacyProject(file) {
  const segments=[];
  const verified=new Set();
  let total=0,token=[],quoted=false,escaped=false,between='',lastKey='',imageValue=false;
  let previousSource,previousAsset;
  const append=text=>{
    total+=text.length;
    if(total>maxMetadata)throw Error('旧项目的文档清单超过可恢复上限');
    segments.push(text);
  };

  for await (const chunk of file.stream().pipeThrough(new TextDecoderStream('utf-8',{fatal:true}))) {
    let index=0;
    while(index<chunk.length){
      if(!quoted){
        const end=chunk.indexOf('"',index);
        const prefix=end<0?chunk.slice(index):chunk.slice(index,end);
        between=(between+prefix.replace(/\s+/g,'')).slice(-64);
        append(prefix);
        if(end<0)break;
        imageValue=lastKey==='src'&&between.trim()===':';
        between='';
        quoted=true;
        token=[];
        index=end+1;
        continue;
      }

      const start=index;
      if(escaped){index++;escaped=false;}
      const special=/["\\]/g;
      special.lastIndex=index;
      let match;
      while((match=special.exec(chunk))){
        if(match[0]==='"')break;
        if(special.lastIndex===chunk.length){escaped=true;break;}
        special.lastIndex++;
      }
      token.push(chunk.slice(start,match?.[0]==='"'?match.index:chunk.length));
      if(match?.[0]!=='"'){index=chunk.length;continue;}
      index=match.index+1;
      const raw=token.join('');
      token=[];
      quoted=false;
      lastKey=raw==='src'?'src':'';
      if(imageValue && raw.startsWith('data:image')){
        const src=JSON.parse('"'+raw+'"');
        if(!safeImage(src,false))throw Error('旧项目包含无效图片');
        if(src!==previousSource){
          previousAsset=await readInlineAsset(src);
          previousSource=src;
        }
        verified.add(previousAsset.key);
        append(JSON.stringify(referencePrefix+previousAsset.key));
      }else append('"'+raw+'"');
    }
  }
  if(quoted)throw Error('旧项目 JSON 不完整');
  const project=JSON.parse(segments.join(''));
  if(!Array.isArray(project.objects))throw Error('缺少画布文档');
  for(const image of projectImages(project)){
    if(image.src?.startsWith(referencePrefix)){
      const key=image.src.slice(referencePrefix.length);
      if(!verified.has(key))throw Error('旧项目素材引用无法验证');
      image.src=assetByKey(key).src;
    }else if(!safeImage(image.src,false))throw Error('旧项目包含无效图片来源');
  }
  return validateProject(project,{runtime:true,recovery:true});
}
