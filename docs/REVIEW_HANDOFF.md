# Zeno Canvas Alpha 评审入口

评审对象为 `main` 上的 Zeno Canvas 0.2.0-alpha.2。本机 Alpha 集成了独立工作台、真实模型调用、区域保护与检查、非破坏性分支和局部合并。生产运行依赖 Node.js 18+ 和浏览器。源码和文档在本仓库，私有网关账本、原尺寸案例文件、可重新导入的项目与录像保存在工作目录的 `local-data`。

## 复验

1. 在项目目录运行 `npm run check`、`npm test` 和 `npm start`，打开 `http://127.0.0.1:4173/`。需要避开已有实例时设置 `PORT`。浏览器按端口隔离项目数据库。
2. 按 README 从「空间改造实验」走一遍圈选、保护、绑定参考、Mock 写回、编辑对照、分支、局部合并、导出和恢复。默认运行无需 API Key。
3. 安装 Playwright Python 包和 Chromium，或指定 `CHROMIUM_PATH`。设置 `CANVAS_URL` 后运行 `tests/browser_smoke.py`、`tests/browser_alpha.py` 和 `tests/browser_performance.py`。外部适配器使用独立 fixture 服务器回归。 [完整命令](TEST_REPORT.md)
4. 阅读四条真实编辑证据。可导入 `local-data/live-alpha-release/<case>/result.canvas.json`，在版本列表打开编辑对照。也可在无凭据网关上设置 `ZENO_RELEASE_ACCEPTANCE=verify-archived` 运行 `tests/browser_release.py`，下载实际 Mask 并重算保护像素，无外部调用。 [真实编辑图与请求记录](LIVE_ALPHA_RELEASE.md)

## 代码与证据

| 评审范围 | 入口 |
| --- | --- |
| M1 基础画布、独立源码、持久化和视觉基线 | [设计对照](DESIGN.md) · [架构与来源记录](ARCHITECTURE.md) |
| M2 模型接入、同源网关、预算和错误恢复 | [协议](PROVIDER_SPEC.md) · [能力矩阵](MODEL_MATRIX.md) · [配置与本机试用](DEPLOYMENT.md) |
| M3 Pixel Lock、Visual Bind 和 Edit Inspector | [保护像素与多区域验收](LIVE_ALPHA_RELEASE.md) |
| M4 Edit Stack、Visual Merge 和 Creative Context | [真实分支、合并和重开](LIVE_SEEDREAM_EVOLUTION.md) |
| M5 集成、真实样例、覆盖与性能 | [里程碑验收表](ALPHA_ACCEPTANCE.md) · [回归与性能](TEST_REPORT.md) · [全过程录像说明](LIVE_GAME_PROP.md) |

Git 关键基线为原型 `93d57c0`、独立工作台与网关 `57f12ce`、首轮 Seedream 实测 `5409fe3`、多版本与选区改进 `cb3fc66`、真实多轮与合并 `a5f19c0`、游戏场景录像 `826c30a`。当前 0.2.0-alpha.2 在此基础上加入分模型调用上限、画布拖动与存储优化、最后四个真实结果和评审材料。

本机可打开 `local-data/live-game-prop/zeno-game-prop.webm` 查看 80.64 秒的原始操作录屏。百图性能的测试数据及截图输出到 `test-results/performance`。远端模型实际扣费由供应商控制台提供。

## 已知边界

- 已实测账号为火山方舟。OpenAI 图像和结构化文字已验收请求合约与 fixture 浏览器路径，真实账户结果仍待验证。
- Pixel Lock 的像素一致性适用于输出 PNG 解码后的八位 sRGB RGBA。选区内部由模型决定，UI 保护框留下绿色底色，游戏样片内的握点也发生过位移。
- Visual Merge 当前支持同尺寸、有共同祖先的版本，选区按画布坐标合成。内容自动配准、跨尺寸重映射和并行编辑冲突处理仍待研发。
- 百图测试采用 192×192 图片，覆盖操作时延与恢复。大分辨率、长历史及多标签同时操作仍有内存和覆盖风险。
- Alpha 单用户、本机运行。外部试用回访、远程部署和多人协作尚未验收。
