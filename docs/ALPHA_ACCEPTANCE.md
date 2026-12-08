# Zeno Canvas Alpha 里程碑验收

0.2.0-alpha.2 是可供试用和独立评审的本机 Alpha 基线。验收覆盖 M1–M5。外部用户试用、方舟最终结算和 OpenAI 账户实跑尚未验证。

| 里程碑 | 结果 | 验收证据 |
| --- | --- | --- |
| M1 Foundation | 本地工作台、独立源码与 Git、品牌、多项目恢复通过 | Chrome 两种桌面尺寸、资产导入、Mask 下载、项目备份和还原。[设计对照](DESIGN.md) |
| M2 AI Native Canvas | Seedream 4.0 的真实文生图和局部编辑、5.0 Flash 的局部编辑已验证 | 真实供应商请求 ID、应用耗时和输出记录。[首轮](LIVE_SEEDREAM_4.md) · [最新案例](LIVE_ALPHA_RELEASE.md) |
| M3 Precision Canvas | 多区域、双参考绑定、保护蒙版和编辑对照通过真实模型闭环 | 同一人物素材在两个型号上各验证 2,328,957 个保护像素零变化。跨供应商仍待实测。[人物对照](LIVE_ALPHA_RELEASE.md) |
| M4 Evolution Canvas | Seedream 4.0 通过两轮连续编辑、另建一条分支、局部合并和项目重开 | 3,804 个完全覆盖像素与供体一致，629,570 个保护像素与底图一致。刷新后保留两方来源。[真实多轮验收](LIVE_SEEDREAM_EVOLUTION.md) |
| M5 Alpha | 工程集成、代表性真实案例、Chrome 回归、百图操作实测和本地交付已完成 | [真实案例](LIVE_ALPHA_RELEASE.md) · [游戏画面录像说明](LIVE_GAME_PROP.md) · [验收报告](TEST_REPORT.md) |

## 真实创作案例验收表

| 场景 | 验收行为 | 当前证据 |
| --- | --- | --- |
| 产品图 | 将白釉杯把改为墨绿亮釉，保持杯身、杯口和孔内背景 | Seedream 4.0 已完成，4,139,344 个保护像素一致。[产品图](screenshots/live-alpha-product-seedream4.png) |
| UI 设计稿 | 将选定按钮改为珊瑚橙并保护文字及其他组件 | Seedream 4.0 已完成，905,216 个保护像素一致。矩形保护框保留了标签周围的一小块绿色。[UI 对照](screenshots/live-alpha-ui-seedream4.png) |
| 人物图片 | 分别修改肩甲和前臂护板，保护人脸、手和背景 | Seedream 4.0、5.0 Flash 均完成。Flash 的铜色肩甲更明显。[双模型对照](LIVE_ALPHA_RELEASE.md) |
| 游戏人物道具 | 从空白项目生成画面，替换手持道具并保护脸部和环境 | Seedream 4.0 已完成，保留全过程录像和像素对照。[验收记录](LIVE_GAME_PROP.md) |
| 场景 | 改动选中的家具或物体，保护环境 | Seedream 4.0 已改动沙发布艺并保持保护区。[结果与局限](LIVE_SEEDREAM_4.md) |
| 连续创作 | 使用上一步输出继续，保留选区、引用和已确认的创作上下文 | 左侧抱枕通过两轮真实编辑，右侧从原始版本独立分支。[真实多轮验收](LIVE_SEEDREAM_EVOLUTION.md) |
| 跨版本合并 | 同源分支的用户选区局部合成，验证保护区与来源追溯 | 已合入真实右侧分支并验证像素与来源。[合并对照](screenshots/live-evolution-merge-inspector.png) |

每个真实案例归档日期、模型 ID、供应商请求 ID、用户指令、源图与参考、选区与保护区、结果、运行时间、费用可用性、检查截图和结论。项目备份保留操作和版本。供应商侧费用不可用时记录未知。

## 后续研发

1. 用实际案例量化 Seedream 坐标引导与 GPT Image 原生蒙版在选区内的表现。
2. 针对跨版本错位建立显式配准和合并冲突预览，再扩展跨尺寸可合并的范围。
3. 延续百图计时，测量高像素素材与长版本链下的内存和帧延迟。
4. 验证细小前景的精确保护，尤其是按钮文字的抗锯齿边缘和背景色分离。
