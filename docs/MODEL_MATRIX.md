# 模型能力矩阵

更新于 2026 年 12 月 8 日。表中的真实证据来自历史 Alpha 案例。MH-01 新建渠道及授权仅用本地 fixture 验收。新渠道的账号资格、可用额度、真实操作及费用均待账户实测。

| 模型 | 文生图 | 参考生图 / 局部编辑 | 区域控制 | Alpha 验证 |
| --- | --- | --- | --- | --- |
| Canvas Mock | 本地确定性示例 | 本地颜色处理 | 本地选区和严格像素保护 | Chrome 实测。免费测试替身 |
| Seedream 4.0 `doubao-seedream-4-0-20260415` | 真实接口通过 | 图生图、显式绑定和历史分支通过 | 文本位置提示和系统蒙版合成 | 十次真实请求成功。[首轮](LIVE_SEEDREAM_4.md) · [多轮](LIVE_SEEDREAM_EVOLUTION.md) · [最新案例](LIVE_ALPHA_RELEASE.md) |
| Seedream 5.0 Flash `doubao-seedream-5-0-flash-260915` | 官方接口与测试网关，真实文生图待测 | 双参考图与双区域编辑通过一次真实调用 | 原生坐标标签和系统蒙版合成，原生逐像素蒙版未确认 | 人物两处配饰改变，保护区零变化。[最新案例](LIVE_ALPHA_RELEASE.md) |
| GPT Image 2.6 Flare `gpt-image-2.6-flare` | 官方接口 | 参考图输入 | 原生蒙版提供语义引导，系统合成验证像素保护 | 合约和本地测试响应。真实模型候选 |
| `gpt-5.4-mini-2026-03-17` | — | — | 结构化文本、矩形和椭圆节点，可编辑分组 | 合约和本地测试响应。真实模型候选 |

- Seedream 5.0 Flash 使用单输出 Base64、固定尺寸和图生图参数。报价为输出 ¥0.12/张，输入图不单独计价。4.5 已被列入下线公告。 [交互编辑指南](https://docs.volcengine.com/docs/ark/seedream-5-0-pro-editing-guide?lang=zh) · [图像生成接口](https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh) · [公开价格](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh) · [模型迁移公告](https://docs.volcengine.com/docs/ark/model-deprecation-notice?lang=en)
- Seedream 4.0 使用相同的图像生成端点，显式关闭组图。编辑经由源图和自然语言区域指令，本地合成负责验证保护像素。按量价 ¥0.20/张，输入图免费。试用额度由方舟账号抵扣。 [模型列表](https://docs.volcengine.com/docs/ark/model-list?lang=zh) · [图像生成接口](https://docs.volcengine.com/docs/ark/image-generation-api?lang=zh) · [公开价格](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh&redirect=1)
- Flare 原生蒙版透明区域指示编辑范围。使用 PNG、单图、低质量和低复杂度，允许 1:1、16:9、9:16。图片输出的公开价为 $30/百万图像 token，输入图像 $8/百万图像 token，文本输入 $5/百万 token。图像模型权限可能要求组织验证。GPT Image 1.5 已于 2026 年 12 月 1 日退役。 [Flare 模型](https://developers.openai.com/api/docs/models/gpt-image-2.6-flare) · [图像 API 指南](https://developers.openai.com/api/docs/guides/image-generation) · [GPT Image 1.5 状态](https://developers.openai.com/api/docs/models/gpt-image-1.5)
- GPT-5.4 mini 使用 Responses API 的严格 JSON Schema。公开价格为文本输入 $0.75/百万 token，输出 $4.50/百万 token。免费 API 档位未开放该模型。 [GPT-5.4 mini](https://developers.openai.com/api/docs/models/gpt-5.4-mini)
- 本地工作台最多让每次外部图像请求附带三张参考图。执行局部编辑时，源图排在第一张。固定比例由客户端计算，网关验证尺寸。用户图像以 PNG 传输，Seedream 结果允许 PNG 或 JPEG。严格合成的最终文件为原图像素尺寸的 PNG。
- MH-01 允许多条方舟或 OpenAI 官方渠道，每个渠道可以绑定多个已核实的上游型号。目录主动拉取只验证读取。陌生型号保留为候选，模板升级前不开放调用。固定样例报告分别记录连接、文生图、编辑与结构输出的证据来源。编辑样例需经 Chromium 的本机像素检查。 [方舟型号与入参](https://docs.volcengine.com/docs/ark/image-generation-tutorial?lang=en) · [OpenAI 只读目录](https://developers.openai.com/api/reference/resources/models/methods/list)
