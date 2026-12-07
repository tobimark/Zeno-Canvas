# 独立复验记录 · G1

2026-12-07 · Windows 10.0.26200 · Intel Core Ultra 5 125H，18 逻辑处理器、32,405 MiB 物理内存。Node 22.22.2、npm 11.6.2、Python 3.12.1、Playwright 1.65.3、Chrome 158.0.8127.38 headless，桌面 1440×900 和 1280×720。以下时间为本机单次观测，包含自动化开销，没有固定后台负载或重复跑分。

## 基线和隔离

开始时 `git status --short --branch` 只有 `## main`，HEAD 为 `bb73c513c5f02c691601aab9a54c4f91e5fccb79`，package 版本 0.2.0-alpha.2，git describe 返回短哈希。用 git archive 取 HEAD，解压到评审目录内被忽略的 test-results/run。逐文件比较发现 27 份文本换行不同，统一 CRLF/LF 后 80/80 相同。[原始比较](evidence/verification.json) · [完整清单](evidence/inventory.json)

最初固定测试端口 47131 被占用，未连接或停止占用进程。改用动态回环端口，每项启动新进程。默认 Python 缺 Playwright，安装到隔离目录。脚本移除子进程的供应商配置，普通服务确认外部模型不可用，fixture 服务确认响应标志，浏览器使用临时配置。原验收的截图、项目、Mask、私有网关和 WebM 均只读。原脚本 verify-archived 会写 mask.png，故仅在复制后运行。

## 既有回归重新执行

| 入口 | 本次结果 | 能证明及不能证明的内容 |
|---|---|---|
| npm start | 成功 | 启动普通网关并在真实 Chrome 导航到回环地址，Mock 无 Key 可用。未测 Node 18 下限 |
| [npm run check](evidence/check.txt) | 17 模块通过 | node --check 语法检查，不覆盖运行状态、类型或 HTML |
| [npm test](evidence/test.txt) | 19/19，通过 | 纯函数、请求参数、拒绝非法节点、预算和幂等。模拟上游，不能证明账户可用 |
| [browser_smoke.py](evidence/smoke.txt) | 通过 | 框选、下载、Mock、撤销重做、刷新、结构图和取消。Mask 只断言后缀 |
| [browser_alpha.py](evidence/alpha.txt) | 通过 | 两视口、形状、绑定、项目切换、旧库迁移、恢复。Mock 与合并各保护 552,250，变化 81,335 和 70,056 |
| [browser_performance.py](evidence/performance/benchmark.json) | 通过 | 100 张不同 192² 图，50 次帧间隔采样，节点保持。没有 P95 或峰值内存门槛 |
| [browser_release.py · fixture](evidence/release.txt) | 四条通过 | 产品、UI 和两种人物路径。纯色上游，断言变化大于零和锁区为零，不验证语义 |
| [browser_release.py · verify-archived](evidence/archived.txt) | 四条通过 | 重新导入、下载 Mask，Chrome 解码复验。补充独立 PNG 读取见下 |
| [browser_gateway.py](evidence/gateway.txt) | 通过 | 专用 fixture，原生 Mask、刷新、生成和结构化回写。仅在包装器确认测试服务后执行 |
| [browser_evolution.py](evidence/evolution.txt) | 通过 | 两轮加另一分支和合并，fixture 改变 4,002 像素，真实归档为 4,014。两者分列 |

**测试有效性。** Alpha 的导入副本断言等待“合并版本”，导入前已有同名内容，可能提前通过。本次首次独立重开同名项目时也遇到这一竞态，改等具体结果 ID 后成功。已有 evolution 的抱枕轮廓取自 SVG，复用产品 selectionMask。release 在 fixture 中可让灰色块满足“变更”要求。性能脚本在 mouse.down 后开始采样、mouse.up 前结束，对提交卡顿不敏感。browser_gateway 会接受所有原生对话框，自身不检查 fixture 响应头，不能直接指向任意已有服务。

## 真实档案与独立计算

[archive.py](scripts/archive.py) 只在本机内存读取原始账本。重建素材 PNG 的哈希、请求顺序与 fit，在拦截的 fetch 内计算完整浏览器请求 SHA-256，与网关持久摘要对比。对每次调用关联任务、型号、供应商请求标识和预算对象。以存档原始返回执行逆映射和写回，逐字节比较导出 PNG。这里复用了受评版本的转换和合成模块，验证可重放性。另用 Pillow 和 NumPy 独立解码四组原始 PNG、归档 Mask、结果，按 RGBA 任一通道不同统计，且比较重新下载的 Mask。其余案例由浏览器栅格化源图和选区，再用独立数组比较。未获得供应商端签名回执或完整原始 HTTP 报文。

