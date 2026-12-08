# G1-R2 问题关闭台账

原 14 项的关闭状态保留在 [G1-R1 原台账](../reviews/G1-R1-alpha/ISSUE_REGISTER.md)。本轮新增 5 项和前轮 2 项未完全关闭的问题均通过候选复验，待 G1-R2 独立确认。各项结论适用于下表所列的验证范围。

| 编号 | 级别 | 整改与复验 |
| --- | --- | --- |
| R1-01 | P0 | 原路径历史对照 → 修订 → Esc → 刷新前后保留保护区、意图、绑定、项目约束和撤销状态。草稿期间导出与正式备份逐字节相同。手动另存分支后才增加一个正式修订。后台落图发生时草稿也不会混入保存。 [原脚本复跑](evidence/g1-r2/revise-protect.json) · [完整性矩阵](evidence/g1-r2/integrity-local.json) · [后台交错](evidence/g1-r2/integrity-fixture.json) |
| R1-02 | P1 | 备份导入事务用已校验素材替换同键值，冷读成功后才切换。热缓存不掩盖数据库坏值。两份共享素材的项目恢复成功；人为中断修复没有发布半份项目。 [原脚本复跑](evidence/g1-r2/probes.json) · [故障注入](evidence/g1-r2/integrity-local.json) |
| R1-03 | P1 | 追加、重画单区和显式替换上轮范围是独立命令。已确认的区域从继承集移出，追加保留已有保护区与引用。验证前后两轮请求、追加、撤销及提交结果。 [原工作流](evidence/g1-r2/workflow.json) · [保护区追加](evidence/g1-r2/integrity-fixture.json) |
| R1-04 | P2 | 2,000 个对象时原任务保留「待放置」，冷重开和导入备份后仍可使用。释放一个位置后按原单补放，一次 POST、一次结果 GET。结构化节点按实际需要的四个对象计数，可另存结果项目。4,000 个版本档案时结果也可保留。 [容量矩阵](evidence/g1-r2/integrity-fixture.json) · [重开实拍](evidence/g1-r2/capacity-ready-reopened.png) |
| R1-05 | P2 | 旧 JSON 与二进制包均核对真实解码尺寸。非法图像与摘要有效但尺寸错误的包均拒绝自动切换，当前项目仍可读。可显式另存可读副本。 [解码与救援](evidence/g1-r2/integrity-local.json) |
| G1-09 | P2，原部分关闭 | 保留 1:1、选区定位和差异叠加。返回修订进入独立草稿；对照页、归档预览和检查点浏览均无正文写入。 [草稿实拍](evidence/g1-r2/history-draft.png) · [检查点实拍](evidence/g1-r2/checkpoint-preview.png) |
| G1-13 | P2，原部分关闭 | 抽离候选文档命令、草稿、区域、任务和落图校验。额外适配器通过浏览器发现、独立传输、节点回写与冷重开。既有传输合约和历史签名保留。 [扩展回归](evidence/g1-r2/integrity-extension.json) · [数据边界](ARCHITECTURE.md) |

新增完整性检查还覆盖拖动中导出、取消尚未创建的文字卡、两个标签并行完成不同任务、中断结果下载、归档显式恢复、备份损坏和撤销前校验。原 G1 与 G1-R1 结论均随历史保留。
