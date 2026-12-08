# ZENO-MH-01 分级缺陷清单

2026-12-08 · 0.2.0-alpha.5 · 857564d · Windows / Chrome 158 · 全部开放 · [独立验收报告](INDEPENDENT_TEST_REPORT.md)

本表使用缺陷严重度，独立于技术方案的功能优先级。P0 直接触发发布阻断条件，P1 影响授权决策或结果核查，P2 影响操作可靠性或可复验性。所有调用证据均来自本机 Mock，预留只表示本机额度。未修改实现。

| 编号 | 级别 | 影响 | 判据 |
|---|---|---|---|
| MH-QA-01 | P0 | 点击执行后切换渠道，下一条草稿被发往另一账户 | A11、方案 §2 |
| MH-QA-02 | P1 | 进入 B 的分配额度，仍可确认 A 的预览 | A06、A11、方案 §5.2 |
| MH-QA-03 | P1 | 重启后最新批次可能被挤出历史入口，用量时序错乱 | A09、A14、A15 |
| MH-QA-04 | P2 | 改回 Mock 默认项会丢弃未保存渠道 | A17、方案 §2 |
| MH-QA-05 | P2 | 拉取目录会清空尚未添加的手填型号 | A10 |
| MH-QA-06 | P2 | 干净检出缺少两个回归输入 | M6、A17 |
| MH-QA-07 | P2 | 轮换凭据的身份验证和报表数值缺少直接证据 | A04、A11、A13 |

## MH-QA-01 · 点击时的渠道和指令未固定

**实测 2/2。** 在全新的库中给两个方舟渠道各配同一 Flash 模板、不同虚拟凭据、3 次编辑授权，每次预留 CNY 0.20。用自带示例预览 QA-A 并执行。仅暂缓这次本机 GET /api/models，保持真实响应不变。此时未发生模型调用，界面仍允许编辑。切到 QA-B，写入下一条草稿，不再按执行，放行 GET。

**预期** 为 QA-A 执行原指令，或在输入发生变化时终止并要求重新提交。**实际** 仅生成一笔任务，POST 的绑定为 QA-B，提示词为刚输入的 B 草稿。Mock 认证映射为账户 1，账本仅 QA-B 增加 200,000 微元，QA-A 创作仍为 0/3。两条渠道均已授权。缺陷发生在本次执行意图的采集环节，没有观察到网关绕过授权。若接入实际账户，可能向错误账户发送素材和未确认文本。

[点击前预览](evidence/race-preview.png) · [等待时可编辑](evidence/race-waiting.png) · [QA-B 实际记录](evidence/race-ledger.png) · [首次数据](evidence/independent.json) · [第二次数据](evidence/repeat/independent.json) · [复现脚本](independent.py)

