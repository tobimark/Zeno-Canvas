# V0.1 交付验收记录

## 环境与结论
Node 22.16.0；Chromium（headless）与 Python Playwright。工程零运行时依赖。测试使用内置矢量示例，未连接、未调用任何付费或免费外部 AI 服务。

受当前执行环境的浏览器导航策略限制，Chromium 对 localhost 和拦截测试 URL 返回 `net::ERR_BLOCKED_BY_ADMINISTRATOR`。因此浏览器冒烟测试使用 `page.set_content` 注入同一工程的 HTML/CSS/JS，并仅在测试夹具中内联示例图像、替换模块导入和 IndexedDB 为内存存储替身。真实 Node 静态服务另用 HTTP 请求核验。以下记录明确不将内存替身视为真实 IndexedDB 持久化通过。

| 项目 | 结论 | 证据/说明 |
|---|---|---|
| JavaScript 语法检查 | PASS | npm run check |
| 核心单元测试 | PASS | npm test，10 项通过；schema、坐标、历史、请求、Mock 文本和取消 |
| 静态服务 | PASS | HTTP 200 /、/src/app.js；限制非静态路径 |
| 初始工作台渲染 | PASS（内存浏览器夹具） | 9 个画布对象，1440×900 截图，未捕获页面 JS 异常 |
| 矩形视觉标注 | PASS（同上） | 初始椭圆+新增框选，请求包含两个标注 |
| 标准请求预览 | PASS（同上） | 自动/局部编辑正确映射到 image.edit |
| Mask PNG 导出 | PASS（同上） | 捕获下载事件，文件名 mask-source.png |
| Mock 局部处理 | PASS（同上） | 新增 1 个独立 MOCK 图像，原图保留 |
| 撤销/重做 | PASS（同上） | Mock 结果移除及恢复 |
| 保存调用 | PASS（内存替身） | 保存调用接收包含 Mock 结果的项目快照 |
| 模型管理 | PASS（内存浏览器夹具） | 6 个供应商/模型项，仅 Mock 可用 |
| 可编辑流程图 | PASS（同上） | 创建 3 个矩形节点及连线 |
| 任务取消 | PASS（同上） | 状态 cancelled，未插入该任务结果 |
| 图片导入 | PASS（同上） | 导入 PNG 对象并显示标题 |
| JSON 导出 | PASS（同上） | 捕获项目 JSON 下载 |
| 真实 localhost 页面及 IndexedDB 刷新恢复 | 待本地验证 | 受导航策略限制；tests/browser_smoke.py 提供实际浏览器测试脚本 |
| 真实 API、质量、成本 | 未实施 | 不属于 V0.1 前端交付，模型配置均为候选 |
| 大规模对象、移动端、各浏览器 | 未验收 | 后续专项验证 |

## 截图
`docs/screenshots/01-workspace.png`、`02-mock-result.png`、`03-model-registry.png` 均来自上述实际 Chromium 渲染夹具，不是设计图片。结果图上的视觉变化为确定性本地颜色处理，不代表任何真实 AI 模型质量。

## 后续验收建议
在用户本地启动 npm start，运行 `tests/browser_smoke.py` 或使用相同真实浏览器场景，验证 SVG 原始示例图、下载、IndexedDB 保存/恢复。当前无依赖设计使得本地运行无需 npm install。Python Playwright 是可选测试依赖，不是应用运行时依赖。
