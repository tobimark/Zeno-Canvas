# G1-R1 独立测试报告

2026-12-07 · [实测环境和汇总](evidence/audit.json) · [问题与复现](ISSUE_REGISTER.md)

## 样本与隔离

复审开始时 main 工作区干净，HEAD 为 `5e9a9ba3250f915541fe29459e0ac17da0561fb8`，package 为 0.2.0-alpha.3。对照为 `bb73c513c5f02c691601aab9a54c4f91e5fccb79` 的 0.2.0-alpha.2。中间提交 17f5060 保存原 G1。两版均 git archive 单独导出，未切换 main。候选 119 个文件按换行归一后与工作树一致。原 G1 清单 58 个文件 SHA-256 全部吻合。

Windows 11 build 26200，Core Ultra 5 125H，32,405 MiB 内存，Node 22.22.2、npm 11.6.2、Python 3.12.1、Playwright 1.65.3、Chrome 158.0.8127.38。真实 Chrome 无头进程，临时浏览器上下文，主要视口 1440×900，辅测 1280×720。动态回环端口。清除子进程 ZENO、ARK、OPENAI 配置，普通服务额度 0，fixture 仅本机模拟上游。原档案只读，回放需要写入的材料使用隔离复制件。外部模型新增请求 0。没有使用个人浏览器资料。

## 既有检查逐项复跑

| 检查 | 结果和验证范围 |
|---|---|
| [npm run check](evidence/check.txt) | 22 个模块语法通过。未作静态类型完备性推断 |
| [npm test](evidence/test.txt) | 20 通过，0 失败、0 跳过。含预算重载、并发额度 202/429、幂等、取消、超时和适配合约 |
| npm start | 隔离副本可启动并由 Chrome 访问。普通模式且非 Mock 无就绪模型才继续。[HTTP 读数](evidence/workflow.json) |
| [browser_smoke.py](evidence/smoke.txt) | 本机基础操作通过 |
| [browser_alpha.py](evidence/alpha.txt) | 标注、合成、合并、版本、持久化、迁移和双视口通过。Mock 与合并各 552,250 保护像素，零变化 |
| [browser_performance.py](evidence/performance/benchmark.json) | 100 张 192² 图，导入及保存 415 ms，48 次拖动采样帧间隔 P95 16.8 ms，导出 372 ms，重开 167 ms |
| [browser_release.py · fixture](evidence/release.txt) | 四组案例完成。上游为纯色替身，不能证明语义 |
| [browser_release.py · verify-archived](evidence/archived.txt) | 四个历史样本重算通过，见下文 |
| [browser_gateway.py](evidence/gateway.txt) | 两家协议、原生蒙版、刷新恢复和结构化输出通过，均为 fixture |
| [browser_evolution.py](evidence/evolution.txt) | 双分支与局部合并回归通过，使用 fixture |
| [browser_reliability.py · local](evidence/local.txt) | 旧页冲突、容量、损坏包、强行中止事务、缺失资产、画笔、版本、检查与空态回归通过 |
| [browser_reliability.py · fixture](evidence/fixture.txt) | 区域边界、直接续改、丢 202、后台结果冲突通过 |

9 组浏览器执行均 exit 0。测试断言存在空隙。可靠性脚本的后台用例让第二页请求失败并写项目设置，未同时受理两份模型任务。检查器用例仅断言进入 annotate，未检查退出后的源稿。配额用例在同一处 abort 并抛错，不能等同真实磁盘满。缺图用例删除键，未模拟键在值坏。大旧包由测试拼装，另以真实 Alpha.2 导出文件交叉验证。测试脚本均不代表目标用户试用。

## 新增实测