**结果**　11 条成功记录、11 个不同供应商 ID，签名、映射和关联均匹配。两次纯生成和九次编辑的最终 PNG 都能从归档重放，另一次本地合并也一致。四份公开 JSON 与本地 evidence 相同。首轮、分支、录像来自较早的 alpha.1，最后四次为 alpha.2 发布档案。全部由本次 HEAD 离线复验。[机器记录](evidence/archive.json)

| 实际操作 | 尺寸 | 变化 | 锁定 | 锁定变化 |
|---|---|---:|---:|---:|
| 沙发布面 | 960×660 | 79,220 | 554,349 | 0 |
| 左侧第一轮 | 960×660 | 6,040 | 627,560 | 0 |
| 左侧第二轮 | 960×660 | 6,040 | 627,560 | 0 |
| 右侧分支 | 960×660 | 4,030 | 629,570 | 0 |
| 本地合并 | 960×660 | 4,014 | 629,570 | 0 |
| 游戏画面 | 2048×1152 | 413,337 | 1,944,985 | 0 |
| 杯把 | 2048² | 54,945 | 4,139,344 | 0 |
| UI | 1280×720 | 16,384 | 905,216 | 0 |
| 人物 4.0 | 2048×1152 | 30,239 | 2,328,957 | 0 |
| 人物 Flash | 2048×1152 | 30,213 | 2,328,957 | 0 |

四个发布案例合计 9,702,474 个锁定像素次。全表合计 14,716,068，重复画面按操作计次。合并另有 3,804 个完全覆盖像素全部等于供体，226 个属于部分覆盖。合并同时保留两方 ID。无依据把变化像素数解释为成功率。

- **按钮**　278×68 编辑框内有 1,244 个输出像素仍为原绿色 #B7FA52，其中 1,154 个落在 90×27 保护框中，占保护框约 47.5%。按归一化坐标四舍五入到矩形统计，边缘栅格以 Mask 为准。[重开对照](evidence/screens/ui-seedream4-inspect.png)
- **双参考**　肩部区域到铜色色卡的平均八位 RGB 欧氏距离从 175.36 降至 152.15（4.0）和 138.15（Flash），前臂到青蓝从 130.36 降至 103.61 和 119.23。以多边形与有效 Mask 交集取样，未校正光照。只说明颜色方向，未验证参考图的因果贡献、材质或模型优劣。
- **录像**　逐帧解码 [原 WebM](../../local-data/live-game-prop/zeno-game-prop.webm)，1440×900、25 fps、2,016 帧、80.64 秒。抽看 2、12、22、35、48、60、70、79 秒，依次见空白输入、成图、等待、圈选、运行和对照。对照原图与结果可见手部向身体方向移位。脚本读取外部提供的套索点并模拟鼠标操作，这段视频支持流程发生，不能证明未经指导的新用户完成了操作。
- **透明和坐标**　[补测](evidence/precision.json)使用固定随机种子的 sRGB RGBA 长图，320×90 适配至 1024²，内容 1024×288，顶部留白 368。原生极性采样为编辑 0、保护 255、边栏 255。错尺寸与全保护均拒绝。3,644 个变化、25,156 个保护，Canvas 口径越界为零。文件原始 RGB 和 SVG 读回差异见[技术审计](TECHNICAL_AUDIT.md)。

## 压力、持久化和故障

[原百图记录](../../test-results/performance/benchmark.json)与[本次重跑](evidence/performance/benchmark.json)使用相同的 4,736,903 字节项目。原记录和复测的导入保存分别为 528 / 986 ms，拖动 P50 为 16.7 / 16.7 ms，P95 为 16.8 / 16.8 ms，拖后保存 216 / 209 ms，导出 385 / 434 ms，重开 621 / 1,201 ms。两次采样区间内均无长任务。单次差异不能认定版本退化。

[大图实测](evidence/stress.json)采用两张 2048×2048 杯图、两张 2048×1152 人物结果，共约 1,311 万像素，导入 22,013,857 字节，1,215 ms 完成保存。对杯图逐轮重画矩形并执行 Mock。初始 Chrome 子进程工作集合计 576 MiB，导入后 999 MiB。工作集可能重复计共享页，非独占内存或精确峰值。JS 堆来自 performance.memory 的近似读数。

