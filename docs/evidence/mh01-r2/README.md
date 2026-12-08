# ZENO-MH-01 Alpha.7 整改对照与验收

候选版本 `0.2.0-alpha.7`，冻结生产源码 `ea3a330356cebfd44d5fc119fd20a4ba4d7038a7`，验收脚本提交 `4d00b4cd9873fce61abdf3f57861877128893077`。验收日期 2026 年 12 月 8 日。整改基线 `0.2.0-alpha.6` / `8a185da`。原审计保留完整报告、问题分级、复现脚本和 75 项经核验的 SHA-256。 [原审计](../../../reviews/mh01-qa-8a185da/INDEPENDENT_TEST_REPORT.md) · [原缺陷清单](../../../reviews/mh01-qa-8a185da/ISSUE_REGISTER.md)

**独立复验结论为 GO，范围限本机 Mock 与注入 fixture。** 两档 Chrome 视口均通过三项原始缺陷及延迟历史响应的补充验证。 [独立报告](independent/INDEPENDENT_RECHECK.md)

## 整改对照

| 缺陷 | 根因和修复 | 验收判据 |
|---|---|---|
| MH-QA-08 · P0 | 待启动计划复用了旧授权。渠道或绑定范围变化时清除待启动授权，提交前再次核对当前渠道、有效授权和表单身份。固定样例显示渠道、模型和授权时间及编号尾段。 | 换到 B 后无旧批次启动入口，A 新增 0 次、0 微元。明确配置 B 后，只命中 B 账户一次，预留 200,000 微元。 |
| MH-QA-09 · P1 | 旧报告与活动批次共享状态和轮询。将报告浏览与活动批次按 ID 独立维护，目录独立提供在途列表，停止请求独立发送。 | 已打开旧报告及旧报告回包挂起两种情况下，停止 POST 均命中原在途 ID。首步保留 200,000 微元，第二步 0 次。正常完成时额度和历史自动更新。 |
| MH-QA-10 · P1 | 启动回包丢失会跳过轮询，直接读到终态会跳过刷新。提交前保存原 ID，显示接单待确认，查询原单并恢复停止，终态同步占用、历史和调用记录。 | 已接单回包丢失时只发送一次启动 POST，首次 GET 丢失后继续查原单，恢复停止入口。请求没送达时经查询确认无记录，允许再次启动。页面重载解锁后可按原 ID 查到终态。 |

