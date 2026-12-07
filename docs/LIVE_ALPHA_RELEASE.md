# Alpha 真实编辑验收

2026 年 12 月 7 日，Chrome 158 在本机工作台执行四次真实图生图。用 Seedream 4.0 编辑产品图、UI 和人物，再以 5.0 Flash 对同一人物、同一组选区和参考图执行对照。每次输出在工作台经过 Pixel Lock 合成，保留原尺寸并写为独立版本。

| 案例 | 输出尺寸 | 变化像素 | 保护像素 | 保护区变化 | 应用耗时 | 证据 |
| --- | --- | ---: | ---: | ---: | ---: | --- |
| 产品图 · Seedream 4.0 | 2048×2048 | 54,945 | 4,139,344 | 0 | 13.72 秒 | [对照](screenshots/live-alpha-product-seedream4.png) · [请求记录](evidence/alpha-release/product-seedream4.json) |
| UI · Seedream 4.0 | 1280×720 | 16,384 | 905,216 | 0 | 14.77 秒 | [对照](screenshots/live-alpha-ui-seedream4.png) · [请求记录](evidence/alpha-release/ui-seedream4.json) |
| 人物 · Seedream 4.0 | 2048×1152 | 30,239 | 2,328,957 | 0 | 36.19 秒 | [对照](screenshots/live-alpha-person-seedream4.png) · [请求记录](evidence/alpha-release/person-seedream4.json) |
| 人物 · Seedream 5.0 Flash | 2048×1152 | 30,213 | 2,328,957 | 0 | 12.96 秒 | [对照](screenshots/live-alpha-person-flash.png) · [请求记录](evidence/alpha-release/person-flash.json) |

- 产品图使用此前真实生成的白釉杯。自由圈选右侧杯把，另外保护孔内背景。结果呈墨绿亮釉，白色杯身、杯口和孔内背景保留。
- UI 使用本工程为验收设计的页面样片。「确认交付」按钮从荧绿改为珊瑚橙。黑字和其他组件的保护区域保持一致。文字的矩形保护框同时保留了框内的绿色底色，在按钮中央可见。
- 人物使用此前真实生成的虚构角色。肩甲引用暗铜色色卡，前臂护板引用深青蓝色色卡。两个型号都更改了两处配饰。Flash 的铜色更鲜明，4.0 的肩甲变化较弱。脸、手、画中道具和环境均在保护区。本次每型号只有一个对照结果。 [双区域选区截图](screenshots/live-alpha-person-selection.png)

另用无凭据的本机 Chrome 实例复验归档。重新导入四份输入项目，从应用下载 Mask，再用浏览器分别解码源 PNG、结果 PNG 和 Mask 并比较 RGBA。四例的数据与上表一致，全程零模型调用。复验脚本使用 `ZENO_RELEASE_ACCEPTANCE=verify-archived`。输入、输出项目备份、原尺寸结果 PNG 和 Mask 位于本机 `local-data/live-alpha-release/<case>/`。仓库随附截图、模型请求 ID、区域绑定和像素指标。

本轮在已有七次 Seedream 4.0 真实调用的账本上执行。用户授权三次 4.0 免费额度和一次 Flash，Flash 预算上限 ¥0.12。网关实际完成了这四次调用。API 记录按量价，实际扣费字段为空，方舟免费额度抵扣和最终结算以账户账单为准。 [火山方舟公开定价](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh&redirect=1)
