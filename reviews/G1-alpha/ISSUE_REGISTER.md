# G1 问题台账

0.2.0-alpha.2 · 全部开放。P0 阻止发布，P1 阻止相关核心能力签收。各行给出复现、影响、证据、原因和建议。编号便于后续重测，未修改生产代码。

## P0 · 重大数据风险

### G1-01　旧标签只改变视图就能覆盖已保存的成果

**复现**　在同一 Chrome 上下文打开相同项目的 A、B 页。A 写入项目约束、执行 Mock、等待本地保存并刷新确认。B 保持旧状态，单击放大并等保存。再刷新 A。

**证据和影响**　[覆盖前](evidence/screens/tab-a.png) · [覆盖后](evidence/screens/tab-reopened.png) · [数据库读数](evidence/edges.json)。对象 10→9，任务 1→0，版本档案 2→0，项目约束消失。A 已经验证保存成功。旧页没有创作改动也能破坏新稿，普通单人使用即可发生。尚存的孤立 Blob 无法在产品中重建任务和关联。

**原因与整改**　[app.js](../../src/app.js) 第 50–75、552、583 行把视图变化交给全项目保存。[storage.js](../../src/storage.js) 的 saveProject 直接 put，没有校验读取修订。单页 Promise 链无法串行化跨页写入。将视图与文档分开，在读写事务内校验期望修订。冲突时保留两份、只读或另存分支。至少覆盖旧页缩放、同页重开、双页编辑、后台任务完成四种交错。

## P1 · 核心能力与恢复

| 编号及问题 | 复现、证据和影响 | 原因及建议 |
|---|---|---|
| **G1-02　可保存状态无法重开** | 空白画一个矩形，重复全选和 Ctrl+D 11 次，得到 2,048 个。显示[本地保存](evidence/screens/limit-saved.png)，[刷新回示例](evidence/screens/limit-reload.png)，重新导入 566,819 字节备份报格式不支持。项目在正常 UI 中失去访问路径，未证明存储字节已经删除 | [model.js](../../src/model.js) validateProject 限 2,000，复制和写入不校验。写前与读取共用约束，超限拒绝本次增量并保留上一版本，已有超限项目提供只读救援和拆分 |
| **G1-03　成功导出的备份无法导回** | 上传 2048² 杯图后全选复制五次，得到 32 个实例。2,369 ms 导出 171,090,356 字节，在全新浏览器上下文[导入被拒](evidence/screens/oversize.png)。迁移或清除浏览器后备份无法作为恢复手段 | [app.js](../../src/app.js) 第 325、636 行导出内联重复资产，导入超过 100 MiB 即拒。使用素材去重的有版本封装与流式读取。过渡期预检大小，提供可导回路径，避免仅提高读取上限 |
| **G1-04　宽图画笔可见范围显著小于实际修改范围** | 导入 320×90 图，沿水平方向涂抹，来回切换[默认视图](evidence/screens/brush.png)与[生效视图](evidence/screens/brush-effective.png)。标称 4.05 对 14.4 源像素，[中列 16 行有覆盖](evidence/precision.json)。细边可能被意外放开。保护也有相同几何偏差 | app.js 第 83、122 行使用非等比 SVG，visual.js 的 drawAnnotations 按图宽设线宽。统一图像空间笔划及端帽，按 1∶1、横竖长图和多缩放截图与 Mask 比较 |
| **G1-05　已确认的区域意图在请求中被截断** | [21 区样本](evidence/screens/pending.png)用首区 160 字加一张参考，前两区重合且指令冲突。拦截 fixture POST 得 21 个 annotations、20 个 bindings，首条没有参考编号，仍返回新版本。[请求摘要](evidence/edges.json)。第 21 区仍进入本地可编辑范围 | [remote.js](../../src/remote.js) 的 bindingsFor 先取前 20，拼参考后再剪至 160。[adapters.mjs](../../backend/adapters.mjs) 又在 7,500 字符裁总提示。预览编译后的有效请求，结构化保留引用，超限或冲突在授权前显式处理 |
| **G1-06　继续编辑时无明确提示地转整图生成** | 区域绑定后执行 fixture 编辑，刷新后保留文字，直接再次执行。[界面](evidence/screens/next-round.png)仍标目标。[两次请求](evidence/verification.json)从 edit 转 generate，第二次无 sourceId、无标注、无绑定。确认框有价钱，无操作类型。输出为新图，原图仍安全，但新图不受上一轮锁定约束 | app.js 第 375、445 行设置空标注和 auto，providers.js 由选区决定生成。给出复用上轮范围、重画、明确转整图三个动作。确认框显示有效操作、对象和保护范围，默认避免扩大范围 |

