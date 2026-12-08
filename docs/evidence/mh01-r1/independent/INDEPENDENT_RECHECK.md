# ZENO-MH-01 独立复验

**审计结论 · 本机与固定响应范围 GO。** 0.2.0-alpha.6，提交 `51885ebec8346a06dfb39d7035465233c8c209d1`。原 P0 错误路由和 P1 授权预览错位、重启错序均未复现。MH-QA-01 至 MH-QA-07 的预期行为获得独立实测支持。窄屏测试首轮有一次执行刷新未被拦截，原样复跑和额外跟踪均通过。真实供应商调用 **0 次**，实际费用未知。

## 缺陷核销

| 编号 | 结果 | 本轮实测 |
|---|---|---|
| MH-QA-01 · P0 | 通过 | Chrome 1440×900 和 1280×720 各拦截一次点击后的本机模型刷新。切换渠道并录入下一条草稿时，草稿保留，无素材上传、任务提交、额外授权、上游调用或预留。快捷键执行期间移除目标、选区和引用时同样为零。另一标签只改默认时，POST 保留了原 A 绑定、指令、区域意图和两张参考，三份素材均独立，实际到达 fixture 账户 0，原 A 账本仅增加 200,000 CNY 微元，保护像素变化 0。另一标签轮换 A 的 Key 后，旧意图产生的新提交、调用和预留均为零。见[请求和账本摘要](targeted-repeat/targeted.json)和[窄屏拒绝截图](targeted-repeat/stale-intent-1280.png)。 |
| MH-QA-02 · P1 | 通过 | A ↔ B 同名模型切换清除旧预览，确认按钮移除，无授权 POST。切到 OpenAI 文本模型后，预算为空且显示 USD。见[授权切换截图](targeted-repeat/grant-context-1280.png)。 |
| MH-QA-03 · P1 | 通过 | 原独立账本用相反字典序的 ID 创建 31 批。冷启动前后首项均为 `qa-batch-001`，当期展示 30 批，最新可按 ID 读取，32 条用量保持由新到旧。创作与测试分别保留 200,000、6,200,000 微元。额外 Chrome 场景验证前后翻页，回包丢失后杀掉测试网关，重启首项可打开原批次，未执行步骤保留，新增调用 0，总预留 6,400,000 微元。Node 覆盖同毫秒排序、使用记录第二页和停止批次。见[原独立账本复跑](ledger/evidence/ledger.json)、[冷启摘要](targeted-repeat/targeted.json)和[历史截图](targeted-repeat/history-restart.png)。 |
| MH-QA-04 · P2 | 通过 | 已有其他默认模型时新建渠道并填写名称与虚构 Key。「默认改为 Mock」禁用。拒绝放弃提示后仍能读到原草稿名称。 |
| MH-QA-05 · P2 | 通过 | 同一手填值和能力模板在目录成功、空表、无权限和超时四条路径下均保留。见[双视口目录结果](targeted-repeat/targeted.json)。 |
| MH-QA-06 · P2 | 通过 | 从 Git 归档解包，未复制 `local-data`。离线样本由候选测试生成。smoke、alpha、reliability、integrity、performance 通过，旧界面结果对照和大型备份检查可直接运行。见[本机矩阵](matrix/matrix-local.json)和[可靠性详细结果](matrix/reliability-local.txt)。 |
| MH-QA-07 · P2 | 通过 | 双视口两轮实际 fixture 认证序列均为 `[0,0,1,2,3]`，最后一笔明确匹配轮换 Key，对应已取消的生成步骤。测试账本初始 400,000 和轮换后 200,000 CNY 微元。创作分别为 200,000 CNY 微元和 10,000 USD 微元。每档 97 个 JSON 响应受哨兵扫描，轮换后的包和清单零命中，原图哈希无变化。见[双视口管理记录](admin/browser-fixture.json)和[停止截图](admin/batch-stopped-1280.png)。 |

## 运行和证据

