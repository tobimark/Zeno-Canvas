# Alpha 回归摘要

Windows · Chrome 158.0.8127.38 · Alpha.5。干净源码快照复验暴露了断连后「查询原任务」按钮依赖费用字段的问题。提交 `9ffa97a` 用任务提交状态判断恢复入口，并重新运行 Smoke、Reliability fixture 和 Integrity fixture。所有模型调用使用本机模拟或注入响应，真实外部模型调用为 0。

| 脚本 | 模式 | 结果与观测 |
|---|---|---|
| `browser_smoke.py` | 本机 Mock | 遮罩下载、编辑、撤销重做、刷新恢复、结构图和取消通过。 |
| `browser_alpha.py` | 本机 Mock | 两档桌面、选区绑定、Pixel Lock、归档、导入导出和 v1 存储迁移通过。Mock 编辑改变 81,335 像素，本地合并改变 70,056 像素。两个案例各有 552,250 个保护像素，变化均为 0。 |
| `browser_reliability.py` | 本机 Mock | 冲突副本、旧备份与只读挽救、资产包、视图位置、笔划及归档检查通过。 |
| `browser_reliability.py` | fixture | 21 个区域和重叠区域在提交前阻断。20 个绑定、明确引用位置、断连恢复单次准入以及在途任务冲突副本通过。 |
| `browser_integrity.py` | 本机 Mock | 草稿隔离、提交修订、拖动取消、刷新、共享素材恢复和坏备份拒绝通过。 |
| `browser_integrity.py` | fixture | 图像、节点、版本容量与待放置恢复通过。图像回放为 1 次 POST、1 次获取原结果，可容纳 2,000 个对象。 |
| `browser_integrity.py` | 独立 Blueprint 扩展 | 独立 JSON 协议编解码、节点回写与冷刷新通过。 |
| `browser_gateway.py` | fixture | OpenAI 原生蒙版与冷刷新、Seedream 两个图像模板、结构化节点通过。 |
| `browser_release.py` | fixture | 产品物料、UI、两种人物编辑路径共 4 例通过。 |
| `browser_evolution.py` | fixture | 多轮编辑、归档和合并通过。合并的 629,570 个保护像素变化为 0，3,804 个取样像素的偏差为 0。 |
| `browser_performance.py` | 本机 Mock | 100 张图片导入、平移、导出、重开与对象一致性通过。该次拖动 P95 为 16.8 ms。 |
