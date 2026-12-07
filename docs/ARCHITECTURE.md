# V0.1 架构与功能边界

## 产品定位
Web 桌面优先、单用户本地 MVP。画布是上下文和执行结果的载体，模型是可替换能力。现阶段主要验证人机交互，而非模型质量。

## 组件和依赖方向

```text
src/app.js                 UI、交互控制、渲染、任务协调
  ├─ src/model.js          Canonical Project / Object / History
  ├─ src/visual.js         normalized geometry / mask / markup
  ├─ src/providers.js      request builder / registry / Mock adapter
  ├─ src/storage.js        IndexedDB save / restore
  └─ src/icons.js          local icon collection
src/styles.css             UI design tokens and components
server.mjs                 localhost static file serving only
assets/                    deterministic SVG demo material
```

`model.js` 不依赖 DOM。`visual.js` 的坐标计算是纯函数，栅格化使用浏览器 Canvas API。`providers.js` 使用统一内部请求，不直接控制 DOM。`app.js` 目前是 UI 协调器，后续拆成 viewport、object renderer、composer、dialogs、task controller；不应让供应商接口泄漏到 UI 或对象模型。

## 数据契约

`Project`: version, id, name, updatedAt, objects[], jobs[], relations[], settings.

`CanvasObject`: id, kind, x, y, w, h, title, optional text, parent, sourceId, requestId, mock, demo. `image` 额外保存 src, pixelWidth, pixelHeight, annotations[]. 画布世界坐标与原图像素坐标分离。`frame` 对象可作为 parent；移动框架时同时移动其后代；解组不删除子内容。

`Annotation`: id, type, color; 矩形/椭圆用归一化 `x,y,w,h`; 点用 `x,y`; brush/lasso/arrow 用 `points: [u,v][]`; brush 的 `width` 为原图宽度比例。所有坐标 0..1，独立于平移、缩放、对象显示尺寸；暂不支持对象旋转和裁剪，因此无需旋转矩阵求逆。新增旋转/裁剪后必须更新坐标映射和测试。

`Job`: id, createdAt, durationMs, status, request, resultId, note/error。已完成、失败或取消任务写入本地项目。运行中的状态仅在内存；刷新中断任务不是可恢复的后端作业。未来真实 API 需加入 durable job state、provider task id、幂等键、取消状态和重试策略。

## 数据与存储
目前项目快照放在 IndexedDB `intelligence-canvas` / `projects` / `current`。撤销历史最多 30 个内存快照，刷新不保留撤销栈。源文件和输出使用 data URL，适合原型但多图大图场景会使快照昂贵。下一阶段将媒体 Blob 与元数据分离，用 assetId、hash 和 object URL 渲染，历史只记录对象变化。导出应提供完整包与 schema migration，当前 JSON 仅在有工程内置 assets 的环境中可完全还原示例素材。

## 前端设计系统
- 视觉风格：暖灰点阵、白色浮动面板、石墨主色、低饱和紫色 AI/选择状态、暖红色视觉标注。
- 核心布局：顶栏 61px；左侧悬浮工具栏；中央画布；按对象出现浮动工具栏；底部 Ask Canvas；小地图、撤销缩放；右侧按需展开对象与任务面板。
- 状态语义：可用、待接入、运行、取消、失败、完成必须真实；Mock 结果带明确标记。避免默认常驻聊天栏，尽量保持画布空间。
- UI 中文默认、英语简短产品标识。桌面 1440×900 为主要验证尺寸，1280×720 和更小窗口需后续正式测试。
- 画布交互无需知道供应商的坐标或传输格式。模型选择变化只影响能力校验、可用参数及发送请求适配。

## 已知技术债
1. DOM/SVG 全量渲染和快照历史不适合几百至几千张复杂图像；暂无测量结论。后续可用成熟编辑器 SDK或细粒度状态重构。
2. UI 控制集中在 app.js；先沿上述组件边界拆分，不把全部逻辑移动至 provider。
3. 本地静态服务器非生产部署后端；仅提供明确允许的路径。真实网关必须增加鉴权/授权、限额、请求体大小限制、受控资产存储、私有地址防护、网络超时、错误脱敏。
4. 项目导入基础校验并非生产级不可信文件沙箱；要强化 schema、图像解码上限、循环父关系检查、CSP 和大文件内存约束。
5. 旋转、裁剪、多项目、多页、版本树、虚拟化、真实多轮对话、视频、协作不在本版验收范围。
6. 适配器目前仅 Mock；能力表的候选模型不能视为已支持。
