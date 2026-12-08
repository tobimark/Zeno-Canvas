# Zeno Canvas · Design & Craft

2026-12-08 · 1.0.0-rc.2 · 分支 `codex/design-craft` · 基线 `82e1d5e`

## 打开产品

在包含 package.json 的可写目录运行 `npm start`，访问 [本机画布](http://127.0.0.1:4173/)。需要 Node.js 18 或更高版本。静态文件随服务启动载入，更新后需要重启。先关闭占用相同数据目录的旧服务，切换端口会隔离浏览器项目。

已有项目会按原状态打开。要看新版首屏，从左上角项目菜单选择「打开新的示例」。在主图点「绘制选区」或「保留」，下方目标旁可核对编辑区数量。点绿色「局部编辑」执行本地模拟。旧示例的 SVG 仍保留。项目格式、模型协议、授权及存储层均沿用原版。

## 画面与组件

[原版首屏](studio/before.png) · [新版 1440 × 900](studio/canvas.png) · [新版 1280 × 720](studio/canvas-1280.png)

| 范围 | 设计与检查 | 浏览器截图 |
| --- | --- | --- |
| 画布 | 原版的三层容器与图像争夺注意力。分组用序号和标题定位，主图放大，正文直接排在画布上，便签保留侧线。缩放时补偿选中边和手柄尺寸。内容超出视野才显示导航图。 | [空状态](studio/empty-1440.png) · [局部保护](studio/preserve-1280.png) |
| 工具 | 便签、箭头、分组框集中到更多工具，保留快捷键。图片复制和删除在更多操作或右键中。悬停提示包含快捷键，拖动隐藏手柄。 | [更多工具](studio/tools.png) · [对象菜单](studio/menu.png) · [检查器](studio/inspector.png) |
| 指令栏 | 目标缩略图、引用和编辑区数量组成一组。按钮显示本次动作，执行中切换为停止。任务类型使用图标，模型名单独一行，渠道和可用性跟随各自型号。 | [操作选择](studio/mode.png) · [模型选择](studio/model.png) |
| 预览与版本 | 先展示将发送的图片、指令与范围。原始请求、模型正文和用量可展开。对照保留独立缩放、保护区和合并验证。 | [请求预览](studio/request-preview.png) · [版本对照](studio/poster-compare.png) |
| 素材与示例 | 素材图上直接收藏，引用和复用指令归到图下。示例用等高展示区，不裁掉海报正文。 | [素材筛选](studio/gallery-picker.png) · [创作示例](studio/examples.png) |
| 模型管理 | 渠道导航、连接信息和模型列表分区。型号标识、校验值与请求编号可展开。调用上限、预留、真实费用是否可知均保留。 | [凭据库](studio/settings.png) · [渠道管理](studio/channels-1440.png) · [授权](studio/authorization-1440.png) · [调用记录](studio/usage-1440.png) |
| 多方案 | 指令、各渠道的数量与预留总额分区。方案对齐显示，编号跟随原任务次序。灰色椭圆为离线替身的像素测试输出。 | [分配数量](studio/candidates.png) · [方案对照](studio/candidates-result.png) |
| 动画与视频 | 素材列、预览台、播放与帧序列分层。帧号嵌入缩略图，选中帧有绿色外沿，导出设置集中在底栏。 | [动画工作台](studio/display-motion.png) · [导出菜单](studio/media-picker.png) |
| 通用组件 | 项目操作、对话框、复选框、输入、折叠项、指令焦点、禁用、状态消息与键盘导航共用视觉规则。保留正文、表单、任务记录和诊断内容的复制能力。 | [项目](studio/project-menu.png) · [快捷键](studio/help.png) |

## 设计规范

- 色阶由画布 `#101113`、浮层 `#1B1C1F`、控件 `#26272B` 和悬停 `#303136` 组成。主文字 `#F3F4F6`，次文字 `#A9ABB3`。黄绿 `#B4F653` 标识当前选择与主操作，蓝紫标识保护区。文字和形状共同表达状态。
- 以 4 px 为基础间距。图面 3 px 小圆角，控件 7–8 px，浮动工具 12 px，主对话框 17 px。阴影只用在脱离画布的操作面。动效遵守减少动态效果偏好。
- 对照原版系统字体，英文品牌用 Manrope 800/500 区分字标与产品类型，中文选 Noto Sans SC 可变字重。辅助信息 11–12 px，常规操作 13 px，指令 15 px，对话框标题 18 px。正文用较宽行距，密集数字用等宽数字。Chrome 字形检查确认两个本地字体均参与渲染。
- [Manrope 授权](../../../assets/fonts/Manrope-OFL.txt) 与 [Noto Sans SC 授权](../../../assets/fonts/NotoSansSC-OFL.txt) 均为 SIL OFL 1.1。拉丁字集来自 Fontsource Variable Manrope 5.3.2，中文从 Google Fonts 的 Noto Sans SC 可变字体按前后端文案裁剪为 WOFF2。两者合计约 192 KiB。用户输入的其他字符由系统字体补齐。三张空间示例由内置图像工具制作，仅作为随产品分发的示例素材。
- `src/styles.css` 定义基础变量和布局，`src/studio.css` 负责画布、菜单和共享组件，素材与媒体的专用布局分别在 `library.css`、`media.css`。下拉基于原生 select 和可定制选择器，保留表单事件、键盘和辅助技术语义。

## 验收

Windows · Node 22.22.2 · Chromium 156.0.8078.4 · Python Playwright · 本地 Mock 和隔离服务替身。

| 入口 | 结果 |
| --- | --- |
| `npm run check`、`npm test` | 63 个模块，59 项测试通过 |
| `npm run test:rc` | 草图引用、示例、副本导入、版本、收藏、动画播放、GIF / PNG ZIP / WebM、无声 MP4、三方案双渠道、兼容模型及授权流程通过 |
| `python tests/browser_studio.py` | 本地字形、展开菜单、长名称、键盘跳过禁用项、Esc 层级、屏幕边界、右键入口、悬停、缩放与平移通过 |
| `browser_design.py`、`browser_smoke.py`、`browser_alpha.py` | 双尺寸布局、原图逐字节下载、指令、撤销、合并、旧项目迁移通过。局部编辑与合并分别有 522,399 个保护像素，变化均为 0 |
| `browser_integrity.py`、`browser_reliability.py` | 本地模式通过。覆盖草稿、手势取消、共享素材恢复、冲突副本、容量、归档和检查点 |
| `browser_provider_admin.py`、`browser_mh01_batch_recovery.py` | 1440 × 900 和 1280 × 720 通过。覆盖凭据保护、授权、记录、撤销、中断、刷新与丢失响应恢复 |
| `browser_performance.py` | 100 张图片拖动抽样 47 个帧间隔，P50 16.7 ms、P95 16.8 ms，无长任务，未替换图片节点 |

[本次测试记录](studio/acceptance.txt) 包含分组输出。独立浏览器测试需安装 Python Playwright 并设置 CHROMIUM_PATH。使用临时目录或独立解压副本运行网关后，设置 CANVAS_URL 指向该实例。模型测试自启隔离服务，不需要真实密钥。

## 范围与已知限制

- 浏览器实测集中在上述两档桌面尺寸。未在 Safari、Firefox、移动设备或物理触控板上验收。未支持可定制选择器的浏览器沿用系统下拉。文件选择、下载与付费前的原生确认仍由浏览器控制。
- 未调用外部付费模型。替身输出仅验证流程，不能据此判断真实质量、权限和价格。
- 回退时由 Release Owner 切换回基线并重启。若需在旧版打开新版空间示例，请同时保留三个 sunlit JPG 文件。旧版引用的 studio SVG 未改动。