[app.js 第 768–818 行](../../src/app.js#L768) 在 await updateModels() 之后才执行 planNow()，期间只防止再次执行和部分项目状态变化。[setModel](../../src/app.js#L1116) 仍然接受切换。[传输端](../../src/remote.js#L117) 使用收到的绑定和授权。复验应同时覆盖鼠标、Ctrl+Enter、变更指令、目标、选区和引用。点击时固定内容和路由，刷新只验证有效性。若失效，必须零提交、零预留。

## MH-QA-02 · 切换分配额度目标后沿用旧确认单

**实测 1/1。** 为 QA-A 预览创作授权，先不确认，点左侧 QA-B，再点 B 模型的「分配额度」。左侧高亮 B，正文仍为 A 的 3 次、CNY 0.60，确认按钮可用。此处未确认错单，返回 A 后才授权。没有据此推断越权。

[界面同屏证据](evidence/repeat/grant-context.png) · [grantNavigation](evidence/repeat/independent.json) · [设置页第 126、338、398、424 行](../../src/provider-settings.js#L126)

grantEditor 优先渲染 preview，budget 更新 bindingId 和 grantDraft 后没有清除旧预览，确认继续读取 preview.value。复验应确保切换渠道、模型或用途后旧确认失效，重建预览前不能提交。覆盖同名模型和不同币种。

## MH-QA-03 · 重启后按文件枚举顺序截取记录

**本机网关实测。** 使用注入时钟，依时间顺序创建 31 个独立的单步节点批次，让批次编号按 031 到 001 递减，避免依赖随机文件顺序。重启前列表首项为最新的 001。关闭并从同目录重新创建网关后，首项变为最旧的 031，001 从返回的 30 条中消失，按原 ID 查仍是 complete。用量共 32 条，首页也不再按新到旧排列。重启前后累计 32 次 Mock 调用，测试预留 6,200,000 微元与创作预留 200,000 微元均未改变。

[前后快照](evidence/ledger.json) · [复现脚本](ledger.mjs) · [批次加载](../../backend/test-runner.mjs#L50) · [截取](../../backend/test-runner.mjs#L155) · [账本加载](../../backend/gateway.mjs#L165) · [用量分页](../../backend/provider-admin.mjs#L186)

两个 Map 按目录读取顺序重建，随后直接 reverse。网页只列 catalog.runs，型号最近状态还取第一个匹配步骤。历史入口缺失已在接口复现，界面影响由[渲染逻辑](../../src/provider-settings.js#L95)确认。复验应按时间稳定排序后分页或截取，覆盖同一毫秒、31 条以上、终止批次和同批多个操作，验证最新一批仍可从网页打开。

## MH-QA-04 · 改回默认 Mock 时渠道草稿消失

**实测 2/2。** 已有非 Mock 默认绑定时，新建方舟渠道并填写名称，点侧栏「默认改为 Mock」。无需确认，草稿名称和新建表单丢失。已持久化渠道不受影响。[dirtyDefault](evidence/repeat/independent.json) 中 actionEnabled 为 true、draftRetained 为 false。

[设置页第 255–281 行](../../src/provider-settings.js#L255) 为默认 Mock 留出例外，mutate 清除 dirty 后重新加载。复验应在有草稿时禁用该操作，或确认并保留非敏感输入。Key 应依安全设计清空。

## MH-QA-05 · 拉取目录后手填内容消失

**实测 2/2。** 打开已保存的 OpenAI 渠道，在「手动添加型号」输入 qa-candidate-local，尚未点「添加绑定」时拉取目录。按钮可用，成功后输入框值为空。未观察到已保存的候选被删除。失败回包下的同一 UI 路径未独立复现。

[manualEntry](evidence/repeat/independent.json) · [输入框](../../src/provider-settings.js#L88) · [重绘](../../src/provider-settings.js#L390) · [变更监听](../../src/provider-settings.js#L485)。手填型号和模板未计入 dirty，且重绘未回填。复验成功、空表、拒绝及超时后保留手填值和模板，或明确提示先处理草稿。

## MH-QA-06 · 既有回归依赖 Git 忽略的输入

**实测。** git archive 后首次运行 [本机矩阵](evidence/matrix-local.json)，[browser_reliability.py 第 158 行](../../tests/browser_reliability.py#L158) 因缺少原始杯子图片退出。第 475 行还需要已有 UI 结果项目。两者位于 Git 忽略的 local-data。仅将指定的两份离线样本复制到隔离副本后，[复跑退出码为 0](evidence/retry-local.json)。无需修改脚本或连接模型。复验要求新检出能够获取可分发的等价样本，或有明确的本地准备及校验说明。

## MH-QA-07 · 交付脚本无法完整证明换 Key 后的身份和预留

**源码与运行记录。** [原脚本](../../tests/browser_provider_admin.py#L353) 只断言换 Key 前的账户序列。换 Key 后第五次只数次数，[fixture 映射](../../tests/fixture-server.mjs#L38) 对新值返回 -1。两档[本轮记录](evidence/admin/browser-fixture.json) 均可见 -1。第 118 行 no_secret 只检初始三把虚拟 Key 和口令，第 393 行预留数组是脚本常量。此缺口不能用于认定发生了泄露、错扣或轮换失败。

复验时为轮换值指定独立的非敏感账户编号，断言实际收到的身份，扩充哨兵集合，并从真实临时账本计算每笔预留后再输出摘要。保留现有单元测试和原始断言。