- **双标签与并行任务**　[probes](evidence/probes.json) 的 parallel。两页先读同一修订，分别发送不同指令。相隔 302 ms 收到两个 202，早于首个结果下载。重开两页分别是主稿和冲突稿，各 10 对象、2 档案、1 对应成功任务，结果可定位。副本复制、撤销、重做、再撤销，修订 2→6，主稿保持 3。这里验证请求与结果关联及状态，未拿替身色块证明创作质量。[实拍](evidence/screens/parallel-fork.png)
- **断线与容量**　独立中断成功任务的 result GET，刷新后同指令[被拦截](evidence/screens/guard-repeat.png)，原 ID 查询成功，共 1 次 POST。另在 1,999 对象提交后创建第 2,000 个，已经取回结果，刷新仍 running。见 [R1-04](ISSUE_REGISTER.md)。
- **真实旧包迁移**　[本轮旧版原样复现](evidence/control/edges.json)导出 171,090,356 B，旧版导入拒绝。新环境导入同一文件连同刷新耗时 1,166 ms，32 个对象与素材摘要匹配，再导出 4,020,113 B。[跨版本结果](evidence/workflow.json)。独立于可靠性套件构造的 171,085,103 B 样本，后者对应测试中另一份新包 4,020,099 B。
- **损坏与救援**　改坏本机已存在的资产值，保持键不变。重导好备份显示保存，刷新失败。在新上下文导入同一备份重开成功。另用无效图像字节构造旧文件，导入通过，执行失败。[两条负例](evidence/probes.json) · [干净库对照](evidence/workflow.json)
- **编辑意图**　两次真实浏览器至本地网关的 POST 均为 image.edit，目标按上一结果推进，保留区域、槽位 2、参考和约束。随后保存新区域意图并“添加”，原区和参考消失，可撤销。[操作记录](evidence/workflow.json)
- **历史修订**　在不发第二单的情况下，仅从对照进入修订再 Esc。[第一次](evidence/revise.json)可复现意图和约束覆盖。[加保护区复测](evidence/revise-protect.json)还会删除保护区。前后均在刷新后读取真实下载的项目，以完整序列化内容检索两条新文本。普通单页，无存储注入。
- **撤销与重做**　[旧](evidence/control/edges.json)与[新](evidence/edges.json)各创建 40 个矩形，40 次撤销余 10，40 次重做回 40，刷新仍 40，撤销栈清空。会话 30 步限制符合文档。workflow.json 中 history 为函数无返回值，数据单独写入 edges.json。

## 高分辨率与长历史

两张 2048×2048 和两张 2048×1152，来自本机真实 PNG，输入 JSON 22,013,857 B。首图和每轮结果上重新画矩形，执行本机 Mock，等待落图与本地保存。每轮开始前保留 G1 的 3,500 MiB Chrome 工作集或可用内存低于 2,900 MiB 停止规则。工作集为 Chrome 子进程 RSS 之和，可能重复计算共享页。JS 堆为浏览器近似读数，未强制 GC。

| 指标 | [原 G1](../G1-alpha/evidence/stress.json) | [候选首次](evidence/stress-first.json) | [候选完整复跑](evidence/stress.json) |
|---|---:|---:|---:|
| 第 5 轮工作集 / JS 堆 MiB | 3,827 / 1,134 | 1,673 / 56 | 1,674 / 55 |
| 第 5 轮画区耗时 ms | 4,529 | 295 | 277 |
| 第 10 轮工作集 / JS 堆 MiB | 触发保护线 | 2,096 / 56 | 2,113 / 56 |
| 首次画区最大帧间隔 ms | 416.7 | 16.8 | 16.8 |
| 第 10 轮包 B | 未到达 | 52,412,979 | 52,412,979 |

候选完整复跑导入至保存 364 ms，拖动、缩放、首轮画区动作分别 850、673、333 ms，对应帧间隔 P95 为 16.8、16.8、16.7 ms，窗口中未记录长任务。动作含自动化多步事件，不能当作单帧输入时延。第 10 轮点击到可见 2,402 ms，含 Mock 人为等待。最终导出 402 ms，刷新 296 ms，新上下文导入 414 ms。10 任务串成完整链，应用逐轮报告 33,806,098 保护像素次、0 变化。14 个对象、14 份不同素材、11 个版本档案。导入后再导出的整包摘要不同，解析后仅项目 ID 改变。每份资产按原始字节重算 SHA-256，检查引用、长度和唯一性。[包清单](evidence/workflow.json) · [字段对照](evidence/restore.json)

