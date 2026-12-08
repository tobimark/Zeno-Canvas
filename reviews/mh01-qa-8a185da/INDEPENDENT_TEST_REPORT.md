# ZENO-MH-01 · Alpha.6 独立验收

**发布准入结论为 NO-GO。** 2026 年 12 月 8 日，Windows 本机 Chrome、Canvas Mock 和注入固定响应范围。受验版本 `0.2.0-alpha.6`，提交 `8a185daa76b52161983627a87df04b3672fbbdbf`，生产文件与冻结提交 `5c0bcc0` 一致。

上轮 7 项缺陷的原路径均通过。本轮发现 **1 项 P0、2 项 P1**。在两条同名模型渠道均已获得测试授权时，切到 B 的「分配额度」后仍可直接启动 A 的旧样例批次。界面没有标出批次属于 A，实际调用和预留均落在 A。两档视口各两轮均复现。根据[发布条件](../../docs/ZENO-MH-01_TASKS.md#四执行记录和发布条件)，按用户所见渠道与实际执行账户不一致阻断发布。

[缺陷清单与复现步骤](ISSUE_REGISTER.md) · [运行方法和证据索引](REPRODUCTION.md) · [证据完整性](SHA256SUMS.txt)

## 一、发布决策依据

| 编号 | 级别 | 独立观测 | 定位 |
|---|---|---|---|
| MH-QA-08 | P0 | [B 高亮时启动](evidence/batch/channel-change-1280.png)，A 账户执行 1 次并占用 CNY 0.20。明确在 B 卡配置后正确命中 B | 前端保留旧测试授权。两个账户均有合法额度，未发现网关绕权 |
| MH-QA-09 | P1 | [打开旧报告](evidence/batch/old-report-1280.png)使停止入口消失。新批次仍在运行，完成后页面显示 1/5，实际 3/5 | 活动批次和历史详情共用状态 |
| MH-QA-10 | P1 | [丢失启动响应](evidence/batch/lost-start-1440.png)后自动查询 0 次，两步均执行。原 ID 重查无重复调用，用量仍为 3/5，重开显示 5/5 | 启动结果不确定时缺少恢复，直接读到终态时未刷新用量 |

本轮重跑了[交付方整改记录](../../docs/evidence/mh01-r1/README.md)列出的流程。其 GO 结论覆盖的原始用例已通过。新增测试分别检查了切换授权目标时已存在的固定样例表单、运行中打开旧批次、只丢失启动响应且不重启。这三个条件未由原验收组合单独覆盖。新发现不代表这些问题均由 Alpha.6 引入。

## 二、方法和执行结果

依据[技术方案](../../docs/ZENO-MH-01.md)、[任务书 A01–A18](../../docs/ZENO-MH-01_TASKS.md)、[架构](../../docs/ARCHITECTURE.md)、[协议](../../docs/PROVIDER_SPEC.md)、[部署说明](../../docs/DEPLOYMENT.md)和[上轮缺陷清单](../mh01-qa-857564d/ISSUE_REGISTER.md)。对比 Alpha.5 到 Alpha.6 的前后端和测试变更，重点跟踪点击时的请求快照、授权目标、会话刷新、批次轮询、历史排序和账本预留。

在提交的源码隔离副本中执行。未复制用户网关、账户、浏览器配置或历史项目。浏览器测试采用真实 Chrome 无头模式，虚拟口令和 Key，只连接回环服务。场景独立创建临时数据目录。未修改生产代码、原测试或旧报告。没有使用外部服务开展安全测试。

| 检查 | 本轮结果 |
|---|---|
| 启动与静态检查 | npm start 启动成功，[41 个模块通过](evidence/check.txt) |
| Node 测试 | [43/43 通过](evidence/test.txt)，0 失败、0 跳过。包含故障注入时的通用失败日志 |
| 仓库浏览器矩阵 | [本机 5 项](evidence/matrix/matrix-local.json)及[注入网关 6 项、扩展 1 项](evidence/matrix/matrix-fixture-extension.json)均退出 0 |
| 双视口管理 | [1440×900 和 1280×720](evidence/admin/browser-fixture.json)各执行 5 次 Mock 和 1 次模拟目录读取。两档均无意外对话框和页面异常 |
| 整改专项 | [两档路由、目录、授权、导出与 32 批冷启](evidence/targeted/targeted.json)通过 |
| 独立补测 | [原并发与历史脚本](evidence/ledger.json)、[连续编辑](evidence/canvas/continuous.json)、[注入上游断连](evidence/upstream-loss.json)通过。批次操作 [1280](evidence/batch/case-1280.json) 和 [1440](evidence/batch/case-1440.json)均发现上述 3 项缺陷 |

## 三、七项整改复验

| 上轮编号 | 本轮结果 | 关键证据 |
|---|---|---|
| 01 点击后渠道和草稿漂移 | 原路径通过 | 两档各覆盖鼠标切换、键盘改目标、改区域及引用、另一标签换 Key。均无新增上传、任务、调用和预留。[拒绝提示与保留草稿](evidence/targeted/stale-intent-1280.png)。只改新项目默认时仍由原账户执行 |
| 02 授权确认错位 | 原路径通过 | A 的预览在切换到 B 后消失，跨币种金额清空，无意外授权写入。[B 的授权表单](evidence/targeted/grant-context-1280.png)。独立的固定样例入口仍有 QA-08 |
| 03 重启后历史错序 | 通过 | [31 批复验](evidence/ledger.json)重启前后最新均为 001，用量按新到旧排列。T37 检查同毫秒排序、两页及停止批次。[32 批冷启](evidence/targeted/history-restart.png)占用 6,400,000 微元，重启新增执行 0 |
| 04 默认 Mock 导致丢稿 | 通过 | 新渠道输入名称与 Key 后默认操作禁用，拒绝放弃保留名称，确认放弃才退出 |
| 05 目录刷新丢失手填 | 通过 | 成功、空表、无权限和超时均保留手填型号与能力模板。[两档结果](evidence/targeted/targeted.json) |
| 06 干净检出缺样本 | 通过 | [离线样本](../../tests/browser_fixtures.py)生成后无需补入私有项目。32 份引用去重为 1 份资产，旧包 136,824,367 字节。[恢复记录](evidence/matrix/reliability-local.txt) |
| 07 换 Key 与预留证据不全 | 通过 | [逐笔账本](evidence/admin/browser-fixture.json)在两档均记录账户 0、0、1、2、3，最后一次命中新凭据。两份测试授权分别预留 CNY 0.40 和 0.20，创作分别预留 CNY 0.20 和 USD 0.01。实际费用字段均未知 |

## 四、关键专项

**画布和连续创作。** [独立连续编辑](evidence/canvas/continuous.json)从带区域意图、保护区和双参考的项目开始，切换到[不兼容模型](evidence/canvas/incompatible.png)并切回。指令、目标、操作、标注和引用一致，Mask 下载前后 SHA-256 相同。先用 A 编辑，再由 B 编辑上一步结果，实际账户依次为 0、1，两次均提交源图和两张参考。两次各有 546,826 个保护像素，变化均为 0，编辑变化分别为 86,767 和 1,168 像素。[第一轮](evidence/canvas/compare-1.png) · [第二轮](evidence/canvas/compare-2.png) · [修订](evidence/canvas/revise.png)。删除 B 并刷新解锁后[原结果可读、再次提交被拒](evidence/canvas/deleted.png)，新增 POST 为 0。

**凭据与项目隔离。** 审查了[加密存储](../../backend/provider-store.mjs)、[公开渠道字段](../../backend/provider-admin.mjs)、[内存会话](../../src/remote.js)和[项目序列化](../../src/project-file.js)。凭据库使用 scrypt 与 AES-256-GCM，写盘前加密，Windows 密文 ACL 检查通过。T30–35 覆盖错误口令、写盘失败、会话、目录、错误体、请求 ID 和备份权限边界。管理脚本分别扫描 97 个主页面本机 JSON 响应，覆盖初始、轮换及未保存的虚拟 Key 和口令。检查控制台、网关日志、落盘样本、浏览器存储、预览及 JSON，未检出哨兵。轮换后两份 .zeno 均未命中，独立安装导入 JSON 未继承凭据或授权。见[管理结果](evidence/admin/browser-fixture.json)和[二进制导出摘要](evidence/targeted/targeted.json)。

**并发和恢复。** 最后一次额度面临 10 个请求，1 个 202、9 个 429。同 ID 同内容返回 202，异内容 409，实际只调用一次并增加 200,000 微元。环境上限为零或非法值时均 429、无新调用或预留。T23、25 验证编码与写盘失败不扣额，已准入的 401、429、超时和取消保留占用。[模拟上游连接失败](evidence/upstream-loss.json)首步失败、次步跳过，原 ID 重放未补发。浏览器单独丢失启动响应的行为见 QA-10。

**历史、恢复和桌面交互。** [Mock 编辑和合并](evidence/matrix/alpha-local.txt)各 552,250 个保护像素变化 0。[跨版本合并](evidence/matrix/evolution-fixture.txt)保护像素 629,570，取样像素 3,804，偏差均为 0。[历史草稿与损坏恢复](evidence/matrix/integrity-local.txt)、[在途冲突副本](evidence/matrix/reliability-fixture.txt)、[容量和待放置](evidence/matrix/integrity-fixture.txt)通过。百图单轮拖动 P95 为 16.8 ms，重开 481 ms，见[性能数据](evidence/matrix/performance-local.txt)。两档常规保存、执行和停止可达，异常路径的停止入口仍不可靠。

## 五、验收用例覆盖和边界

T 编号对应[本轮自动测试](evidence/test.txt)。通过仅限本地和固定响应。

| 编号 | 结论 | 依据 |
|---|---|---|
| A01–A02 | 通过 | T4–6、32–34，四模板等价、原生 Mask、扩展注册及[冷刷新](evidence/matrix/integrity-extension.txt) |
| A03–A05 | 已测面通过 | T30–31、34–35，凭据、会话及双标签冲突。扫描范围见上文 |
| A06–A08 | 通过 | T21–24，授权隔离、争用、幂等、微元算例和分项上限 |
| A09 | 网关通过，批次客户端有缺陷 | T23、25，创作断连查原单，批次恢复另见 QA-10 |
| A10 | 通过 | T34 及 Chrome 四种探测结果，未知候选不自动开放 |
| A11 | **失败** | 画布路径通过，固定样例渠道错位见 QA-08 |
| A12 | 通过 | 双参考、意图、保护、模型切换、Mask、两轮编辑、导出及修订 |
| A13 | 常规通过 | T36 同一批次并发提交仅执行两步，峰值 1，第三步拒绝。异常余额反馈见 QA-09、10 |
| A14 | **部分失败** | T38–43、独立上游断连与重启通过，浏览器单独失去启动回包时未恢复原单状态 |
| A15 | 模拟部分通过 | 目录、固定回包、Mock 分离，近期记录按操作与路由修订读取。真实调用未验证 |
| A16 | 本地通过 | T7–9、24、35，旧 v1、无计划版本样本、限额及两类导入隔离 |
| A17 | **部分失败** | 常规双视口回归通过，在途查看历史后停止不可达，QA-09 |
| A18 | 本地合约通过 | T34 和既有 UI 文本渲染用例，使用注入响应，未对外部服务开展测试 |

**未验证及延期。** 真实外部模型调用 0 次，真实账号权限、可用试用资格、费率、账单及图像质量均未验证，实际费用未知。未逐项覆盖全部键盘和读屏流程、非 Windows 环境、其他浏览器、宿主系统日志、内部短时内存及文件系统全部权限主体。自定义兼容中转按原方案延期。

**复验门槛。** 修复 QA-08 至 QA-10，在新候选上按[缺陷清单](ISSUE_REGISTER.md)的对照路径重跑。要求批次目标始终可辨、非目标账户无调用和预留、历史查看不影响活动批次停止、响应丢失后可按原 ID 查账且终态显示与账本一致。保留本轮全部原回归断言。
