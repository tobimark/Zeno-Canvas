import {mkdir,mkdtemp} from 'node:fs/promises';
import {fileURLToPath} from 'node:url';
import {join} from 'node:path';
import {createZenoServer} from '../server.mjs';
import {validateNodes} from '../backend/adapters.mjs';

const root=fileURLToPath(new URL('../test-results/',import.meta.url));
await mkdir(root,{recursive:true});
const directory=process.env.ZENO_FIXTURE_DIRECTORY || await mkdtemp(join(root,'fixture-extension-'));
const adapter={
  descriptor:{id:'fixture-blueprint',name:'Blueprint Fixture',provider:'测试扩展',ready:false,
    verification:'fixture',operations:['diagram'],references:0,detail:'测试扩展适配器'},
  service:{key:'fixture-placeholder',reserve:.01,currency:'USD'},
  encode(request){
    return {url:'https://fixture-adapter.invalid/blueprint',body:{diagramInstruction:request.prompt}};
  },
  decode(data){
    return validateNodes({title:'测试扩展 · 已回写',nodes:data.blueprint.map(item=>({kind:item.type,text:item.label}))});
  }
};
const server=createZenoServer({directory,env:{ZENO_MAX_PAID_CALLS:'1'},adapters:[adapter],
  upstream:async(url,{body})=>{
    if(url!=='https://fixture-adapter.invalid/blueprint'||JSON.parse(body).diagramInstruction!=='通过扩展适配器生成节点'){
      return new Response(null,{status:400});
    }
    return Response.json({blueprint:[{type:'rect',label:'入口'},{type:'ellipse',label:'检查'}]},
      {headers:{'x-request-id':'fixture-blueprint-wire'}});
  }});
const port=Number(process.env.PORT||4197);
server.prependListener('request',(_request,response)=>response.setHeader('x-zeno-fixture','extension'));
server.listen(port,'127.0.0.1',()=>console.log('Extension fixture only: http://127.0.0.1:'+port));
