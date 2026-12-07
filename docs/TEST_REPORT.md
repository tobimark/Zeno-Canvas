# Zeno Canvas Alpha 验收报告

版本 0.2.0-alpha.1。环境为 Windows、Node.js 22.22.2、Python 3.12 与 Chrome 158.0.8127.38。2026 年 12 月 7 日执行。

| 检查 | 结果 |
| --- | --- |
| `npm run check` | 语法检查覆盖前端、服务端和 JavaScript 测试 |
| `npm test` | 18 项通过。包括 Seedream 4.0 合约、单模型验收模式、像素、区域坐标、版本档案、输出约束、同源、预算、幂等、取消和超时 |
| `tests/browser_smoke.py` | 本机真实 Chrome。原型流程、Mask 下载、Mock 回写、撤销、重做、刷新和取消通过 |
| `tests/browser_alpha.py` | 本机真实 Chrome。两种桌面尺寸、生效选区与 Mask 一致性、参考绑定、版本恢复、局部合并、上传、备份、旧存储迁移及项目切换 |
| `tests/browser_gateway.py` | 本机真实 Chrome 与本地测试网关。通过 GPT Image 蒙版回写、刷新恢复、Seedream 5.0 Flash 文生图、Seedream 4.0 编辑和生图、结构化节点写回 |
| `tests/browser_evolution.py` | 本机真实 Chrome 与本地测试网关。两轮串行编辑、第二条分支、可命名版本、合并来源及项目重开。3,804 个完整覆盖像素与合入版本一致，629,570 个保护像素与底图一致 |
| `tests/browser_game_prop.py` | 本机 Chrome 从空白生成游戏画面并局部替换道具。1,944,985 个保护像素一致。80.64 秒连续 WebM 已验证播放。[真实录制验收](LIVE_GAME_PROP.md) |
| 供应商真实调用 | Seedream 4.0 文生图、带保护区的局部编辑、三次真实分支编辑和局部合并均通过。实际费用待供应商结算核对。[首轮真实模型验收](LIVE_SEEDREAM_4.md) · [真实多轮验收](LIVE_SEEDREAM_EVOLUTION.md) |

浏览器解析 960×660 PNG 和蒙版。两次测量共同覆盖 552,250 个保护像素。Mock 编辑有 81,335 个变化像素，本地合并有 70,056 个变化像素。两次保护区域变化均为 0。Mock 结果可在画布、版本列表和对照窗中识别。本地网关场景使用确定性测试响应。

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
```

本地网关测试服务使用独立账本与测试响应。运行 `node tests/fixture-server.mjs` 后，在另一终端运行 `python tests/browser_gateway.py`。默认使用 4182 端口。测试账本保存在被 Git 忽略的 `test-results`。

多轮流程可用独立启动的测试网关验收。设置 `ZENO_EVOLUTION_ACCEPTANCE=fixture` 后运行 `python tests/browser_evolution.py`，样例截图和备份输出到 `test-results/evolution-fixture`。真实模式的启动条件见 [部署配置](DEPLOYMENT.md)。

确认 Seedream 4.0 至少有两张可用的在线 API 免费额度后，按 [部署配置](DEPLOYMENT.md) 启动真实服务，再将 `ZENO_LIVE_ACCEPTANCE` 设置为 `seedream-4-two-approved` 运行 `python tests/browser_live_seedream.py`。该脚本在仅启用 Seedream 4.0 且网关恰有两次调用机会时运行，案例证据输出到 `local-data/live-acceptance`。实际抵扣以火山方舟账单为准。
