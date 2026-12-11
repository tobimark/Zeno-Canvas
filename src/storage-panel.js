import {workspaceRequest} from './workspace-client.js';

export async function storagePanel({openModal,esc}){
 const stats=await workspaceRequest('stats');
 const folder=stats.directory;
 const path=stats.backups[0]?folder+'/backups/'+stats.backups[0]:'';
 if(!openModal('数据与存储',`<p>当前数据目录</p><pre class="json-view">${esc(folder)}</pre>
 <p>${stats.projects} 个项目 · ${stats.revisions} 份修订 · ${stats.assets} 个素材（${(stats.bytes/1048576).toFixed(2)} MiB） · ${stats.jobs} 个生成任务</p>
 <div class="modal-actions"><button class="secondary-btn" data-storage="check">完整性检查</button>
 <button class="secondary-btn" data-storage="collect">清理未引用素材</button>
 <button class="primary-btn" data-storage="backup">立即备份</button></div>
 <details><summary>网关生成的原件</summary><div id="storage-outputs"></div></details>
 <label for="storage-destination">新数据目录（迁移到空目录）</label><input id="storage-destination" placeholder="绝对路径">
 <button class="secondary-btn" data-storage="move">下次启动时迁移</button>
 <label for="storage-backup">恢复工作空间（备份文件绝对路径）</label>
 <input id="storage-backup" value="${esc(path)}">
 <button class="secondary-btn" data-storage="restore">下次启动时从备份恢复</button>
 <p role="status" id="storage-message"></p>`,true))return;
 const status=document.getElementById('storage-message');
 status.textContent=stats.backupError|| (stats.pending?'已安排在下次启动时切换到 '+stats.pending.directory:'每小时检查变更并自动备份。恢复时保留原工作空间。');
 const outputs=document.getElementById('storage-outputs');
 outputs.parentElement.addEventListener('toggle',async()=>{
  if(!outputs.parentElement.open)return;
  try{
   const rows=await workspaceRequest('outputs');
   outputs.replaceChildren();
   if(!rows.length)outputs.textContent='暂无网关原件';
   for(const {name,hash} of rows){
    const link=document.createElement('a');
    link.className='menu-row';link.textContent=name;link.download=name;
    link.href='/api/workspace/asset/'+hash;outputs.append(link);
   }
  }catch(e){outputs.textContent=e.message;}
 });
 const buttons=[...document.querySelectorAll('[data-storage]')];
 for(const button of buttons)button.onclick=async()=>{
  for(const item of buttons)item.disabled=true;
  try{
   const action=button.dataset.storage;
   if(action==='backup'){
    const {file}=await workspaceRequest(action,{});
    document.getElementById('storage-backup').value=file;
    status.textContent='备份已校验并保存到 '+file;
   }else if(action==='check'){await workspaceRequest(action,{});status.textContent='数据库、素材和引用校验通过';}
   else if(action==='collect'){const {removed}=await workspaceRequest(action,{});status.textContent='已清理 '+removed+' 个未引用素材';}
   else{
    const directory=document.getElementById('storage-destination').value.trim();
    const source=document.getElementById('storage-backup').value.trim();
    if(action==='restore'&&!source)throw Error('请填写备份文件路径');
    const result=await workspaceRequest('configure',{directory,...(action==='restore'&&{source})});
    status.textContent='请重启本机服务。下次启动将打开 '+result.pending.directory;
   }
  }catch(e){status.textContent=e.message;}finally{for(const item of buttons)item.disabled=false;}
 };
}