首次十轮后，旧评审观察器用 JSON 解码二进制包而抛 UnicodeDecodeError，保留首次测量。只在本次 [lab.py](scripts/lab.py) 适配读包，再从零完整运行。首次结果不作成功恢复证据。旧脚本临时文件后缀为 .json，读取以文件头为准。

[32 轮小图链](evidence/precision.json) 在 320×90 图上交替选择两个供体，10,474 ms 得到 34 版本、32 任务，重开 167 ms，8,635,122 B，链连续、任务/对象/档案一致，保护变化 0。[同轮旧版对照](evidence/control/precision.json)也能完成。未将 32 轮小图当作 32 轮 2K 证据。未测 1 GiB 极限、整日驻留、断电、多网关或其他浏览器。

## 像素与历史证据

[离线复算](evidence/archive.json)用原任务重建传输层摘要，在发出前拦截并与私有记录核对。11 份签名及关联匹配，10 份 Seedream 4、1 份 Flash，实际费用均未知。2 次生成、9 次编辑、1 次本地合并共 12 份 PNG 重放相同。用 Python 独立比较浏览器解码的源、Mask 和结果数组，14,716,068 个保护像素次零变化，3,804 个完整供体像素零差异。Mask 使用产品几何生成，另核对四份归档 Mask，不能据此推导所有几何均正确。历史视频解码为 1440×900、25 fps、2,016 帧，仅属旧流程。未发布私有账本、原返回或视频副本。

[透明度实验](evidence/precision.json)检查 25,156 个锁定像素，解码口径零变化，文件直接 RGBA 比较有 18,717 个差异，锁区 alpha 和完全不透明像素均无差异。浏览器预乘及颜色转换限制承诺。原生蒙版在编辑、保护、留白处 alpha 为 0/255/255。错误尺寸及全保护拒绝。旧脚本的 svgNominal 恒为 90×0.045，属于旧公式常数。新显示笔径取[现场 SVG 变换读数](evidence/reliability-local.json)，不以旧常数判失败。

## 复跑

从仓库根目录使用 PowerShell。需要原 G1 脚本、两版 Git 对象、本机归档和上述 Python 环境，另含 OpenCV。建议把本次脚本复制到同层新的评审目录再执行，防止改写本轮证据。以下以新目录为例。缺少原始归档时离线实物项目不可复验，不得替代为联网生成。

```powershell
$r = "reviews/G1-R1-replay"
New-Item -ItemType Directory "$r/test-results/run","$r/evidence/screens" -Force
Copy-Item reviews/G1-R1-alpha/scripts "$r/scripts" -Recurse
git archive -o "$r/test-results/base.tar" 5e9a9ba -- src backend scripts assets tests index.html package.json server.mjs docs
tar -xf "$r/test-results/base.tar" -C "$r/test-results/run"
Push-Location "$r/test-results/run"
npm run check
npm test
Pop-Location
python -B -X utf8 "$r/scripts/lab.py" smoke alpha performance local fixture gateway release evolution archived stress restore precision_chain archive
python -B -X utf8 "$r/scripts/control.py"
python -B -X utf8 "$r/scripts/probes.py"
python -B -X utf8 "$r/scripts/workflow.py"
python -B -X utf8 "$r/scripts/revise.py"
python -B -X utf8 "$r/scripts/revise.py" --protect
python -B -X utf8 "$r/scripts/audit.py"
```

浏览器路径可由 CHROMIUM_PATH 指定。脚本依赖可预装或位于新目录 test-results/python。核对每组日志末行、异常键和 JSON 观测值。脚本保留失败后继续独立检查的行为，进程退出码单独不足以判通过。audit.py 从当前 Git 工作树比较候选文件，应在相同 HEAD 运行。复跑目录无需复制私有网关。

