# Alpha.6 复验方法与证据索引

[验收报告](INDEPENDENT_TEST_REPORT.md) · [分级缺陷](ISSUE_REGISTER.md) · [环境](evidence/environment.json) · [文件校验](SHA256SUMS.txt)

## 在本地复验

使用已安装的 Node.js、Python、Playwright 和 Chrome。以下 PowerShell 命令从仓库根目录执行，在 test-results 创建新副本，输出不会覆盖本次报告。无需真实 Key、私有项目或授权预算。请仅以固定响应模式运行。

```powershell
$qa = (Resolve-Path reviews/mh01-qa-8a185da).Path
$scratch = Join-Path $PWD ("test-results/verify-" + [guid]::NewGuid())
$build = Join-Path $scratch 'build'
$run = Join-Path $scratch 'review'
New-Item -ItemType Directory -Path $build,$run,"$run/evidence" | Out-Null
git archive --format=tar -o "$scratch/source.tar" 8a185daa76b52161983627a87df04b3672fbbdbf -- src assets tests scripts backend server.mjs package.json README.md index.html
tar -xf "$scratch/source.tar" -C $build
Copy-Item "$qa/*.py","$qa/*.mjs" -Destination $run
if (Test-Path .cache/mh01-python) { $env:PYTHONPATH = (Resolve-Path .cache/mh01-python).Path }
$env:CHROMIUM_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:PYTHONUTF8 = '1'
$env:ZENO_MH01_OUTPUT = "$run/evidence/admin"
$env:ZENO_MH01_MATRIX_OUTPUT = "$run/evidence/matrix"
$env:ZENO_MH01_REMEDIATION_OUTPUT = "$run/evidence/targeted"
Set-Location $build
npm run check
npm test
python tests/browser_mh01_matrix.py local
python tests/browser_mh01_matrix.py fixture extension
python tests/browser_provider_admin.py
python tests/browser_mh01_remediation.py
node "$run/ledger.mjs"
node "$run/upstream_loss.mjs"
python "$run/canvas_review.py"
python "$run/batch_review.py"
```

手动体验可在无供应商环境凭据的独立副本中运行 npm start，打开控制台显示的回环地址，以 Canvas Mock 走 [README 示例](../../README.md#从示例开始)。本次单独验证 npm start 后由自动化脚本自建临时回环服务，运行结束已停止。模型管理验收使用注入的测试网关，勿将模拟流程指向真实供应商。

## 如何读独立观测

- [ledger.mjs](ledger.mjs)沿用上轮的原始用例。检查 [ledger.json](evidence/ledger.json) 中重启前后最新批次、用量顺序、同 ID 重放、10 个请求的准入和环境上限。
- [upstream_loss.mjs](upstream_loss.mjs)在注入的供应商函数中模拟连接失败。预期一次调用，首步 error、次步 skipped，原单不重发。[结果](evidence/upstream-loss.json)
- [canvas_review.py](canvas_review.py)复用候选测试的页面操作及同一双参考项目，增加跨不兼容模型切回、比较 Mask 哈希、A 到 B 连续创作、历史修订、删除及重载场景。[结果](evidence/canvas/continuous.json)
- [batch_review.py](batch_review.py)使用 2.3 秒的注入回包延迟，在空库分别创建 5 次和 2 次测试授权。依次检查残留批次、历史查看、启动回包丢失、同 ID 重查、关闭重开和显式选择 B 的对照。只丢弃本机创建批次的响应，未改请求或网关数据。脚本是候选版本取证器，退出 0 表示取证完成。判定需比较界面、Mock 账户、账本及[复验条件](ISSUE_REGISTER.md)。若新版本主动清空批次，后续用例应先明确选择 A，再独立设置历史与余额前置条件。
- 第一轮保存两档 JSON。第二轮新增明确配置 B 的对照，保留其完整 JSON 和截图。两个脚本以不同临时库运行，账户 0、1 分别映射各自的 A、B。通用管理脚本另有账户 2 和轮换后的 3，不能跨场景相加推断同一份授权。
- 测试证据只保留摘要、日志和界面截图。未交付原始凭据、请求头、完整网络转储、网关账本或项目副本。SHA-256 按当前目录相对路径列出，清单自身除外。

## 截图和运行记录

| 场景 | 1280 × 720 | 1440 × 900 |
|---|---|---|
| 渠道 | [窄屏](evidence/admin/providers-1280.png) | [宽屏](evidence/admin/providers-1440.png) |
| 授权 | [窄屏](evidence/admin/authorization-1280.png) | [宽屏](evidence/admin/authorization-1440.png) |
| 额度用尽 | [窄屏](evidence/admin/budget-exhausted-1280.png) | [宽屏](evidence/admin/budget-exhausted-1440.png) |
| 主动停止 | [窄屏](evidence/admin/batch-stopped-1280.png) | [宽屏](evidence/admin/batch-stopped-1440.png) |
| 目标预览 | [窄屏](evidence/admin/canvas-route-1280.png) | [宽屏](evidence/admin/canvas-route-1440.png) |
| 像素保护 | [窄屏](evidence/admin/pixel-compare-1280.png) | [宽屏](evidence/admin/pixel-compare-1440.png) |
| 记录 | [窄屏](evidence/admin/usage-1280.png) | [宽屏](evidence/admin/usage-1440.png) |
| 上轮 01 防漂移 | [窄屏](evidence/targeted/stale-intent-1280.png) | [宽屏](evidence/targeted/stale-intent-1440.png) |
| 上轮 02 授权目标 | [窄屏](evidence/targeted/grant-context-1280.png) | [宽屏](evidence/targeted/grant-context-1440.png) |
| 双参考保护 | [窄屏](evidence/targeted/dual-reference-1280.png) | [宽屏](evidence/targeted/dual-reference-1440.png) |
| 08 渠道切换 | [窄屏](evidence/batch/channel-change-1280.png) | [宽屏](evidence/batch/channel-change-1440.png) |
| 09 旧报告 | [窄屏](evidence/batch/old-report-1280.png) | [宽屏](evidence/batch/old-report-1440.png) |
| 10 启动回包丢失 | [窄屏](evidence/batch/lost-start-1280.png) | [宽屏](evidence/batch/lost-start-1440.png) |
| 对照组 | [窄屏](evidence/batch/control-b-1280.png) | [宽屏](evidence/batch/control-b-1440.png) |

[本机矩阵](evidence/matrix/matrix-local.json)包括 [Smoke](evidence/matrix/smoke-local.txt)、[Alpha](evidence/matrix/alpha-local.txt)、[Reliability](evidence/matrix/reliability-local.txt)、[Integrity](evidence/matrix/integrity-local.txt) 和 [Performance](evidence/matrix/performance-local.txt)。

[固定响应及扩展矩阵](evidence/matrix/matrix-fixture-extension.json)包括 [Gateway](evidence/matrix/gateway-fixture.txt)、[Reliability](evidence/matrix/reliability-fixture.txt)、[Integrity](evidence/matrix/integrity-fixture.txt)、[Release](evidence/matrix/release-fixture.txt)、[Evolution](evidence/matrix/evolution-fixture.txt)、[Game Prop](evidence/matrix/game_prop-fixture.txt) 和 [Blueprint](evidence/matrix/integrity-extension.txt)。
