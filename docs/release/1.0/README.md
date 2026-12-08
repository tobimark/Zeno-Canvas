# Zeno Canvas 1.0.0-rc.1

2026-12-08 · 本机候选版 · 集成分支 `release/1.0` · [任务台账](WORK.md)

本版可以进行离线产品验收。真实 API 的账号权限、计费与视觉效果尚未复验。发布范围为单用户本机应用，无公网部署、上架或远程推送。

## 开始使用

解压后在含 package.json 的目录运行 `npm start`，浏览器打开 [本机工作台](http://127.0.0.1:4173/)。实测 Node.js 22.22.2 和 Chrome 158，应用无 npm 运行依赖，无需构建或安装模型。请使用可写目录，保留 local-data/gateway。停止时先等保存完成，在终端按 Ctrl+C。若端口被占用，可在 PowerShell 设 `$env:PORT=4174` 后启动。浏览器按来源隔离，改端口前先导出项目。

| 想完成的事 | 操作与边界 |
|---|---|
| 生成 | 项目菜单 → 新建空白画布 → 描述画面。用 Mock 可检查流程，语义生成需要服务商。选择画笔、矩形等，打开素材库可将草图转成显式 PNG 引用。 |
| 修改、保留 | 选图后用「局部编辑」与「保留」。在检查器内写单条区域指令、指定参考，点请求预览核对。模型提示是软约束。只有本地蒙版合成和 PNG 回读通过的局部编辑或合并才验证保护区像素。 |
| 探索 | 选中结果继续修改，或从版本恢复分支。工作台中可对照、修订、合并同源同尺寸版本。素材库支持名称、指令、模型搜索与收藏。 |
| 多方案 | 配好受管图像创作授权后，在指令栏选择 2–4 个方案。逐项核对主机、输入图数及各币种预留后确认。即使当前单次模型为 Mock，确认外部方案也会使用所选渠道。任务 → 对比方案 → 选择此方案。失败单项可恢复指令，状态未知先查原任务。停止后未开始的方案不再派发。 |
| 视频 | 选图 → 图生视频，选择受管方舟模型，核对首帧和指令后执行。仅首帧、5 秒、720p、无声。成功后在动画与视频查看。供应商可能继续处理已停止等待的请求。 |
| 保存与迁移 | 画布自动保存。顶栏导出会把已保存的媒体一并放进 .zeno，无媒体时沿用 .canvas.json 或旧 .zeno。导入始终另存新项目。媒体窗口还可单独备份或恢复 .zenomedia。 |

更多操作见[画布](design.md)、[渠道与授权](models.md)、[动画与导出](media.md)。输入、凭据、任务记录分层存储，项目包不携带 Key 和创作授权。项目文件本身可含私有图片、指令和渠道摘要，请自行控制分享范围。

## 三个演示项目

顶栏「创作示例」每次打开新副本。下列文件也可从左上项目菜单导入。画面由本地 Canvas 绘制，动画由程序生成，均可离线重新创建。

| 示例 | 验收路径 | 证据 |
|---|---|---|
| [形态之间](examples/poster.canvas.json) | 960 × 1280 展览海报。连续两次 Mock 改色，比较变化区域，下载 PNG | [版本对照](evidence/poster-compare.png) · [项目素材库](evidence/gallery.png) |
| [安全出口](examples/exit.canvas.json) | 960 × 540 跑动示意。打开动画与视频，播放 16 帧，导出 GIF 与 PNG ZIP。仅为动画演示，未经安全标识认证 | [时间轴](evidence/exit-motion.png) · [循环 GIF](examples/exit.gif) |
| [晚风市集](examples/display.canvas.json) | 1280 × 720 数字横屏。播放 24 帧，导出 WebM，重新导入播放和截帧 | [时间轴](evidence/display-motion.png) · [无声视频](examples/display.webm) |

动画项目首次打开媒体窗口时根据 scene 字段生成内置帧。编辑画布首图不会自动修改动画的每一帧，可把编辑结果从左栏追加为帧。源项目或媒体的编辑不会更改内置模板。

## 复验与证据

运行 `npm run check`、`npm test`。浏览器测试另需 Python、Playwright 和 Chrome，可用 `python -m pip install playwright` 并将 CHROMIUM_PATH 设为 Chrome 可执行文件完整路径。默认验收命令 `npm run test:rc` 自启隔离服务，使用本机替身。其他回归见下表。不要将外部密钥或账户数据放在测试目录。

| 2026-12-08 本机验证 | 结果 |
|---|---|
| JS 语法、Node 测试 | 58 模块，57/57 通过。基线 41 模块，44/44 通过 |
| browser_alpha.py、browser_design.py | Chrome 1440 × 900 和 1280 × 720 通过。局部修改和合并均验证 552,250 个保护像素，变化 0。[工作台](design/canvas-1440.png) · [预览](design/preview-1280.png) |
| browser_performance.py、browser_integrity.py、browser_reliability.py | 100 个独立 192 × 192 素材，47 个拖动采样，P95 16.8 ms，未替换图片节点。旧版约 137 MB JSON、检查点、过期修改冲突、容量上限和失败恢复通过。此为单机样本 |
| browser_gateway.py、integrity 的 fixture 和 extension 模式 | 原生蒙版、刷新、结构化节点、待放置及额外适配器通过 |
| browser_model_center.py、browser_provider_admin.py、browser_mh01_remediation.py、browser_mh01_batch_recovery.py | 双尺寸渠道、目录、授权、停止、回包丢失、分页及冷重启通过。[兼容渠道](evidence/compatible-1280.png) |
| browser_candidates.py | 两渠道三份编辑、独立请求、共用源图、混合币种预留、对比选择通过。[方案配置](evidence/candidates.png) · [Fixture 对照](evidence/candidates-result.png) |
| browser_video.py | 临时凭据库、单次首帧提交、刷新恢复、真实 MP4 解码与下载逐字节比对通过。上游为测试图样。[测试视频](evidence/video-fixture.png) |
| browser_rc.py、browser_media.py | [三个场景](evidence/examples.png)、草图与移除目标、备份重开、拆帧、ZIP CRC、WebM 回读、损坏拒绝与跨项目隔离通过 |

## 发布与回滚

1. 升级前导出各画布、停止批次和在途任务、锁库并停服。将 local-data/gateway 整目录复制到仅自己可访问的安全位置，保留同一浏览器配置与来源。不要把此目录纳入分发包。
2. 新目录启动时使用相同端口。迁移凭据库时仅在服务停止后复制完整目录。先验证 Mock 和备份副本，再解锁服务商。真实调用需要另行授权。不要向公网开放本机网关。
3. 回退到保留的 main 或 codex/pre-rc1（f64813b）时，使用独立目录、升级前备份和未启用真实调用的环境。旧版不识别新增渠道和联合媒体包，先用新版导出所需媒体和静态图。勿用旧账本重置消耗，避免新旧网关共享写入。
4. 程序仍标为 private、UNLICENSED。界面使用系统字体，未分发外部字体。Playwright、Chrome、测试图样制作工具 FFmpeg 仅用于开发验收，未打包其程序。既有品牌与素材的商业权属由项目方确认，发布前需复核。