初版修复 `7cb158c` 已解决历史切换覆盖在途的问题。独立复验又发现，全局设置忙碌状态会吞掉旧报告等待期间的停止点击。最终候选将停止请求从该互斥中移出。浏览器回归保留旧报告请求，先断言停止已发出，再放行历史响应。新版目录、批次记录和 404 状态的迁移说明见 [模型网关协议](../../PROVIDER_SPEC.md#alpha5-多渠道增量)。

新增的宽屏回归首次执行暴露了 Playwright 请求回调和元素选择器错误。修正测试脚本后从干净归档复跑。通过 Git 内容比较核对两个提交的生产文件字节一致。

## A14 分场景账本证据

以下金额为本机准入预留。真实供应商调用为 0 次，实际费用未知。

| 触发条件 | 首步 | 后续调用 | 新增预留 |
|---|---|---|---|
| 浏览器启动回包丢失，网关已接单，未发送停止 | 成功，原 ID 恢复 | 1 次 fixture 调用，整批正常结束 | 400,000 微元 |
| 浏览器启动回包丢失，恢复停止后点击 | 已停止本地等待 | 0 次 | 200,000 微元 |
| 浏览器启动请求未送达 | 网关无原批次记录 | 0 次 | 0 微元 |
| 上游连接失败 | 原任务错误可查 | 0 次 | 200,000 微元 |
| 首步在途时强制重启网关 | 原任务可查，批次标记重启 | 0 次 | 200,000 微元 |

## 复现步骤

使用 Node.js 22.22.2、Python 3.12.1、Playwright 1.65.3 和 Chrome 158.0.8127.38 完成本机验收。从仓库根目录执行下列 PowerShell。若 Playwright 已安装到独立目录，可先将该目录的绝对路径写入 `PYTHONPATH`。Python 浏览器测试仅用于本机验收。

```powershell
$source = '4d00b4cd9873fce61abdf3f57861877128893077'
$scratch = Join-Path $PWD ('test-results/verify-alpha7-' + [guid]::NewGuid())
$build = Join-Path $scratch 'build'
New-Item -ItemType Directory -Path $build -Force | Out-Null
git archive --format=zip -o "$scratch/source.zip" $source -- src assets tests scripts backend server.mjs package.json README.md index.html
Expand-Archive -LiteralPath "$scratch/source.zip" -DestinationPath $build
$env:PYTHONUTF8 = '1'
$env:CHROMIUM_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:ZENO_MAX_PAID_CALLS = '0'
Set-Location $build
npm run check
npm test
python tests/browser_mh01_batch_recovery.py
python tests/browser_provider_admin.py
python tests/browser_mh01_remediation.py
python tests/browser_mh01_matrix.py local fixture extension
```

使用者可在候选目录运行 `npm start`，打开控制台显示的本机地址，从 [README 示例](../../../README.md#从示例开始) 使用 Canvas Mock。授权测试使用脚本自带的临时凭据库和注入响应，账本记录、截图均源于本机操作。

## 截图和运行记录

| 场景 | 1280 × 720 | 1440 × 900 |
|---|---|---|
| 跨渠道后清空待启动批次 | [窄屏](batches/channel-cleared-1280.png) | [宽屏](batches/channel-cleared-1440.png) |
| 明确配置 B 后的执行报告 | [窄屏](batches/channel-confirmed-1280.png) | [宽屏](batches/channel-confirmed-1440.png) |
| 查看历史并停止在途批次 | [窄屏](batches/history-and-stop-1280.png) | [宽屏](batches/history-and-stop-1440.png) |
| 启动回包丢失后查询原单 | [窄屏](batches/start-reply-lost-1280.png) | [宽屏](batches/start-reply-lost-1440.png) |
| 自动核对后查阅完成报告 | [窄屏](batches/start-reconciled-1280.png) | [宽屏](batches/start-reconciled-1440.png) |

- 两档专项摘要含实际 fixture 调用、预留、停止原 ID 和首次查询失败后的恢复。[窄屏](batches/batch-recovery-1280.json) · [宽屏](batches/batch-recovery-1440.json)
- 自动检查、44 项 Node 自动测试、12 项 Chrome 矩阵、模型管理回归及 `npm start` 启动后的 README 示例。[语法检查](check.txt) · [Node 测试](test.txt) · [Chrome 矩阵](matrix/matrix-local-fixture-extension.json) · [模型管理](admin/browser-fixture.json) · [启动实测](npm-start-smoke.txt)
- A14 上游连接故障、32 批次冷重启、幂等与预留。[连接中断](audit-check/upstream-loss.json) · [重启和此前专项](targeted/targeted.json) · [账本](audit-check/ledger.json) · [重启截图](targeted/history-restart.png)
- 跨渠道连续编辑保留双参考和蒙版哈希，两轮保护区变化均为 0。[连续编辑摘要](audit-check/canvas/continuous.json) · [第二轮像素对照](audit-check/canvas/compare-2.png)
- 独立审计结论及新增边界的前后对照见 [最终独立复验](independent/INDEPENDENT_RECHECK.md)。通过 [SHA-256 清单](SHA256SUMS.txt) 核对交付证据，原始独立清单保留于 [审计证据校验](independent/SHA256SUMS.txt)。

## 实测范围

真实上游响应、账户资格及账单还需独立授权后验证。浏览器启动回包单独中断时，已接单的网关仍可继续授权内步骤。停止可以阻止尚未准入的步骤，已出站步的实际费用由供应商核算。
