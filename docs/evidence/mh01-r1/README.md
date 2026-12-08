# ZENO-MH-01 独立审计整改

候选版本 0.2.0-alpha.6 · 最终源码提交 `5c0bcc0` · 2026 年 12 月 8 日

原审计对象为 `857564d`，当时结论为 NO-GO。 [原独立验收报告](../../../reviews/mh01-qa-857564d/INDEPENDENT_TEST_REPORT.md) · [原缺陷清单](../../../reviews/mh01-qa-857564d/ISSUE_REGISTER.md)

本轮只使用本地 Mock 和注入的 fixture。真实外部模型调用为 0。

原审计目录的 60 个文件哈希已在干净候选快照中逐一比对。

主体整改在 `51885eb` 完成。独立复验后进一步固定了真实键盘用例的前台和工作台加载条件，并让试连反馈随渠道和页签切换清除。原有竞态、授权、请求与账本断言均保留。 [独立复验报告](independent/INDEPENDENT_RECHECK.md) · [焦点诊断脚本](independent/focus_probe.py)

独立审计 Agent 对最终源码 `5c0bcc0` 的结论为 **GO，适用于本机 Mock 和固定响应范围**。增量复验确认旧试连提示只留在其来源渠道的探测记录。首轮漏捕获一次窄屏刷新和一次自定义输出下的缺目录错误均保留记录。复跑通过，专项脚本现会自行创建临时根目录。 [最终独立结论](independent/INDEPENDENT_RECHECK.md#冻结源码增量复验) · [独立证据校验清单](independent/SHA256SUMS.txt)

## 整改对照

| 编号 | 级别 | 根因与整改 | 复验判据 |
|---|---|---|---|
| MH-QA-01 | P0 | 点击后等待异步模型刷新才编译请求，导致目标和草稿漂移。现于点击时形成命令，刷新只验证该命令的绑定、路由修订和授权。指令、画布或授权改变时停止提交，保留用户当前草稿。 | 两档 Chrome 延迟目录刷新。鼠标切换渠道和指令、键盘更换目标、修改区域和参考、在另一标签换 Key，均无素材上传、任务提交、外呼或预留。只变更新项目默认时，原渠道执行原命令。 |
| MH-QA-02 | P1 | 授权确认与导航分别持有目标。现在切换渠道、模型和用途会清除旧预览，跨渠道不继承金额，确认再次校验当前目标与配置修订。 | 同名方舟绑定之间切换，再切到 USD 渠道。旧确认入口消失，保持零授权写入，新确认对应可见渠道和币种。 |
| MH-QA-03 | P1 | 冷启动按文件枚举顺序重建记录，分页直接倒置。现按创建时间和持久化顺序排序后截取，用量和批次统一规则，按当前修订与操作计算最近验证，网页提供历史分页。 | Node 以同一毫秒建立 32 批，包含停止批次，冷启后双页顺序和 6,400,000 微元占用一致。Chrome 验证超过 30 批仍可找到最新与最早项，丢失启动响应后再次冷启，后续步骤不续跑。 |
| MH-QA-04 | P2 | 侧栏默认项绕过草稿保护，通用保存无条件清空 dirty。默认项在草稿期间禁用，只有渠道保存成功可清除渠道 dirty。 | 未保存名称或 Key 时恢复 Mock 默认不可操作，拒绝退出后输入仍在，主动放弃才关闭。 |
| MH-QA-05 | P2 | 手填型号和模板只存在于 DOM，目录刷新重建表单时丢失。现将手填型号、能力模板和展开状态保存在与渠道关联的草稿中。 | Chrome 执行成功、空表、权限拒绝和超时四种目录返回，两个输入保持。 |
| MH-QA-06 | P2 | 两个本机回归输入依赖 Git 忽略的真实历史数据。现离线生成 2048² 高熵素材和 1280 像素旧版编辑项目。 | 保留 32 份引用去重、100 MiB 以上旧包、损坏包拒绝、1:1 对照、像素保护、覆盖和修订断言。干净检出无需复制历史账号或项目数据。 |
| MH-QA-07 | P2 | 测试对轮换 Key 只数调用，预留由脚本写死。现由 fixture 返回独立账户编号，并从实际请求账本计算每笔预留和合计。扩展轮换后哨兵扫描。 | 两档 Chrome 均观测账户序列 0、0、1、2、3。旧测试预留 400,000、新测试 200,000、两笔创作分别 200,000 CNY 微元和 10,000 USD 微元。轮换 Key、未保存 Key 和口令参与响应、日志、磁盘、浏览器持久存储和项目导出的扫描。 |

### 验收证据

- [静态检查](check.txt) · [自动测试](test.txt)。干净源码快照中 41 个 JavaScript 模块和 43 项自动测试通过，0 失败，0 跳过。新增验证覆盖编码失败零预留、同毫秒排序及各操作最近结果。
- [宽屏执行防漂移](stale-intent-1440.png) · [窄屏执行防漂移](stale-intent-1280.png) · [双参考与保护区](dual-reference-1280.png)。
- [跨渠道授权](grant-context-1280.png) · [批次重启](history-restart.png) · [回归数据](targeted.json)。
- [轮换账户和预留](browser-fixture.json) · [两档管理截图](providers-1280.png) · [批次停止](batch-stopped-1440.png)。
- [干净检出本机矩阵](matrix-local.json) · [注入网关与扩展矩阵](matrix-fixture-extension.json)。5 组本机 Mock、6 组注入网关和 1 组旧扩展通过。 [旧包与对照日志](reliability-local.txt)

## 复验方法

需要 Node.js 18 或以上和 Python 3.10 或以上。浏览器测试依赖 Playwright 及本机 Chrome，若使用 Playwright 自带 Chromium 则先执行 `python -m playwright install chromium`。从仓库根目录执行下列命令。矩阵自行启动独立回环进程，隔离账户环境变量。专项测试自行注入固定响应。

```powershell
npm run check
npm test
python -m pip install playwright
$env:CHROMIUM_PATH = "C:/Program Files/Google/Chrome/Application/chrome.exe"
python tests/browser_mh01_matrix.py local
python tests/browser_mh01_matrix.py fixture extension
python tests/browser_provider_admin.py
python tests/browser_mh01_remediation.py
```

使用 `npm start` 打开 [本机工作台](http://127.0.0.1:4173/)，可直接用 Canvas Mock 复验画布。供应商设置与额度功能可用上述 fixture 复验。旧版存储和协议见 [部署说明](../../DEPLOYMENT.md) 与 [网关协议](../../PROVIDER_SPEC.md)。

## 边界与清理

- 真实账户资格、额度、实际结算和模型表现待另有授权后验证。自定义中转仍处于延期范围。
- 本次覆盖 Windows 与两档桌面 Chrome。全键盘、读屏、其他操作系统和权限主体的逐项验收保留在后续覆盖范围。
- 凭据原子写入的回归检查加密后交给写盘的完整载荷，并扫描测试运行的落盘快照。浏览器短时内部内存与宿主系统日志未扫描。
- 清理 Alpha.5 已归档的 7 份临时检出、压缩包和过程输出，并清理本轮已用完的草稿输出和干净检出压缩包。保留正式证据、原独立审计报告、项目素材和网关数据。
