# 模型中心与出站边界

## 首次配置

1. 打开「模型」，创建或解锁本机凭据库，口令至少 12 个字符。请选择服务商的正式 API。
2. 官方渠道使用固定主机。OpenAI Compatible 需要填写受信任的 HTTPS 基础地址，如 `https://api.example.com/v1`。仅填写基础地址，Key 单独填写。保存后可只读拉取 `/models`，会向该主机发送 Key。
3. 输入或从目录选择上游型号，并按服务商文档绑定能力。兼容渠道同一型号可分别绑定多种能力。仅凭目录响应无法证明模型可以生成、理解或编辑图像，所有新绑定初始均为 unknown。官方模板外的未知型号仍为停用候选。
4. 图像模型配置默认比例，文本设置最大输出 tokens，渠道并发数可选 1–8，默认为 2。指令栏「多方案」每批 2–4 次，同渠道串行，最多并行两个渠道。多个标签与测试共用渠道限额。满载时网关返回 429，本次不扣预留。管理员可在「额度与测试」设置累计次数、分模型次数、预留和到期时间。
5. 先选择“固定样例测试”，核对主机、操作、图片和本机预留。实际供应商可能收费。创作另行授权。兼容渠道用美元记账，须自行核实价格及汇率。账本中的预留无法限制外部供应商实际账单。

| 模板 | 发送内容与前提 |
| --- | --- |
| 兼容图像生成 | `/images/generations`，纯文本，要求单张 Base64 PNG 或 JPEG |
| 兼容图像编辑 | `/images/edits`，multipart 的 `image[]`、透明蒙版与最多三张参考，须符合传输尺寸。强制本机锁区合成，原图保持不变 |
| 兼容语言、视觉理解 | `/chat/completions`，非流式文本。视觉理解须显式引用 1–3 张图片，返回可编辑文本卡片。服务须支持 `max_tokens` |
| Seedance 2.5 | 火山方舟受管渠道，`doubao-seedance-2-5-260628`。一张首帧，5 秒、720p、自动比例、无声。15 分钟本地等待上限，远端任务可能继续计费。仅回收允许域名上的限长 MP4 文件 |

接口参考 [OpenAI 图像指南](https://developers.openai.com/api/docs/guides/image-generation) 与 [Chat Completions](https://developers.openai.com/api/reference/resources/chat/subresources/completions/methods/create)。各兼容服务支持范围独立，HTTP 成功不代表具备其他能力。兼容图像渠道只接受内联 Base64 结果，不下载响应中提供的任意 URL。

## 迁移与审计

继续使用加密库 v1、项目与请求 v1。新增渠道可选 `endpoint`、`concurrency`，模型可选 `defaultRatio`、`maxTokens`。旧渠道沿用固定主机，旧默认值为自动比例和 1600 个结构化输出 tokens。变更端点须清除或重新输入 Key，变更端点、凭据、模型启停或模型默认参数会撤销受影响的授权。项目备份不包含 Key 和授权。回滚前请停服备份整个私有数据目录，使用升级前的凭据库和匹配的软件版本，避免旧版读取新增模板。切勿以恢复旧账本的方式重用已消耗的授权。

新增操作 `video.generate` 使用唯一的 `referenceIds` 首帧，`sourceId` 为空，选区为空，轮询和取消仍走原任务 ID。成功任务 `result.type` 为 `video`，结果端点返回 `video/mp4`。本机账本保留供应商任务 ID，签名下载地址不会写入记录。

公网 HTTPS 出站仅允许默认 443 端口与有公开 IPv4 解析的域名，逐连接固定解析地址并验证 TLS 主机，拒绝重定向。IPv6-only、内网、自签名证书、需要代理、端点带查询参数、URL 嵌入凭据的服务不支持。只应使用可信渠道，兼容服务会接收指定的指令和素材。

## 复验

`node --test tests/model-center.test.mjs` 覆盖公网过滤、端点与授权版本绑定、并发拒绝不扣次、视觉和蒙版映射、Seedance 模拟任务与 MP4 取回。`python tests/browser_model_center.py` 复用 Playwright、Chrome 和隔离样例服务，在 1440×900 和 1280×720 下实际操作兼容渠道并保存截图。可设置 `CHROMIUM_PATH` 和 `ZENO_MH01_OUTPUT`。本次测试均为本机替身。真实外呼、账号权限、价格和视频质量均未验证。
