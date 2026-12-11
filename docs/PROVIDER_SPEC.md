# Model Gateway / Provider Adapter 协议

## 1.0.0-rc.1 增量

请求继续使用 v1。新增 `video.generate`，一张首帧放在 `referenceIds`，上下文仅含该图，sourceId 为空且无标注。结果使用 `type:video` 和原 result 路径。本地等待上限 15 分钟。服务端按[官方视频教程](https://docs.volcengine.com/docs/ark/video-generation-tutorial?lang=zh)提交并轮询，下载主机受限，下载不携带 API Key。创作侧只保存任务摘要，视频文件进入媒体库。多方案使用多个独立 v1 请求，每个 count 保持 1。项目任务可选 batchId 和 candidate，不参与授权。旧版无这些字段的任务保持可读。

新增受管渠道模板及迁移见[模型中心](release/1.0/models.md)。兼容图像、语言、视觉和视频能力必须明确绑定。兼容端点只接受公网 HTTPS，模型目录不能证明编辑能力。

## Canonical request v1

画布的普通 Seedream 局部编辑可附加一张由源图和有效蒙版生成的视觉引导图。图 1 是干净底图，随后是用户参考，最后是引导图。引导图按普通 v1 图片及文字上下文上传，区域绑定编号沿用用户引用顺序。参考图名额不足或加入说明会超出请求上限时沿用坐标提示。可选的 `selectionGuidance: {version: 1, guideId?}` 仅保存在项目任务里，以便恢复相同的预览和回写逻辑。旧任务缺少此字段时仍使用原合成规则。

开启选区引导的普通编辑先检查源图与模型返回在有效蒙版边缘是否存在连贯的高差异断线。检测到冲突时，项目任务保存 `boundaryConflict`，供应商原件仍可从原任务读取，画布不发布合成图。对可通过检查的结果，仅在编辑侧弱化轻微色差。若锁定区域有一致的曝光偏移，同时编辑区存在显著的局部变化，画布保留与原图相符的背景，合入新主体。最终 PNG 的保护像素逐个核验。扩画使用原有草图及接缝处理。

扩画编辑在整幅图上接收草图。新增区域、原图上的笔迹附近及闭合轮廓内部属于编辑范围。自动生成的草图蒙版在本地任务记录中保存为带 `outpaintSketchMask` 的画笔和套索标注。发给供应商的位置提示使用这些标注的合并边界框，原生蒙版及本地合成使用精确路径。

直接生成扩画时，项目任务的 `outpaintSourceId` 指向用户选中的图片，`outpaintSettings` 保存方向、幅度和输入文字。成品的来源连线使用用户选中的图片。扩画底图以 `outpaintInput` 标记归档，任务的 `sourceId` 仍指向这张同尺寸底图，供像素保护、结果取回和编辑对照使用。成品的 `outpaintInputId` 标识本轮像素坐标系，避免把同尺寸但扩向不同侧的结果合并。新增字段只存于项目，供应商请求仍使用 v1 协议。历史项目按原记录打开，原有底图及连线无需迁移。

来自画布对象的草图保存在可选的 `canvasGuide` 快照中。`coordinateSpace: "image"` 的路径按整幅扩画图归一化。旧记录缺少坐标系时继续使用新增区域坐标；缺少 `canvasGuide` 时直接使用记录的底图。旧版纯灰扩展区在合入画布笔迹时使用接缝颜色打底。

修订带有草图的历史任务时，分支将当时的全部笔迹保存到 `outpaintSketchPaths`。移动分支后，草图仍按底图像素对齐。可选的 `outpaintGuideHistory` 记录原条带的矩形、原笔迹数、草图发送方式和旧版灰底处理方式。早期使用条带坐标的笔迹会转换为整图坐标，`clipCount` 记录仍按原条带裁剪的前几条路径。当前编辑范围始终取自分支的 `annotations`。删除原条带蒙版后，草图可以继续定位其他编辑区，删除全部编辑区会阻止提交。每次新任务按当前模型能力重新生成所需的草图参考图 ID。

新扩画草图可设置 `canvasGuide.separate: true`。Seedream 4.0 和 5.0 Flash 的编辑请求会先发送干净的底图，随后按原有顺序发送用户参考图，最后发送同画幅、同缩放和留边的定位草图 PNG。客户端把草图作为普通图片追加到 `referenceIds` 和 `context`，并在 `context` 中增加文字说明，写明草图的图号、主体位置和重绘要求。已有区域绑定的图片编号保持原值。任务记录使用 `outpaintGuideReference` 保存这张参考图的 ID，上传时根据快照生成 PNG。网关沿用现有 v1 字段和数量校验，收到的素材顺序与编号一致。

单列草图需要一个可用参考图名额、两个上下文名额以及足够的提示长度和请求体空间。空间不足、其他模型或缺少上述标记的旧任务，继续把草图合入第一张输入图。仅输入文字或自动延展时，第一张图使用扩画底图。

新版 Seedream 4.0 的纯条带扩画结果在回写前会核对原图特征与供应商返回的实际取景。有充分匹配时才重新映射新增区域；已有历史底图沿用其原有坐标。对于纯色海报背景中的单个几何引导，客户端可在辨认出独立主体后按比例放回草图内。两种处理均在保护蒙版合成和最终 PNG 像素校验之前完成。

图像检查器中的「校正主体位置」读取原任务的 `/api/jobs/:id/result`。用户手动选择的像素范围和目标位置保存在本地 `image.position` 记录的 `outpaintPlacement` 中。该操作产生可撤销的新版本，不向模型网关提交新生成任务。历史项目和网关 v1 继续兼容。

```json
{
  "version": 1,
  "id": "req_unique",
  "operation": "image.edit",
  "model": "seedream",
  "prompt": "更换沙发布艺",
  "context": [{"id":"source","kind":"image","title":"原始设计","assetId":"source","pixelWidth":960,"pixelHeight":660}],
  "sourceId": "source",
  "annotations": [{"id":"anno_demo","type":"rect","role":"edit","x":0.2,"y":0.4,"w":0.5,"h":0.2,"intent":"浅色布面","referenceIds":[]}],
  "referenceIds": [],
  "creativeContext": "保留室内材质与光照比例",
  "constraints": {"preserveOutsideSelection":true},
  "output": {"ratio":"auto","count":1},
  "createdAt": 0
}
```

当前操作包括 `image.generate`、`image.edit`、`text.generate`、`diagram`、`layout`。本地合并操作以 `image.merge` 记录。上下文来自当前明确目标、固定引用、选区绑定引用和选择的分组。图片的 `assetId` 为文档侧引用标识。通过网关上传后，传输资产标识为 PNG 内容哈希。

v1 新增的可选字段有 `role`、`intent`、`referenceIds` 与 `creativeContext`。旧标注默认用于编辑。引入后端传输层字段 `imageAssets`、`maskAsset`、`transportSize`、`bindings`、`approved`，前者保持画布协议，后者随服务请求发送并在服务器验证。旧项目继续以本地工作台格式导入。后端读取密钥，公开注册信息仅包括模式、能力、状态与预算数据。

## 本机 API

| 端点 | 功能 |
| --- | --- |
| `GET /api/models` | 模型、账户配置状态、能力、剩余保留次数 |
| `POST /api/assets` | 上传原始 PNG 请求体。16 MiB，临时保留 10 分钟 |
| `POST /api/jobs` | 同源 JSON，接受已授权的规范请求，返回任务状态 |
| `GET /api/jobs/:id` | 查询任务、计费预留和结果类型 |
| `POST /api/jobs/:id/cancel` | 停止本地等待，供应商执行可能继续 |
| `GET /api/jobs/:id/result` | 已完成图片响应，受回环同源边界约束 |

任务状态为 `running`、`success`、`cancelled`、`error`。服务在外部调用前保存请求签名、ID 与预算预留。同 ID 同内容返回已有单据。同 ID 内容变化返回冲突。单进程串行扣取预算；网关重启将旧的运行任务标为执行状态未知，同时保留已完成结果。浏览器记录待执行单据及编辑映射，以便刷新后继续等待或查询原任务，不产生第二次请求。超时上限为 150 秒。远端结果以私有本机文件保存。网关不主动跟随供应商 URL 或重定向。供应商账号与权限错误映射为可读状态，密钥和供应商错误体留在网关边界内。

`GET /api/models` 的 `ready` 表示配置就绪，`remaining` 表示当前可提交次数。可选的 `ZENO_MODEL_CALL_LIMITS` 以现有任务记录的 `model` 字段计算各模型余额，`remaining` 取全局和分模型余量的最小值。此配置沿用 v1 请求和现有任务账本。未配置时仍使用全局额度和可选的 `ZENO_ONLY_MODEL`。

Alpha.3 浏览器发送的 v1 请求增加可选的 `planVersion: 1`。统一编译阶段生成传输尺寸、源图坐标映射和区域绑定。绑定的 `intent` 保留作者文本，`referenceSlots` 表示源图之后以 1 开始编号的图片位置，例如 `[2]` 指第一张参考图。预览和供应商提示使用相同编译逻辑。发送前拒绝区域、上下文、传输字节上限和冲突范围。网关重新计算并核对尺寸、区域及绑定。无 `planVersion` 的历史 v1 请求保留旧转换规则供档案重放。

在任何外部提交前，浏览器持久化规范请求和坐标映射。响应中断后，界面使用本地 `unknown` 状态表示无法确认。同一指令优先查询原请求 ID，避免在结果未知时再次提交。供应商成功终态、取消及明确拒绝仍使用既有网关状态。

Alpha.4 的网关可在本机启动时注册额外适配器。每个适配器提供公开模型声明、服务端配置、`encode` 和 `decode`。浏览器按网关注册信息发现已启用模型。适配器复用统一请求校验、预算预留、提交、查询、取消和幂等。新增替身采用独立响应结构，验证了从注册到结构化节点完成、保存和重开。既有真实供应商的历史协议与离线重放保持兼容。

画布的 `ready` 状态表示网关结果或本地合并已校验、已保存在项目、等待画布或版本容量。恢复和放置使用原任务，浏览器不会为已缓存结果重新提交。后端仍使用既有任务状态和接口。

## Alpha.5 多渠道增量

`request.model` 继续使用 v1 绑定 ID。新增动态 ID 从服务端目录解析受信任的 `profileId`。`planVersion: 1`、`routeRevision` 和 `grantId` 为管理渠道的必要传输字段。网关重算能力、素材顺序及编辑计划。网页创作请求经 `X-Zeno-Session` 验证并固定为 `create` 用途。只有固定样例批次接口可以构建 `test` 请求。旧静态 ID 保留环境变量和 `approved` 兼容路径。

| 路径 | 方法与用途 |
|---|---|
| `/api/admin/status` | GET 脱敏库状态与运行证据来源 |
| `/api/admin/init`、`unlock`、`lock` | POST 创建、解锁或撤销会话 |
| `/api/admin/catalog` | GET 当前配置修订、官方模板、渠道、模型、授权余额和最近批次 |
| `/api/admin/channels`、`/api/admin/channels/:id` | POST、PATCH、DELETE，带 `If-Match`。凭据单次提交使用 `keep`、`replace` 或 `clear` |
| `/api/admin/channels/:id/probe`、`models` | POST 已保存的渠道修订和目录修订。OpenAI 只读 `GET /v1/models`，方舟本机校验 |
| `/api/admin/default` | PUT 带修订设置后续新项目的默认绑定 |
| `/api/admin/grants`、`/api/admin/grants/:id/revoke` | GET 余额，POST 带修订签发或撤销 |
| `/api/admin/runs`、`/api/admin/runs/:id`、`/api/admin/runs/:id/stop` | POST 固定样例计划，GET 查询原批次，POST 停止 |
| `/api/admin/usage` | GET 按用途、渠道、模型和状态分页查询已准入任务 |

Alpha.6 延续 Canonical v1。浏览器按点击时的请求计划检查最新的绑定、路由修订和授权引用。内容、目标或授权发生变化时终止此次执行，用户可以核对保留的草稿后重新提交。网关仍独立完成最终准入。

`GET /api/admin/runs?offset=0` 分页返回 `{offset,total,runs}`。目录原有 `runs` 仍表示最新 30 批，`runTotal` 提供批次数量。用量和批次按创建时间倒序，同一毫秒使用本机持久化顺序；旧账本缺少该字段时按 ID 稳定排序。目录的 `models[].recentChecks` 按当前路由修订和样例操作展示最近的终态，计算时包含全部账本。旧网关文件可直接读取。

## RC.2 手动画布调用

在认证会话中通过 `PUT /api/admin/canvas-access` 提交 `{bindingId,routeRevision,enabled}` 和当前目录的 `If-Match`。首次启用时由网关生成当前绑定的 `canvasAccess` 修订引用。手动画布请求携带 `planVersion: 1`、`routeRevision` 和此引用，签发额度的请求继续携带 `grantId`。两种引用互斥。网关核对绑定、配置修订、显式输入、会话与运维限额，账本在外发前写入。手动记录的 `billing.source` 为 `provider-billing`，本机预留和实际费用为 `null`。

签发创作额度时收回相应绑定的手动权限。旧额度、固定样例、项目格式和历史账本可直接使用。换 Key、端点和影响路由的绑定配置会收回手动权限。普通保存及旧库迁移默认关闭手动权限。多方案交互继续使用已有额度。

Alpha.7 增加目录字段 `activeRuns`，包含所有在途批次，独立于历史分页。新批次在持久化时保存 `channelId` 与 `channelLabel`，旧批次由现有授权和渠道信息补充展示。提交计划及项目 v1 格式沿用原协议。按 ID 查询进入同一网关队列，可读取已排队的启动写入。网关未找到该批次时返回 HTTP 404 和 `run_not_found`。启动结果未知时，网页按原 ID 查询并在失联期间重试查询。已确认终态的批次会刷新授权余额和历史。

创作和测试共用一次准入队列。由服务器从授权计算整数微元，先写原账本再外呼。请求 ID 对同一内容幂等，内容变化返回 409。失败、取消、重启状态未知均保留预留。HTTP 4xx 表示明确拒绝，未知的 5xx 与断连继续查原 ID。项目备份只包含非敏感的 `request.target` 摘要及原创作历史，导入不导入网关配置。

## 参数转换

- 原有内部蒙版用不透明区域标明编辑区。GPT Image 转为编辑区透明的 PNG，并保证尺寸与第一张输入相同。首张图为目标，其余图像为明确指定的参考。固定传输尺寸用比例居中算法映射。本地合成以原始选区为准。
- Seedream 5.0 Flash 使用 `图1<point>…</point>` 或 `图1<bbox>…</bbox>`，由传输图像坐标换算到 0–999。自由圈选和笔划转换为边框引导，最终仍以逐像素本地蒙版合成和验证。Seedream 接口的固定尺寸和响应编码在服务侧转换。 [官方坐标标签](https://docs.volcengine.com/docs/ark/seedream-5-0-pro-editing-guide?lang=zh) · [官方图像 API](https://docs.volcengine.com/docs/ark/image-generation-api?lang=en)
- Seedream 4.0 注册为 `seedream-4`，保持已有 `seedream` 的 Flash 含义。4.0 以图生图配合自然语言区域提示，显式关闭组图。Pixel Lock 使用与 Flash 相同的本地蒙版和最终 PNG 验证。 [官方图像 API](https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh)
- 文本模型返回限定为文本、矩形和椭圆的结构化节点。网关再次验证类型和长度，画布将有效节点一次写入分组。
- 严格像素验证适用合成完成并再次解码的最终 PNG。模型拟合程度、局部视觉一致性与边界质量由真实案例验证。

`billing.actual` 缺失或为 `null` 时界面显示实际费用未知。`billing.estimated` 表示公开单图价格或操作者设置的预留。即使失败、取消或超时，成本状态和供应商是否已开始执行仍可能未知。详见 [模型与预算配置](DEPLOYMENT.md)。


## 1.1 持久化

模型调用的 v1 路径和负载沿用原协议。生产网关从 SQLite 读取任务与授权账本，输入图片和蒙版随准入提交，输出原件与成功终态一起提交。重启后按原请求 ID 查询的语义不变。旧文件在首次打开时迁入工作空间。

1.1.0-rc.2 在已解锁的创作绑定描述中增加可选的 `candidateLimits`。同一 `grantId` 共用剩余次数 `grantCalls` 和本币整数微元 `grantMicros`；同一 `profileId` 受有效剩余次数 `profileCalls` 约束，整批还受 `gatewayCalls` 约束。无上限的次数字段省略，零表示用尽。画布在选择方案和确认提交时分别检查整批预算，网关仍在每次准入时核对实时账本。旧客户端可忽略此字段，已有项目和授权数据可直接读取。

本机同源的 `/api/workspace/` 提供项目列表、活动项目、修订、迁移、素材、生成原件索引、校验、快照和目录切换。变更请求校验 Origin，服务校验 Host 及监听端口。浏览器记录响应的工作空间标识，切换工作空间后旧页面请求返回 409。路径、数据格式与回滚方法见[工作空间规范](WORKSPACE.md)。
