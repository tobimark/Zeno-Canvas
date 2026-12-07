# M05-R1 可靠性与质量整改

候选版为 Zeno Canvas 0.2.0-alpha.3。G1 的 67.9 分与失败结论保留在 `reviews/G1-alpha/`。本次由工程侧复验，结果进入 G1-R1 独立复审。 [问题关闭台账](G1_R1_REGISTER.md)

## 处理结果

- 项目写入使用带修订检查的 IndexedDB 事务。视图改变保持在标签会话。过期标签真正修改项目时生成冲突副本。检查点、只读救援和相同的写读限制处理故障及旧档案。
- 图片使用内容哈希和 Blob，撤销栈共享未变化的元数据。大备份将素材写入唯一资产表。旧版超过 100 MiB 的重复内联图片使用流式读取，将可恢复素材去重后导入。 [项目格式](PROJECT_FORMAT.md)
- 画笔的 SVG 与 Mask 使用源图坐标和同一笔径。统一操作编译用于预览、费用确认、写入请求与恢复。长区域指令及其参考编号分别保存。选区和指令冲突在发起前显示。局部编辑结果沿用选择和保护区，绘制新区时替换继承的编辑区。
- 检查器支持选区定位、1:1、联动滚动和差异叠加，能直接回到区域修订。版本列表优先呈现任务产生的版本、编号、当前项和底图来源。画布定位扣除右栏。空项目提供导入入口，模型设置直接显示本机配置入口。

## 复验方式

```powershell
npm run check
npm test
npm start
# 在另一个终端指定第一个终端输出的回环地址后执行
$env:CANVAS_URL = "http://127.0.0.1:4173"
$env:ZENO_R1_MODE = "local"
python tests/browser_reliability.py

# 单独启动 node tests/fixture-server.mjs，再在另一个终端执行
$env:CANVAS_URL = "http://127.0.0.1:4182"
$env:ZENO_R1_MODE = "fixture"
python tests/browser_reliability.py
```

复验依赖 Python Playwright 与 Chrome，支持 `CHROMIUM_PATH`。完整的 G1 观测器另依赖 Pillow、NumPy、OpenCV 与 psutil，运行 `python tests/recheck_g1.py`。它将评审脚本和候选版复制到 `test-results/g1-r1/candidate-lab`，移除子进程中的外部模型配置。历史 `edges.py` 按原有故障断言在 Alpha.2 复现，新回归逐项断言整改后的行为。压力及恢复脚本以项目元数据和素材摘要比较新二进制备份，原始评审脚本保持不变。

真实案例从已有的 `local-data` 读取。11 次 Seedream 调用的原返回与一次本地合并已离线重放。本轮实际外部模型调用数为 **0**。供应商侧的新版本兼容性与结算无本轮新增样本。

## 复验结果

- 22 个 JavaScript 模块通过语法检查，20 项自动测试通过。原有 7 组 Chrome 回归及新增的本地和 fixture 可靠性验证均通过。 [执行日志](evidence/g1-r1/) · [测试运行器](../tests/recheck_g1.py)
- 同机运行 G1 四张 2K 素材压力脚本。Alpha.2 的第 5 轮工作集为 3,243 MiB、JS 堆 970 MiB，第 7 轮后触及原脚本保护线。Alpha.3 的第 5 轮为 1,668 MiB、55 MiB，第 10 轮为 2,131 MiB、56 MiB。第 10 轮备份约 52.4 MB，重新导入后文档内容一致。时间为单次机器观测，工作集可能重复计共享页。 [基线实测](evidence/g1-r1/baseline-stress.json) · [候选实测](evidence/g1-r1/stress.json)
- 百图测试拖动 P95 为 16.8 ms，刷新至可重新操作 197 ms。32 轮小图合并及项目重开通过。历史 9 次局部编辑加一次合并共核对 14,716,068 个保护像素次，零越界。合并的 3,804 个完全覆盖像素均等于供体。 [百图记录](evidence/g1-r1/benchmark.json) · [历史重放](evidence/g1-r1/archive.json)
- 原始酒店稿与设计标准留作参照。候选版实拍覆盖 1440×900、1280×720、局部编辑、版本和原尺寸对照。 [设计基线](DESIGN.md) · [1440×900](evidence/g1-r1/alpha-workbench.png) · [1280×720](evidence/g1-r1/alpha-workbench-1280.png)

## 适用范围

- 区域冲突以覆盖边框作保守拦截。边框重合但形状分离时，可调整选区或分轮执行。
- 像素保证使用浏览器解码的八位 sRGB RGBA。真实 UI 成片原有的绿色文字保护框仍可见。现在可直接放大检查和回到选区修订。
- 检查点恢复与配额失败通过浏览器注入测试验证。用户清除站点数据、操作系统断电与多网关共用账本未做故障试验。
- 项目内像素、任务和分支可复验。公开试用的任务效率、跨尺寸配准和跨浏览器等价仍待独立验证。
