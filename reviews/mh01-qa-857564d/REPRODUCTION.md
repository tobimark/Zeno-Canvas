# 本机复验与证据索引

[验收报告](INDEPENDENT_TEST_REPORT.md) · [缺陷清单](ISSUE_REGISTER.md) · [环境和输入哈希](evidence/environment.json)

## 复验方式

使用已安装的 Node、Python Playwright 和 Chrome。以下命令从仓库根目录在 PowerShell 执行。创建新的隔离副本和报告输出目录，保留这轮结果。仅对两个本地离线验收输入按指定路径复制，不复制网关、真实账户或环境文件。若缺少样本，标记 QA-06 和依赖该图片的独立大包用例未验证。无需访问任何外部模型。

```powershell
$qa = (Resolve-Path reviews/mh01-qa-857564d).Path
$scratch = Join-Path $PWD ("test-results/verify-" + [guid]::NewGuid())
$build = Join-Path $scratch 'build'
$run = Join-Path $scratch 'review'
New-Item -ItemType Directory -Path $build,$run | Out-Null
git archive --format=tar -o "$scratch/source.tar" 857564d4cd6f753e61313a30b97e5db2c0bb0e0a
tar -xf "$scratch/source.tar" -C $build
Copy-Item "$qa/*.py","$qa/*.mjs" -Destination $run
foreach ($file in @('local-data/live-acceptance/ceramic-cup.png','local-data/live-alpha-release/ui-seedream4/result.canvas.json')) {
    $target = Join-Path $build $file
    New-Item -ItemType Directory -Force -Path (Split-Path $target) | Out-Null
    Copy-Item -LiteralPath $file -Destination $target
}
if (Test-Path .cache/mh01-python) { $env:PYTHONPATH = (Resolve-Path .cache/mh01-python).Path }
$env:CHROMIUM_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
$env:PYTHONUTF8 = '1'
$env:ZENO_MH01_OUTPUT = "$run/evidence/admin"
Set-Location $build
npm run check
npm test
python tests/browser_provider_admin.py
python "$run/matrix.py" local
python "$run/matrix.py" fixture
python "$run/matrix.py" extension
node "$run/ledger.mjs"
python "$run/independent.py"
python "$run/independent.py" --repeat
```

手动体验可在无供应商环境凭据的隔离副本中运行 npm start，打开控制台显示的回环地址，以 Canvas Mock 走[示例闭环](../../README.md#从示例开始)。网页管理涉及模拟执行时仅使用脚本自建的 fixture，切勿在普通网关发起目录或外部模型测试。所有浏览器脚本均在本机回环运行。复验脚本的观察条件针对本次候选版本，修复后应按预期行为更新独立测试断言，尤其是点击后禁止更改输入或直接拒绝提交的分支。

- [matrix.py](matrix.py) 为每个场景分配新端口，校验服务标识和本机模型可用性，按模式执行仓库既有脚本。local、fixture、extension 分别执行，避免前一组失败导致漏测。
- [ledger.mjs](ledger.mjs) 使用原测试客户端和临时目录，注入时钟。比较末次并发、重放、31 个批次的重启前后序列和只读环境上限。运行成功后仍须比较 latestExpected、firstListed、latestListed 和 usageNewestFirst。
- [independent.py](independent.py) 从候选管理脚本复用表单操作及虚拟凭据，仅加载辅助定义。它自行建立三条渠道、拦停一次本机刷新后原样放行、读取模拟账户编号和临时账本、终止自建测试进程、重启查账、清除及删除合成渠道、扫描两种导出。第二轮额外检查跨渠道授权预览。只存摘要与截图。原始记录中的 account 0/1/2 分别指测试夹具的第一、第二、第三个虚拟账户，-1 表示无法映射。

## 运行过程与例外

- 在 git archive 隔离副本运行 npm start，控制台报告监听 127.0.0.1:49371。初次从另一网络隔离环境访问超时。改由 Chrome 测试进程在同一回环网络内启动相同入口，冒烟通过。启动进程已停止。
- [本机首轮](evidence/matrix-local.json)中 reliability 缺少 Git 忽略的离线样本，退出 1。补齐原始图片及 UI 备份后[单独重跑](evidence/retry-local.json)退出 0。原输入哈希见环境文件。未将历史素材或项目原件纳入报告。
- 独立浏览器脚本调试时曾按 Canvas Mock 专用角标寻找注入网关的结果，随后改用「编辑版本」对象。账本脚本调试时曾将剩余次数与已占用次数合并比较，修正为环境上限为零时可用数为零、已占用不变。只调整新增验收脚本。第一次完成的浏览器取证在重载后读不到 7 个响应，第二轮将扫描提前，全部 65 个响应可读。
- 矩阵中每一项的 exit 是脚本退出码。被测产品缺陷由独立观测和源码判定。没有将开发方旧截图或测试输出作为本轮运行结果。

## 原始结果

| 测试组 | 查阅入口 |
|---|---|
| JS | [check](evidence/check.txt) · [Node TAP](evidence/test.txt) |
| 浏览器本机 | [Smoke](evidence/smoke-local.txt) · [Alpha](evidence/alpha-local.txt) · [Reliability](evidence/reliability-local.txt) · [Integrity](evidence/integrity-local.txt) · [Performance](evidence/performance-local.txt) |
| 注入网关 | [退出码](evidence/matrix-fixture.json) · [Gateway](evidence/gateway-fixture.txt) · [Reliability](evidence/reliability-fixture.txt) · [Integrity](evidence/integrity-fixture.txt) · [Release](evidence/release-fixture.txt) · [Evolution](evidence/evolution-fixture.txt) |
| 扩展 | [退出码](evidence/matrix-extension.json) · [Blueprint](evidence/integrity-extension.txt) |
| 管理与独立检查 | [管理双视口](evidence/admin/browser-fixture.json) · [第一轮](evidence/independent.json) · [第二轮](evidence/repeat/independent.json) · [并发和冷启](evidence/ledger.json) |

| 实测画面 | 1440 × 900 | 1280 × 720 |
|---|---|---|
| 画布 | [宽屏](evidence/alpha-workbench.png) | [窄屏](evidence/alpha-workbench-1280.png) |
| 多渠道 | [宽屏](evidence/admin/providers-1440.png) | [窄屏](evidence/admin/providers-1280.png) |
| 授权确认 | [宽屏](evidence/admin/authorization-1440.png) | [窄屏](evidence/admin/authorization-1280.png) |
| 测试额度用尽 | [宽屏](evidence/admin/budget-exhausted-1440.png) | [窄屏](evidence/admin/budget-exhausted-1280.png) |
| 停止批次 | [宽屏](evidence/admin/batch-stopped-1440.png) | [窄屏](evidence/admin/batch-stopped-1280.png) |
| 目标预览 | [宽屏](evidence/admin/canvas-route-1440.png) | [窄屏](evidence/admin/canvas-route-1280.png) |
| 像素对照 | [宽屏](evidence/admin/pixel-compare-1440.png) | [窄屏](evidence/admin/pixel-compare-1280.png) |
| 调用记录 | [宽屏](evidence/admin/usage-1440.png) | [窄屏](evidence/admin/usage-1280.png) |

[SHA-256 清单](SHA256SUMS.txt)按本目录相对路径列出交付文件，清单自身除外。
