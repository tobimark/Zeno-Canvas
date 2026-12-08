# Zeno Canvas Alpha 验收报告

Alpha.7 针对 `8a185da` 的整改对照及独立复验见 [最新 MH-01 验收证据](evidence/mh01-r2/README.md)。前两轮记录分别见 [Alpha.6 整改证据](evidence/mh01-r1/README.md)和 [Alpha.5 初版证据](evidence/mh01-release/README.md)。

版本 0.2.0-alpha.2。环境为 Windows、Node.js 22.22.2、Python 3.12 与 Chrome 158.0.8127.38。2026 年 12 月 7 日执行。

| 检查 | 结果 |
| --- | --- |
| `npm run check` | 语法检查覆盖前端、服务端和 JavaScript 测试 |
| `npm test` | 19 项通过。包含 Seedream 合约、像素、坐标、版本档案、预算、同源、幂等、取消和超时，以及新增的分模型并发与重启预算 |
| `tests/browser_smoke.py` | 本机真实 Chrome。原型流程、Mask 下载、Mock 回写、撤销、重做、刷新和取消通过 |
| `tests/browser_alpha.py` | 本机真实 Chrome。两种桌面尺寸、生效选区与 Mask 一致性、参考绑定、版本恢复、局部合并、上传、备份、旧存储迁移及项目切换 |
| `tests/browser_gateway.py` | 本机真实 Chrome 与本地测试网关。通过 GPT Image 蒙版回写、刷新恢复、Seedream 5.0 Flash 文生图、Seedream 4.0 编辑和生图、结构化节点写回 |
| `tests/browser_evolution.py` | 本机真实 Chrome 与本地测试网关。两轮串行编辑、第二条分支、可命名版本、合并来源及项目重开。3,804 个完整覆盖像素与合入版本一致，629,570 个保护像素与底图一致 |
| `tests/browser_game_prop.py` | 本机 Chrome 从空白生成游戏画面并局部替换道具。1,944,985 个保护像素一致。80.64 秒连续 WebM 已验证播放。[真实录制验收](LIVE_GAME_PROP.md) |
| `tests/browser_release.py` | 产品图、UI、人物双绑定在测试网关和真实方舟均完成，Flash 对照和四份真实结果的离线 Mask 复验通过。[真实案例](LIVE_ALPHA_RELEASE.md) |
| `tests/browser_performance.py` | 100 个独立图像，48 次拖动采样。拖动过程保留全部图像节点。保存、导出与刷新恢复通过。[原始性能数据](evidence/alpha-release/performance.json) |
| 供应商真实调用 | 累计 Seedream 4.0 十次，Flash 一次。覆盖真实文生图、场景和局部编辑，另有浏览器本地跨版本合并。实际费用待供应商结算核对。[首轮](LIVE_SEEDREAM_4.md) · [多轮](LIVE_SEEDREAM_EVOLUTION.md) · [最新案例](LIVE_ALPHA_RELEASE.md) |

浏览器解析 960×660 PNG 和蒙版。两次测量共同覆盖 552,250 个保护像素。Mock 编辑有 81,335 个变化像素，本地合并有 70,056 个变化像素。两次保护区域变化均为 0。Mock 结果可在画布、版本列表和对照窗中识别。本地网关场景使用确定性测试响应。

百图测试每张图片为 192×192，项目备份约 4.74 MB。该次测量导入并保存 528 ms，拖动帧间隔中位数 16.7 ms、P95 16.8 ms，拖动采样期间观察到 0 个长任务。拖动后保存 216 ms，导出 385 ms，刷新并完成图像恢复 621 ms。结果适用于该台机器和该素材规模。 [原始记录](evidence/alpha-release/performance.json)

## 浏览器截图

- [1440×900 工作台](screenshots/alpha-workbench.png)
- [1280×720 工作台](screenshots/alpha-workbench-1280.png)
- [Mock 编辑对照与像素计数](screenshots/alpha-edit-inspector.png)
- [生效选区及重叠保护](screenshots/alpha-effective-selection.png)
- [实际本地合并及对照](screenshots/alpha-visual-merge.png)
- [无密钥模型状态](screenshots/alpha-models.png)

## 复验

用 Node 启动服务，然后用单独终端运行浏览器脚本。安装 Playwright Python 包和 Chromium，或将 `CHROMIUM_PATH` 指向已安装的 Chrome/Edge。可用 `CANVAS_URL` 指定本机地址。截图默认输出到 `docs/screenshots`，也可用 `ZENO_SCREENSHOTS` 选择其他位置。

```sh
npm run check
npm test
npm start
# 在另一终端执行
python tests/browser_smoke.py
python tests/browser_alpha.py
python tests/browser_performance.py
```

本地网关测试服务使用独立账本与测试响应。运行 `node tests/fixture-server.mjs` 后，在另一终端运行 `python tests/browser_gateway.py`。默认使用 4182 端口。测试账本保存在被 Git 忽略的 `test-results`。

多轮流程可用独立启动的测试网关验收。设置 `ZENO_EVOLUTION_ACCEPTANCE=fixture` 后运行 `python tests/browser_evolution.py`，样例截图和备份输出到 `test-results/evolution-fixture`。真实模式的启动条件见 [部署配置](DEPLOYMENT.md)。

案例发布回归使用 `ZENO_RELEASE_ACCEPTANCE=fixture` 并运行 `python tests/browser_release.py`。运行每个 fixture 脚本前重新启动测试网关，取得各自的独立账本。若本机已有 `local-data/live-alpha-release` 的真实档案，在普通网关使用 `ZENO_RELEASE_ACCEPTANCE=verify-archived` 可检查归档的保护像素，无外部调用。

确认 Seedream 4.0 至少有两张可用的在线 API 免费额度后，按 [部署配置](DEPLOYMENT.md) 启动真实服务，再将 `ZENO_LIVE_ACCEPTANCE` 设置为 `seedream-4-two-approved` 运行 `python tests/browser_live_seedream.py`。该脚本在仅启用 Seedream 4.0 且网关恰有两次调用机会时运行，案例证据输出到 `local-data/live-acceptance`。实际抵扣以火山方舟账单为准。
