# M05-R2 创作状态与数据完整性整改

Zeno Canvas 0.2.0-alpha.4 是本机候选版。G1-R1 的 76.7 分和失败结论保留在原目录。本报告记录整改侧复验，供 G1-R2 独立检查。 [原复审](../reviews/G1-R1-alpha/EXECUTIVE_REVIEW.md) · [问题关闭台账](G1_R2_REGISTER.md)

## 状态和数据边界

| 状态 | 生命周期与写入规则 |
| --- | --- |
| 正式文档 | 对象、选区、引用意图和项目约束在候选文档通过验证后发布。自动保存和项目导出使用已确认的文档。撤销或重做先校验恢复结果，再移动历史栈。 |
| 会话交互 | 缩放、焦点、指针预览、提示词输入和版本浏览保留在会话。拖动松开及表单确认才提交对象。取消文字卡、按 Esc 结束拖动或浏览归档均不产生文档修订。 |
| 历史修订 | 独立草稿可修改选区、撤销、重做和取消。点击「另存修订分支」创建新对象。可选的历史约束只附加到新分支。查看归档、检查点和历史任务不写入原稿。 |
| 结果与恢复 | 外部请求提交前保存原 ID。结果已返回而画布或版本容量不足时，保存待放置结果与素材，可冷重开、随备份恢复、放置或另存。导入校验解码和尺寸，正确备份事务性修复同键素材，冷读成功后发布活动项目。 |

## 复验方式

```powershell
npm run check
npm test
$env:ZENO_MAX_PAID_CALLS = "0"
npm start
# 在另一个终端指定普通网关的回环地址
$env:CANVAS_URL = "http://127.0.0.1:4173"
$env:ZENO_R2_MODE = "local"
python tests/browser_integrity.py

# 单独启动 node tests/fixture-server.mjs，再在另一个终端执行
$env:CANVAS_URL = "http://127.0.0.1:4182"
$env:ZENO_R2_MODE = "fixture"
python tests/browser_integrity.py

# 另启 node tests/fixture-extension.mjs 复验新增适配器
$env:CANVAS_URL = "http://127.0.0.1:4197"
$env:ZENO_R2_MODE = "extension"
python tests/browser_integrity.py
```

新完整性脚本需要 Python Playwright 与 Chrome，支持 `CHROMIUM_PATH`。原有浏览器回归、2K 压力、32 轮历史与离线真实归档可运行 `python tests/recheck_g1.py`。G1-R1 的原观察脚本可用 `python tests/recheck_g1_r1.py` 复跑，并对整改后的行为进行断言。两组复验都在 `test-results/g1-r2` 的隔离副本中执行。需要 Pillow、NumPy、OpenCV、psutil 与已有 `local-data` 归档。可用 `ZENO_LEGACY_BACKUP` 指定原 Alpha.2 大备份。原 G1 的恢复脚本在临时副本中增加了「恢复为分支」这一步，并增加浏览不产生分支的断言。

## 复验结果

- 28 个模块通过语法检查，24 项 Node 测试通过。7 套既有 Chrome 测试、两种既有可靠性测试和 3 种新增完整性测试通过。两条 G1-R1 原始修订路径的正式状态在打开草稿、Esc、刷新后均相同。浏览旧检查点后回到正式项目，撤销与重做仍然可用。 [语法检查](evidence/g1-r2/check.txt) · [单元测试](evidence/g1-r2/test.txt) · [完整性矩阵](evidence/g1-r2/integrity-local.json) · [原观察脚本](evidence/g1-r2/revise-protect.json)
- 两次 2K 压力测试均用四张宽 2,048 像素的图像完成十轮编辑，逐轮验证结果链及保护区，冷重开和备份重导均通过。最终备份 52,412,935 字节。第十轮 Chrome 进程组 RSS 分别为 2,086 和 2,120 MiB，JS 堆均为 56 MiB。拖动帧间隔 P95 均为 16.8 ms，其中一次最长 83.3 ms。冷重开分别为 434 和 299 ms，G1-R1 同场景测得 296 ms。当前冷开逐项核对素材摘要及浏览器解码尺寸。 [2K 压力](evidence/g1-r2/stress.json) · [第二次压力测试](evidence/g1-r2/stress-repeat.json) · [恢复比对](evidence/g1-r2/restore.json) · [G1-R1 压力](../reviews/G1-R1-alpha/evidence/stress.json)
- 32 轮连续编辑形成 34 份版本档案，重开后对象、版本和任务一致。离线复核历史真实案例共比较 14,716,068 个受保护像素，差异为零。局部合并时 3,804 个完全采用供体的像素与供体一致。原 Alpha.2 的 171,090,356 字节 JSON 冷导入后，32 个对象及素材摘要保持一致。 [连续编辑](evidence/g1-r2/precision.json) · [真实归档](evidence/g1-r2/archive.json) · [早期备份](evidence/g1-r2/workflow.json)
- 对照原设计参考检查了 1,440 和 1,280 像素宽的桌面实拍。两种尺寸都保留画布、侧工具栏和按需展示的操作区。新增草稿条和结果状态只在对应流程出现。原 G1 的 58 条与原 G1-R1 的 91 条文件摘要均一致。 [1,440 实拍](evidence/g1-r2/alpha-workbench.png) · [1,280 实拍](evidence/g1-r2/alpha-workbench-1280.png) · [历史摘要](evidence/g1-r2/historical-archive-integrity.json)

## 交付边界

- 本轮新增外部模型调用 **0 次**。新增适配器使用独立本机替身。真实结果只使用历史返回离线复算。
- 图像锁定仍使用浏览器解码后的八位 sRGB RGBA。真实 UI 按钮样片中原有的绿色保护框保留在归档中，可在原尺寸下检查。未新增付费素材来改变该作品。
- 会话草稿在取消、切项目或刷新后丢弃。要保留草稿，请另存修订分支。正式项目和既有历史保留。
- Alpha.4 可读取旧备份。含待放置任务输出的新备份需要 Alpha.4 恢复。模拟中断和配额失败使用临时 IndexedDB 注入，未验证操作系统断电或物理磁盘完全不可写。
- 目前是单机、单网关试用候选。新适配器验证了同步传输和节点回写。异步外部供应商、多用户合并、跨浏览器一致性及真实创作者效率仍待独立验证。
