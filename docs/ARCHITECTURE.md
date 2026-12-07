# Zeno Canvas Alpha 架构

## 模块边界

| 模块 | 职责 |
| --- | --- |
| `src/app.js` | 画布交互、指令输入、按需检查面板、项目切换、任务协调 |
| `src/model.js` | 项目格式、对象与父子关系、撤销历史、导入校验 |
| `src/visual.js` | 世界坐标归一化、矢量标注、蒙版及 Markup 栅格化 |
| `src/precision.js` | 编辑和保护蒙版、RGBA 合成、写回验证及对比 |
| `src/edit-stack.js` | 版本归档、同源判断、可合并版本、历史操作关联 |
| `src/storage.js` | IndexedDB 多项目元数据、PNG 等 Blob 内容去重、旧项目加载 |
| `src/registry.js` / `src/providers.js` | 模型能力声明、标准请求和 Mock |
| `src/remote.js` | 图像传输、坐标映射、任务轮询与恢复 |
| `backend/gateway.mjs` | 本地网关、资产上限、任务、预算、幂等以及恢复 |
| `backend/adapters.mjs` | OpenAI Images、Responses 和 Seedream 的参数及响应转换 |

原型使用原生 ES Modules、DOM/SVG 和 Canvas，Alpha 沿用这套模型。架构保留现有对象和交互，运行时无第三方库。首个 Git 提交来自用户提供的独立原型目录。接手时该目录没有 Git 元数据，定向搜索未发现参考项目名称、代码依赖或资源。该审查覆盖当前工程和材料，文件在交付前的来源由其原作者确认。外部参考只作设计和公开接口调研。

## 数据流

```mermaid
flowchart LR
  Canvas[画布与选区] --> Request[统一编辑请求]
  Request --> Gateway[本机模型网关]
  Gateway --> Adapter[供应商适配器]
  Adapter --> Gateway
  Gateway --> Pixel[像素合成与验证]
  Pixel --> History[独立结果与版本档案]
  History --> Canvas
  Canvas --> Local[本地项目与资产]
```

项目格式保留 `version:1`，新增可选 `versions`、`settings.workspace` 与 `settings.creativeContext`。选区支持 `role`、`intent` 与 `referenceIds`；旧选区默认为编辑区。Canvas 像素尺寸与对象世界位置相互独立。历史中的图片记录持有不可变图像信息；画布对象可以改名、移动、删除和重新分支。任务保留输入 ID、选区、参考 ID、提示词、模型、参数、结果 ID、状态和可用的计费或保护信息。

IndexedDB 仍使用旧库名 `intelligence-canvas`，数据库升级至 2。初次加载旧的 `current` 记录，写入时在同一事务建立多项目快照、项目索引、活动项目指针和独立 Blob 存储。图像 Blob 以 MIME 类型与内容 SHA-256 去重。JSON 导出使用便于移植的内联素材，内置示例 SVG 使用随工程分发的稳定路径。撤销栈保留在会话内，任务审计记录和版本档案独立保留。

## Pixel Lock 与合并

白色蒙版表示允许编辑，零 alpha 表示保护。矩形、椭圆、自由圈选和笔划可形成编辑区；点和箭头在请求中提供定位。显式保护形状的任一像素覆盖都会使该像素强制锁定。边缘融合仅使用剩余编辑蒙版的非零覆盖值，Alpha 版采用 Canvas 原生栅格边缘覆盖，无额外羽化半径。

外部编辑先把源图等比放入供应商画布，地图记录精确的内容矩形。返回尺寸一致时，系统逆映射并与原始像素合成；尺寸不符时报告失败。PNG 编码后解码并逐像素比较保护区域的 RGBA，变化时拒绝写回。验证基于浏览器解码后的八位 sRGB Canvas 像素，透明像素颜色遵循 Canvas 的预乘规则。供审查的变化数来源于写回之后的 PNG。

Visual Merge 要求同尺寸且有共同版本祖先。用户明确选择覆盖来源及范围，保护区域仍以当前版本为准。输出是新版本，记录基底和覆盖来源。Alpha 版依赖同一坐标系，暂未提供内容特征自动配准、冲突自动解决或跨尺寸重映射。

## 已知技术债

- 全量 DOM/SVG 渲染和会话级快照适合小型工程。浏览器内存仍将图片读取为 data URL，高像素或长历史项目可能占据较多内存。资产暂未做跨项目垃圾回收。
- 目前是单用户、本机、单网关进程模型。多个浏览器标签同时编辑同一项目时以最后一次保存为准。
- Alpha 未包含旋转、裁切、GPU 虚拟化、多人协作和云部署。GIF 可作为素材，合成处理输出静态 PNG。
- 供应商可能改变构图、位置或语义。像素保护可逐像素验证，选区内部的创作质量仍需人工比较。