- Windows 11 10.0.26200、Node 22.22.2、npm 11.6.2、Python 3.12.1、Playwright 1.65.3、无头 Chrome 158.0.8127.38。使用隔离浏览器上下文和自建回环网关。候选来自 `git archive`，未复制本地应用数据、浏览器会话或真实凭据。
- 在候选解包目录运行 `npm start`、`npm run check`、`npm test`，以及 `python tests/browser_smoke.py`、`python tests/browser_mh01_remediation.py`、`python tests/browser_provider_admin.py` 和 `python tests/browser_mh01_matrix.py local`。npm 启动前剔除模型环境变量并将供应商上限置零，实测唯一就绪模型为 Mock。静态检查 41 模块，Node 43/43 通过，无跳过。见[启动和冒烟](npm-start-smoke.txt)、[静态检查](check.txt)、[Node 输出](test.txt)。
- `python tests/browser_mh01_matrix.py fixture extension` 的六项固定响应和一项扩展均通过。浏览器回归矩阵合计 12/12，另有双视口的管理和缺陷专项。见[固定响应及扩展矩阵](matrix/matrix-fixture-extension.json)。
- 从同一候选目录运行原独立 `ledger.mjs`。剩余一次额度的 10 路竞争产生 1 个 202、9 个 429，账本只增加一次 200,000 微元。同体重放 202、异体 409，fixture 调用只发生一次。重启后环境上限 0 或非法值都返回 429 并保持已有占用。
- 执行 `python ../focus_probe.py front` 做额外窄屏诊断。用候选原断言，以 Chrome 真实可信的键盘事件继续执行。跨标签变更默认的检查点记录 `document.hasFocus()=true`、`visibilityState=visible`、`activeElement=BODY`，收到可信 Ctrl+Enter 并拦截到执行刷新。该轮没有进入预设的 `bring_to_front()` 分支。见[焦点记录](focus-front/focus.json)和[诊断轮结果](focus-front/targeted.json)。

## 已知测试问题与边界

- [首轮原始失败](targeted.txt)出现在 1280×720 打开另一标签后，默认切换用例没有等待到执行触发的 GET。1440×900 已完成，1280×720 此前的鼠标和快捷键拒绝用例已通过。用同一候选和未修改测试[原样复跑](targeted-repeat.txt)两个尺寸及冷启动全部通过。额外跟踪也通过。首轮漏捕获的确切原因未确认，本轮没有观测到错误发送或多扣预留。
- 窄屏取证还看到 QA-D 轻量目录超时后切到 QA-B，顶栏仍显示「试连超时」。此提示没有显示来源渠道。QA-B 授权正文、币种和确认状态符合预期，未观察到额外授权提交。作为非阻断的提示文案问题记录，见[授权切换截图](targeted-repeat/grant-context-1280.png)。
- 已扫描范围包含已取回响应、记录的控制台和进程日志、磁盘快照、浏览器持久化存储、请求预览、JSON 和轮换后的 .zeno 包。短暂存在的写入中间文件及浏览器进程内部内存未作逐时检查。证据适用于本机 Mock、固定响应和注入的目录结果，真实供应商权限、试用资格、费率、质量及可用性均未实测。

## 冻结源码增量复验

**最终独立结论 · 本机与固定响应范围 GO。** 0.2.0-alpha.6，冻结生产源码提交 `5c0bcc00dcee906c1c63adc309a0daa69fda6355`。原七项核销结论适用于该候选。此次增量仅涉及设置页在切换渠道、绑定或页签时清除旧反馈，以及增加测试准备步骤和断言。未发现新的发布阻断。

- 从新 `git archive` 解包，独立执行 `npm run check`、`npm test`，41 模块及 43/43 测试通过。复核提交差异，网关、画布、授权和账本实现的原有路径均无额外改动，原浏览器断言全部保留。见[最终静态检查](final-check.txt)和[最终 Node 输出](final-test.txt)。
- 最终双视口竞态、授权、草稿、目录和冷启动专项均通过。各档四类冲突均为零新提交、零预留。另一标签只改默认时，均由原账户执行并预留 200,000 CNY 微元，保护像素变化 0。32 批冷启动后仍可打开原批次，新增调用 0，总预留 6,400,000 微元。见[最终专项日志](final-targeted.txt)、[结构化结果](final-targeted/targeted.json)和[冷启动截图](final-targeted/history-restart.png)。
- 独立小用例在旧版本的两档视口均确认上一渠道的「试连超时」会残留。新版本在目标渠道和其授权面板顶部均清空旧提示，回来源渠道仍能查看原探测记录。每档只有一次注入目录探测，真实外呼 0。见[旧版结果](notice-stale/notice.json)、[新版结果](notice-scoped/notice.json)和[新版截图](notice-scoped/grant-1280.png)。
- 最终专项首次启动时，因两个自定义输出均位于检出目录之外，候选内缺少供 fixture 使用的 `test-results`。创建该目录后，原样运行双视口和冷启动均退出 0。首次启动错误保留。后续脚手架增加同一目录准备步骤，冻结生产源码未因此改变。见[启动错误记录](final-targeted-setup.txt)。
- 最终结论基于旧候选完整回归和最终提交增量复验。真实供应商外呼 0 次。真实账户、权限、费率、供应商计费与图像质量仍未实测。
