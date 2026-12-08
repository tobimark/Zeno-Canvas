# ZENO-MH-01 Alpha.7 独立复验报告

**最终结论 · 本机与固定响应范围 GO。** 冻结生产源码 `ea3a330356cebfd44d5fc119fd20a4ba4d7038a7`，版本 0.2.0-alpha.7。MH-QA-08 至 MH-QA-10 通过。初轮在 `7cb158cc209deeffd3d4639533d2d2315c70b3c6` 发现的停止请求被历史读取阻断问题已在冻结源码上关闭。实际供应商调用 **0 次**，实际费用未知。

**复验人 · Codex 独立复验员。** 2026-12-08，北京时间。旧候选和冻结候选分别从 Git 提交解包。没有复制本地应用数据、浏览器会话或真实凭据。测试使用 Windows 11 10.0.26200、Node 22.22.2、npm 11.6.2、Python 3.12.1、Playwright 1.65.3、无头 Chrome 158.0.8127.38，和在浏览器网络中从回环可访问的注入网关。

## 缺陷核销

| 编号 | 结果 | 本轮观测 |
|---|---|---|
| MH-QA-08 · P0 | 通过 | 同名 Seedream 绑定的两条渠道 A、B。先选 A 的授权，再通过渠道导航或授权下拉框切到 B。旧批次启动入口消失，A 的新增批次提交、样例调用和预留为 0。明确选择 B 的测试后，上游替身只命中虚构账户 1，B 增加 200,000 CNY 微元，A 仍为零。 |
| MH-QA-09 · P1 | 通过 | 查阅已完成的旧批次保留在途批次的停止入口和原 ID。停止后新批次首步取消，保留 200,000 CNY 微元，第二步未准入，用量与历史自动刷新。独立延迟 GET 场景在两档都补测了停止响应。 |
| MH-QA-10 · P1 | 通过 | 浏览器丢弃已受理的 HTTP 200 后，只发一次启动 POST，页面持续查询原 ID 并恢复停止。未停止的对照允许服务器执行第二步，两步占用共 400,000 CNY 微元，页面自动更新到 3 条历史。独立点击停止的对照只占首步 200,000 CNY 微元，后续调用 0。请求在到达网关前丢失的对照新增任务、调用、预留均为 0。浏览器刷新后直接读到同一终态，计数与历史自动更新。 |

[窄屏专项结果](selector-corrected-browser/batch-recovery-1280.json) · [宽屏专项结果](selector-corrected-browser/batch-recovery-1440.json) · [初轮双视口结果](candidate-browser.txt) · [独立边界证据 1280](final-independent/boundaries-1280.json) · [独立边界证据 1440](final-independent/boundaries-1440.json)

## 迟到历史响应与停止

1. 完成一批生成样例，再通过页面启动另一个两步批次。其首步显示在途，第二步尚未准入。在 Chrome 仅暂缓先前批次的 GET。记录真实按钮点击、当前面板 `aria-busy`、目标批次 ID、停止 POST 与真实临时账本。
2. 初轮提交 7cb158c 在 1280×720 和 1440×900 均记录到可信点击，面板忙碌，目标是活动批次。停止 POST 为 0。两步都执行成功，各预留 200,000 CNY 微元。归因为 P1 停止入口可见却无响应，构成当时的 NO-GO。见[初轮 1280 实测](independent/boundaries-1280.json)和[初轮 1440 实测](independent/boundaries-1440.json)。
3. 冻结提交 ea3a330 在同样条件下，两档都在旧 GET 放行前按原 ID 发出一次停止 POST。首步取消，200,000 CNY 微元保留。第二步未准入，预留与调用均为 0。放行旧 GET 后，报告仍可查看，活动批次恢复到终态。两档另各拦截一次已接单的 POST 回包，浏览器按原 ID 查询并恢复停止，结果一致。见[最终 1280 实测](final-independent/boundaries-1280.json)、[最终 1440 实测](final-independent/boundaries-1440.json)和[回包丢失后恢复的停止截图](final-independent/recovered-and-stopped-1280.png)。

## 三种中断的账本

| 中断方式 | 首步 | 后续调用 | 预留与历史 |
|---|---|---:|---|
| 浏览器丢弃启动 HTTP 200，操作者未停止 | 网关继续执行 | 1 | 两步共 400,000 CNY 微元，仅一次启动 POST，按原 ID 自动查账 |
| 浏览器丢弃启动 HTTP 200，恢复后点击停止 | 已取消 | 0 | 原 ID 停止一次，保留 200,000 CNY 微元 |
| 供应商侧连接注入故障 | 失败且实际费用未知 | 0 | 总计一次模拟调用，200,000 CNY 微元，重查同一首步 ID |
| 浏览器丢弃启动回包后实际终止本机网关，使用同目录重启 | 失败且实际费用未知 | 0 | 32 批记录可查，首项为中断批次，后续标为未执行，累计历史预留 6,400,000 微元 |

[模拟供应商中断结果](upstream-final/evidence/upstream-loss.json) · [实际进程重启结果](cold-restart.json) · [重启后历史截图](cold-restart/history-restart.png)

## 运行和已知限制

- 在各自的 Git 归档目录运行 `npm run check`、`npm test`，冻结源码 41 个模块和 44/44 项 Node 测试通过。使用 `CHROMIUM_PATH` 指向本机 Chrome、`PYTHONPATH` 指向已安装的 Playwright，并设置 `ZENO_MAX_PAID_CALLS=0`。执行仓库的 `python tests/browser_mh01_batch_recovery.py`，独立边界和进程重启分别运行 `python ../audit_batch_boundaries.py`、`python ../audit_cold_restart.py`。供应商侧断连在两个独立解包目录通过原审计的 `upstream_loss.mjs` 实际重跑。见[静态检查](final-check.txt)、[Node 测试](final-test.txt)和[独立边界脚本](audit_batch_boundaries.py)。
- 冻结源码附带的宽屏专项脚本首次在定位旧历史按钮时超时。其定位器查找按钮的子元素，目标属性位于按钮自身。原始失败保留。独立脚本直接定位该按钮，并记录点击、停止请求与账本。复跑只调整该定位并保留全部原断言，两档都退出 0。见[候选脚本原始日志](final-candidate-browser.txt)、[独立复跑日志](selector-corrected-browser.txt)和[单处定位修正的复跑脚本](audit_candidate_selector.py)。
- 这些结论限本机试验所用的浏览器、回环注入和虚构账户。真实 API 资格、费率、质量、可用性和实际账单均未实测。整套未改功能回归由交付方在另一套目录执行。