## P2 · 体验、性能和维护

| 编号及问题 | 复现、证据和影响 | 原因及建议 |
|---|---|---|
| **G1-07　大图编辑占用快速增长** | [四张 2K 图连续五轮](evidence/stress.json)，Chrome 工作集合计 999→3,827 MiB，JS 堆 100→1,134 MiB，第五轮画区约 4.53 秒。首次画区最大帧间隔 416.7 ms。影响多轮精修，未证实泄漏 | model.js 的 makeHistory 比较与克隆完整项目，app.js 重建 DOM，素材多处内联。优先资产引用、增量历史与局部更新，分别记录按下、移动、提交及 GC 后内存 |
| **G1-08　真实分支遮挡和查找困难** | 导入分支项目重开，点工作台版本。[39% 总览](evidence/screens/live-evolution-history.png)右栏盖住新成果和对象工具。[长链](evidence/screens/long-history.png)连续同名，难判断哪步可采样 | fitAll 和 focusObject 不扣右栏，列表按对象映射顺序反转。以剩余矩形定位，当前路径高亮，自动编号、缩略图和双来源定位 |
| **G1-09　检查器无法原尺寸核查语义瑕疵** | 打开[按钮对照](evidence/screens/ui-seedream4-inspect.png)或[杯图](evidence/screens/product-seedream4-inspect.png)。图宽约 351 px，按钮保护框内仍有 1,154 个纯绿像素。细边和姿态必须另行检查 | compareVersion 固定三栏、二元差异，未提供联动放大。增加选区聚焦、实际尺寸、叠加切换和回到区域修订。避免把保护通过展示为成片合格 |
| **G1-10　恢复分支丢失后来名称和选区** | 给 Mock 输出改名 G1-renamed 并画一区，删除后点历史恢复。[实测](evidence/restore.json)恢复为默认标题加分支、0 区。图仍在，待改范围需重画 | edit-stack.js 的 rememberVersion 只存首次快照，删除不更新后续属性。将不可变像素与可变名称、标注草稿分开存，允许恢复删除时状态 |
| **G1-11　网关浏览器测试防误调用不足** | 静态复核 [browser_gateway.py](../../tests/browser_gateway.py) 的 URL、dialog 处理及首次 run。可配置 URL 且无 fixture 头校验，自动接受确认。若误指有权限和预算的兼容服务，可能提交真实请求。未对真实服务实施 | 默认信任端口或环境变量。与 release 一样在任何交互前强制回环、fixture 标志及测试能力检查。用冒充非 fixture 的本地桩断言零 POST |
| **G1-12　提交状态未知被显示成失败** | [edges.py](scripts/edges.py) 在网关 202 后丢弃浏览器响应。[任务](evidence/screens/network-error.png)显示 Failed to fetch，查询原任务成功。若恢复指令后重发，可能产生新单 | performJob 的 catch 合并了传输错误与确定失败。标为“状态未知”，先按原 ID 查询，重新付费前解释风险并显示任务标识 |
| **G1-13　操作语义分散，扩展容易偏离** | 对照 app.js 的 renderComposer、run，providers.js 的 buildRequest，registry.js 的 imageSize 与两侧适配。用[第二轮实验](evidence/verification.json)可见界面和执行语义错位。新工具要同步多处条件和恢复逻辑 | 全局可变工作区与供应商特判分散。提取操作编译器和任务状态机，让同一计划驱动预览、费用、发送、历史。以新增仅用于测试的适配器检查边界 |

## P3 · 初次使用

**G1-14　空态和模型配置入口缺少下一步。** 新建[空项目](evidence/screens/empty.png)后仅见工具图标，打开[模型](evidence/screens/alpha-models.png)只见未启用状态。新用户要回 README 查导入和配置。本地空画布默认折叠指令，模型页没有配置入口。建议增加可关闭的拖入或粘贴提示，并链接本机配置说明，保持密钥仅由服务端读取。
