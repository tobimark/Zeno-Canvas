# Model Gateway / Provider Adapter 协议（V0.1 基线）

## 不变量
一套前端、一套画布对象协议、一套视觉标注协议、多供应商适配器。前端只关心统一能力和任务生命周期。供应商密钥仅由后端持有。调用未知/未连接的模型必须显式拒绝，不能静默降级成 Mock。

## Canonical request（当前实现）

```json
{
  "version": 1,
  "id": "req_...",
  "operation": "image.edit",
  "model": "mock",
  "prompt": "把沙发改为浅米色布艺，其他保持不变",
  "context": [
    {"id":"source","kind":"image","title":"原图","assetId":"source","pixelWidth":960,"pixelHeight":660}
  ],
  "sourceId": "source",
  "annotations": [{"id":"anno_...","type":"rect","x":0.28,"y":0.48,"w":0.57,"h":0.31,"color":"#cb604e"}],
  "referenceIds": [],
  "constraints": {"preserveOutsideSelection":true},
  "output": {"ratio":"auto","count":1},
  "createdAt": 0
}
```

`operation`: `image.generate`, `image.edit`, `text.generate`, `diagram`, `layout`. 自动模式目前是本地确定性规则，不是 LLM 分类。`sourceId` 优先明确选择；`context` 只包含当前选中和显式引用及其分组成员。当前 `assetId` 暂用对象 ID；后端接入后使用独立资产 ID 和受控上传接口。

`constraints.preserveOutsideSelection` 是意图约束，不代表生成模型保证像素级一致性。需要精确保持时，考虑独立的蒙版合成策略并通过像素差测试验收；不以视觉近似宣称精确。

## Visual Instructions
- `visual.js` 生成 0–1 坐标、示例 0–999 bbox、内部 mask 和 markup。内部 mask：区域内白色不透明，区域外透明。实际供应商的 alpha 极性、RGB/PNG、尺寸、参考图顺序等均由适配器转换。
- Markup 为透明背景矢量笔划栅格化后的 PNG。未支持原生标注的模型可在显式允许时尝试合成带标注参考图，但要在 UI 中标明“视觉引导（非精确选区）”。箭头、点选不保证目标对象完整轮廓；必要时提示改用框选/蒙版。
- `box999` 仅为转换示意；Seedream 具体模型的坐标语法及范围需重新核对官方文档，不把 0–999 示例当成普适规范。
- 选区导出尺寸与原始图片一致，实际 provider 传输如需缩放需同时缩放图像和蒙版。任何转换都不能丢失原始 annotation。

## 计划中的正式适配器接口

```ts
interface ModelCapability {
  operation: 'image.generate' | 'image.edit' | 'text.generate' | 'video.generate' | 'diagram' | 'layout';
  inputMode: 'text' | 'reference' | 'mask' | 'markup' | 'point' | 'bbox';
  support: 'native' | 'fallback' | 'unsupported' | 'unknown';
  verification: 'documented' | 'live-tested' | 'unverified';
  limits?: Record<string, unknown>;
}
interface ProviderAdapter {
  id: string;
  listModels(): Promise<ModelDescriptor[]>;
  validate(request: CanonicalRequest): Promise<ValidationResult>;
  execute(request: CanonicalRequest, context: ExecutionContext): Promise<CanonicalResult>;
  cancel?(providerJobId: string): Promise<void>;
}
```

接口为后续后端设计目标，当前 `providers.js` 提供最小 request builder、MODELS、`executeRequest` 和 `mockProvider`。

## 建议 API 边界（待开发，不是现有端点）
- `GET /api/models`: 已连接模型、能力与限制，不返回 Key。
- `POST /api/assets`: 上传图片，返回 assetId 和像素尺寸。
- `POST /api/jobs`: 接受 canonical request，服务器做 schema/能力/预算验证，返回 jobId。
- `GET /api/jobs/:id` 与 SSE：状态与真实执行事件。
- `POST /api/jobs/:id/cancel`: 取消本地消费，必要时调用供应商取消能力；明确远端任务可能已经收费。
- `GET /api/assets/:id`: 经权限验证提供结果，不暴露供应商临时带密钥 URL。

输出统一为 assets[], objectOperations[], providerJobId?, status, elapsedMs, billing{estimated?,actual?,currency?,source?}, warnings[], errors[]。实际价格未知则显示“未知”，不得用估算冒充账单。模型返回 URL 应通过受控下载、文件类型/大小检查、网络范围限制和超时。

## 接入顺序
1. Mock：必须保留（不耗费模型额度）。
2. OpenAI Images 或用户有余额的低成本供应商：选一个真实文生图/图生图/局部编辑适配器先跑通；再接入不同编辑机制的一家，例如火山方舟 Seedream。具体 model id 和功能按官方文档与账户验证，不在源码预设未核实的版本号。
3. 备选 DashScope、Google：按成本、权限和模型特性加入；视频 Seedance 后续。不要用网页会话 Cookie、浏览器逆向接口或订阅登录来替代官方 API。

## 兼容与测试
- 合约测试：相同内部请求映射为各 provider 的正确数据类型/参数、mask polarity、图像分辨率、async job 状态及错误；不用花钱。
- 实测：用户明确同意预算和使用哪个 Key 后，每个 provider 最多先调用少量测试；建立输入、请求、输出、耗时、费用、结果差异报告。
- 缺少 Key 或权限时以待接入/受阻标记，使用 mock fixture 继续开发，不得报告真实生成通过。
