# 视觉与交互复审 · 72 → 80

[原始酒店工作台 1586×992](../../docs/design/workbench-reference.png)和[界面标准 886×438](../../docs/design/interface-standards.png)可读，[指纹](evidence/audit.json)已记录。品牌[符号](../../assets/zeno-symbol.svg)和[深色组合标](../../assets/zeno-lockup-dark.svg)可查。仓库仍缺最早标注版编辑器原图及完整状态移交材料。[实现说明](../../docs/DESIGN.md)只用于理解取舍，不能补齐原稿。因此无法签署全状态设计还原度验收。

以下均为本轮 Chrome 实拍。画面的设计比较与任务链数据分别取证，局部编辑替身灰块不用于评价模型画质。

## 工作台的空间层级

![1280×720 的实际工作台](evidence/screens/alpha-workbench-1280.png)

[1440×900 原图](evidence/screens/alpha-workbench.png) · [空画布](evidence/screens/empty-canvas.png) · [配置说明](evidence/screens/model-setup.png)。酒店稿以密集分区、常驻右栏和双层导航呈现多个制作阶段。候选保留深色点阵、左侧工具、绿色焦点与底部指令，减少常驻功能。没有堆叠卖点、发光装饰或空的协作入口。示例中的卡片承载真实对象，可编辑。窄屏中底部指令框约 624×185，约占屏高四分之一，作品仍位于视觉中心。空项目增加导入和可关闭提示，模型页明确需要操作本机终端。示例画风、细线符号、字标和酒店稿存在差异，不能以界面克制推导逐像素还原。

## 历史与定位

![真实双分支重开后选择合并版本](evidence/screens/live-evolution-history.png)

与[原 G1 同项目](../G1-alpha/evidence/screens/live-evolution-history.png)相比，39% 总览中当前 V4 与浮条已避开右侧工作台，底图和合入来源可读。[32 轮长链](evidence/screens/long-history.png)顶部 V32 高亮，解决连续同名条目的定位问题。画面标签随缩放变得很小，来源说明仍靠“合并版本”这种重名标题。合并选择框宜复用 V 编号和缩略图，供体较多时给出局部预览。局部放大和旁图裁切是可以接受的取舍。

## 检查和修订

![真实按钮 1∶1 关闭差异叠加](evidence/screens/ui-inspector-original-size.png)

[杯图对照](evidence/screens/product-seedream4-inspect.png) · [蒙版预览](evidence/screens/alpha-effective-selection.png) · [宽图笔划](evidence/screens/wide-brush.png)。三栏、定位和原尺寸切换使保护框底色可见。此处 100% 指原图宽度对应 CSS 像素，本轮首栏实测 1,280。差异颜色能回答修改发生在哪里，不能告诉用户按钮是否自然。

| 进入历史修订之前 | 仅进入、Esc、重开之后 |
|---|---|
| ![保护区和新指令](evidence/screens/protected-draft-before.png) | ![保护区和新指令消失](evidence/screens/protected-draft-after.png) |

两个状态都写“本地保存”。右栏从两条变成一条，蓝紫色保护框消失。界面没有解释进入修订也会采用旧约束。建议默认创建独立草稿，保留明确的应用与取消动作。[“添加”之前](evidence/screens/before-add.png)和[之后](evidence/screens/after-add.png)也显示操作名与结果不一致。视觉问题直接影响控制可靠性。

## 执行、异常与反馈

[20 区续改](evidence/screens/continued-selection.png)的有效范围紧挨发送按钮，进度与停止使用同一位置。区域很多时绿色虚线和填色压住图像，建议提供暂时隐藏标注的按键。[状态未知](evidence/screens/unknown-admission.png)有任务 ID 与查询动作，[再次发送被拦截](evidence/screens/guard-repeat.png)。反例是[容量已满](evidence/screens/capacity-reload.png)，瞬时提示消失后只剩“进行中”，没有说明已返回、未放入画布。[受损恢复](evidence/screens/backup-after-corruption.png)会展示熟悉的示例，应给持续的故障说明与项目名称，降低误认正常打开的风险。

**综合判断**　单一工作空间、真实状态和按需工具已有专业软件的基础。扣分集中在动作后果不可预期、异常恢复缺少持续反馈和复杂版本的比较辨识。评审未覆盖触屏、色弱用户测试、系统高缩放与其他浏览器。

