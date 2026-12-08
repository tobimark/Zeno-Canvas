# G1-R1 问题关闭台账

原始分级沿用 [G1 问题台账](../reviews/G1-alpha/ISSUE_REGISTER.md)。P0 及五项 P1 均通过整改侧复验。P2 与 P3 的验证和适用边界按条目记录。独立签收由 G1-R1 完成。

| 编号 | 级别 | 整改复验 | 证据 |
| --- | --- | --- | --- |
| G1-01 | P0 | 旧标签缩放后原稿修订保持不变。并行修改与后台任务回写两种交错均保留主稿和冲突副本 | [本地记录](evidence/g1-r1/reliability-local.json) · [后台任务交错](evidence/g1-r1/reliability-fixture.json) · [冲突副本](evidence/g1-r1/conflict-copy.png) |
| G1-02 | P1 | 2,048 个对象的 UI 增量在提交前被拒绝，上一份 1,024 个对象的记录可重开。既有 2,048 个对象旧档案可只读导出 | [本地记录](evidence/g1-r1/reliability-local.json) |
| G1-03 | P1 | 32 个大图实例的新备份含一份资产。新 `.zeno` 和旧版约 171 MB JSON 均可在新浏览器恢复，SHA-256 匹配。损坏备份被拒绝，当前项目仍可读 | [本地记录](evidence/g1-r1/reliability-local.json) |
| G1-04 | P1 | 320×90、90×320 及方图在两种缩放下可见笔径与源图栅格规则一致。透明图、原生蒙版极性与零越界复测通过 | [笔径读数](evidence/g1-r1/reliability-local.json) · [透明像素](evidence/g1-r1/precision.json) |
| G1-05 | P1 | 21 条绑定及冲突区域无确认、无提交。20 条全部到达，160 字意图与参考图序号都保留。超长总提示显式拒绝 | [Chrome 请求](evidence/g1-r1/reliability-fixture.json) · [共享编译测试](../tests/alpha.test.mjs) |
| G1-06 | P1 | 两轮实际 POST 都为局部编辑，刷新后保留目标、选区、引用和项目上下文。确认框展示有效操作 | [G1 原始观测器复跑](evidence/g1-r1/verification.json) · [继续编辑截图](evidence/g1-r1/continued-selection.png) |
| G1-07 | P2 | 4 张 2K 原样本完成 10 轮、导出和重开；测量阶段每轮保护区零变化。更大规模和更长会话仍需实测 | [大图压力](evidence/g1-r1/stress.json) · [百图压力](evidence/g1-r1/benchmark.json) |
| G1-08 | P2 | 可用视口扣除检查器，所选版本可完整定位；版本按任务顺序编号，展示当前项及底图与合入来源。32 轮历史可重开 | [定位断言](evidence/g1-r1/reliability-local.json) · [长历史](evidence/g1-r1/long-history.png) |
| G1-09 | P2 | 真实按钮档案可定位选区、按 1:1 检查、切换差异叠加并回到区域修订。原成片的绿色保护框保留在历史结果中 | [1:1 截图](evidence/g1-r1/ui-inspector-original-size.png) |
| G1-10 | P2 | 删除后恢复的分支保留改名与后来绘制的区域；项目备份重开后对象、档案、任务和设置一致 | [G1 恢复脚本](evidence/g1-r1/restore.json) |
| G1-11 | P2 | 浏览器脚本先校验回环地址、fixture 标志与模型能力。伪装成可用模型的本机非 fixture 服务收到零 POST | [测试结果](evidence/g1-r1/reliability-local.json) · [预检](../tests/browser_gateway.py) |
| G1-12 | P2 | 丢弃已受理的 202 响应后显示「状态未知」及任务标识。同一指令优先查询原任务，最终回写且只受理一次 | [测试记录](evidence/g1-r1/reliability-fixture.json) · [状态截图](evidence/g1-r1/unknown-admission.png) |
| G1-13 | P2 | 操作解析、计划编译、预览及网关提示共用逻辑；额外测试适配器验证编译边界。增加异步供应商时仍需扩展网关生命周期 | [操作编译](../src/operation.js) · [合约测试](../tests/alpha.test.mjs) |
| G1-14 | P3 | 空画布提供导入与可关闭提示，模型页提供直达本机配置入口 | [空画布](evidence/g1-r1/empty-canvas.png) · [配置入口](evidence/g1-r1/model-setup.png) |

补充故障回归覆盖写入事务中断、配额异常、缺失资产、预先保存检查点及旧 IndexedDB 迁移。原始 G1 材料、截图和历史机器证据留在原目录。 [原始缺陷复现](evidence/g1-r1/baseline-edges.json)