| 轮次 | 画选区 ms | 点击至结果 ms | 点击至保存 ms | Chrome 工作集 MiB | JS 堆 MiB |
|---:|---:|---:|---:|---:|---:|
| 1 | 1,375 | 3,630 | 3,819 | 1,649 | 252 |
| 2 | 2,392 | 4,836 | 5,536 | 2,209 | 393 |
| 3 | 2,571 | 5,339 | 6,106 | 2,557 | 538 |
| 4 | 3,634 | 5,296 | 6,257 | 2,952 | 781 |
| 5 | 4,529 | 4,719 | 5,871 | 3,827 | 1,134 |

首轮绘制计入采样和等保存，其他轮为绘制操作耗时。Mock 内含约 1.51 秒固定等待，未测真实上游时延。预设最多十轮，下一轮前工作集超过本次自定 3,500 MiB 保护线即停止。未发生已证实的崩溃或内存泄漏，无法外推十轮表现。

- 含按下与松开的 48 步拖动，63 个帧间隔 P50/P95/最大 16.7/17.3/383.4 ms，长任务 196、401、140 ms。20 次滚轮缩放为 16.7/16.8/16.8 ms。首次选区交互为 16.7/216.2/416.7 ms。大图瓶颈集中于开始与提交。
- 五轮后 9 张图、6 条版本档案、5 个顺序任务，锁区均零变化。导出 77,868,391 字节耗时 1,465 ms，刷新 3,775 ms。三轮和五轮备份重新导入分别 2,050 和 4,021 ms。再次独立重开导出后，objects、versions、jobs 和 settings 均一致。[比对结果](evidence/restore.json)
- 小图单独做 32 次连续局部合并，耗时 11,085 ms，档案 34，重开 467 ms，8,658,686 字节，任务、档案和对象一致。另建 40 个矩形后撤销 40 次剩 10，重做回 40，刷新后撤销不可用，符合会话上限。[长历史](evidence/screens/long-history.png)
- [边界实验](evidence/edges.json)复现旧页缩放覆盖、2,048 对象打不开、171 MB 自导备份拒读、区域 21→20 与长指令丢失参考。丢弃网关已接受的 202 响应后 UI 显示失败，查询原任务成功，只有一次受理。[状态截图](evidence/screens/network-error.png)
- [恢复实验](evidence/restore.json)将生成结果重命名并加一个区域后删除，再从版本点击恢复，分支回到默认名称、零选区。像素快照仍在。当前标题与未执行的选区不属于可靠的历史恢复范围。
- [连续请求](evidence/verification.json)确认项目约束跨刷新仍发送，第二次操作变为生成。外部测试均用 fixture。没有进行真实服务中断、磁盘耗尽、其他浏览器与操作系统、多人云端或用户对照实验。

## 复现

从仓库根目录执行。请在独立检出中复跑，路径固定到该检出的 reviews/G1-alpha，避免覆盖第一次 G1 输出。运行需要本机 Chrome、Python 的 playwright、Pillow、numpy、opencv-python 和 psutil，可通过 CHROMIUM_PATH 指定浏览器。归档、压力与完整资产核对需要授权访问原工作区的 local-data 及 test-results/performance。私有文件不随报告发布。

```powershell
$r = 'reviews/G1-alpha'
New-Item -ItemType Directory -Force "$r/test-results","$r/evidence/screens" | Out-Null
git archive -o "$r/test-results/base.zip" bb73c513c5f02c691601aab9a54c4f91e5fccb79
Expand-Archive "$r/test-results/base.zip" "$r/test-results/run"
Push-Location "$r/test-results/run"
npm run check
npm test
Pop-Location
python -X utf8 "$r/scripts/run.py" smoke alpha performance release gateway evolution archived
python -X utf8 "$r/scripts/stress.py"
python -X utf8 "$r/scripts/edges.py"
python -X utf8 "$r/scripts/precision_chain.py"
python -X utf8 "$r/scripts/archive.py"
python -X utf8 "$r/scripts/verify.py"
python -X utf8 "$r/scripts/restore.py"
python -X utf8 "$r/scripts/inventory.py"
```

run.py 自动运行 npm start 与各自的测试网关，按脚本输出 exit 值。补测脚本保留实际观测，包括缺陷，正常退出只代表测量完成。stress 达到内存保护线会提前停止，restore 只比对已生成的备份。常规使用只需在工程根目录运行 npm start，进入终端显示的回环地址，默认 Canvas Mock。当前仅建议用可丢弃副本。
