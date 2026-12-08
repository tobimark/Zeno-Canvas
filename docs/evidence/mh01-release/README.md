# ZENO-MH-01 交付与验收

**Zeno Canvas 0.2.0-alpha.5** · 实现提交 `3943882`、`9ffa97a` · 2026 年 12 月 8 日

环境为 Windows、Node.js 22.22.2、Python 3.12.1、Playwright 1.65.3、Chrome 158.0.8127.38。

## 可独立复验

1. 用 Node.js 18 或以上版本运行 `npm start`，打开 [本机工作台](http://127.0.0.1:4173/)。默认用 Canvas Mock 跑通 README 的编辑、原图与保护检查。
2. 复验网页管理使用下面的脚本。它会为两档视口各启动一个独立的回环 fixture，创建临时凭据库和账本，关闭后清理这批测试数据。每轮另外启动一套干净实例检查导入。脚本的虚构凭据只发给隔离 fixture。
3. 在工作台顶栏通过「模型」进入渠道、额度与测试、记录。详细操作和旧环境配置迁移见 [README](../../../README.md) 与 [部署说明](../../DEPLOYMENT.md)。

```powershell
npm run check
npm test
python -m pip install playwright
# 使用已安装的 Chrome。若使用 Playwright 自带的 Chromium，可先执行 python -m playwright install chromium。
$env:CHROMIUM_PATH = "C:/Program Files/Google/Chrome/Application/chrome.exe"
python tests/browser_provider_admin.py
```

## 执行结果

| 范围 | 结果与观测 |
|---|---|
| 启动、静态检查、自动测试 | 回环启动成功，40 个 JavaScript 模块通过，41 个测试通过，0 失败，0 跳过。[静态检查](check.txt) · [自动测试](test.txt) |
| Chrome 管理闭环 | 1440×900 和 1280×720 从新库开始，均通过三个渠道、两套方舟 Key、OpenAI 只读目录、授权预览、批次启动和停止、切换、记录、锁库与独立实例导入。金额在授权和用量详情核对，渠道列表和创作栏显示操作状态。[浏览器记录](browser-fixture.json) |
| 每档视口的调用 | 1 次目录读取，5 次本地 fixture 执行。测试渠道样例占用 2 次、0.40 CNY，创作渠道编辑占用 1 次、0.20 CNY，OpenAI 节点创作占用 1 次、0.01 USD。轮换 Key 后批次占用首步 1 次、0.20 CNY，后一步未执行。拒绝执行与刷新查询均无新增调用。 |
| 数据与像素 | 两档均从备份恢复历史结果。源素材哈希一致，画布编辑以及固定编辑样例的保护像素变化为 0。测试批次未改变画布对象和撤销状态。浏览器持久存储、备份、账本及加密文件扫描未发现凭据哨兵。Windows 密文文件 ACL 无继承条目。 |
| 既有浏览器回归 | Smoke、Alpha、Reliability、Integrity、Performance 本机模式通过。Gateway、Reliability、Integrity、Release、Evolution 的 fixture 模式通过。Integrity 扩展模式验证 Blueprint 独立编解码、回写与冷刷新。[回归摘要](regression.md) |
| 真实渠道 | 真实外部模型执行 0 次。账号权限、可用试用资格、生成与编辑实际表现、费用和账单均未验证。官方型号、价格与能力材料见 [模型矩阵](../../MODEL_MATRIX.md)。 |

### 桌面截图

| 场景 | 1440×900 | 1280×720 |
|---|---|---|
| 官方供应商与多渠道 | [截图](providers-1440.png) | [截图](providers-1280.png) |
| 测试授权预览 | [截图](authorization-1440.png) | [截图](authorization-1280.png) |
| 两步测试与额度用尽 | [截图](budget-exhausted-1440.png) | [截图](budget-exhausted-1280.png) |
| 在途停止与未执行步骤 | [截图](batch-stopped-1440.png) | [截图](batch-stopped-1280.png) |
| 画布目标及请求预览 | [截图](canvas-route-1440.png) | [截图](canvas-route-1280.png) |
| 局部编辑的像素对照 | [截图](pixel-compare-1440.png) | [截图](pixel-compare-1280.png) |
| 按原请求查看记录 | [截图](usage-1440.png) | [截图](usage-1280.png) |

### 任务书验收追踪

| 编号 | 预期与结果 | 核验入口 |
|---|---|---|
| A01 | 四种动态模板与原 ID 的尺寸、提示词、参考顺序、蒙版和分流一致。伪造模板、绑定、尺寸和出站字段拒绝。 | `routes.test.mjs`、`grants.test.mjs` |
| A02 | 原扩展独立编解码并可冷刷新。重复 ID 和非法声明拒绝。 | `routes.test.mjs`、`browser_integrity.py` 扩展 |
| A03 | 无环境变量可创建和解锁。失败写入保留旧库，口令错误、冷开、清除凭据、篡改密文和限速已检查。 | `provider-store.test.mjs`、Chrome |
| A04 | 不回显 Key 或口令。供应商错误体与带凭据请求 ID 经服务端过滤。日志证据、目录响应、浏览器持久存储、预览及备份均用虚构哨兵验证。 | `routes.test.mjs`、Chrome |
| A05 | 缺 Origin、外域、错端口、错误 Host、跨站、无会话或已过期请求拒绝。同修订仅一方写入，网页可读取新修订并保留草稿，旧探测不覆盖新渠道。 | `provider-store.test.mjs`、`routes.test.mjs`、Chrome |
| A06 | 无授权、用途不符、跨绑定、篡改金额、到期、撤销、样例注入均被拒。拒绝前后预留不变，注入上游计数为 0。 | `grants.test.mjs`、`test-runner.test.mjs` |
| A07 | 剩 1 次时 10 个请求仅 1 次外呼。同 ID 同内容幂等，异内容 409。重叠授权拒绝，重启保持占用。 | `grants.test.mjs` |
| A08 | A+A 后剩 100,000 微元，A+B+B 后为 0。零额、精度或范围非法、跨币种和分项上限校验通过。 | `grants.test.mjs` |
| A09 | 预留落盘失败无外呼。401、429、超时、取消及恢复用原 ID，准入后已预留保持。第二写者拒绝。 | `grants.test.mjs`、旧网关 Chrome 回归 |
| A10 | 未存草稿不能试连。空目录、错误内容类型、无权限和陌生模型单独处理。方舟试连上游计数为 0。 | `routes.test.mjs`、Chrome |
| A11 | 同名型号独立绑定。调用捕获分别匹配对应账户。新项目默认可变更，锁库、换 Key 和缺失绑定可见，旧结果可读。 | `routes.test.mjs`、Chrome |
| A12 | 切到不兼容模型保留操作和选区，切回可提交。预览与传输用同一计划，模板合约覆盖双参考，源素材哈希和保护像素检查通过。 | `routes.test.mjs`、Chrome 像素对照 |
| A13 | 两步串行，重复启动返回原批次，第三步被额度拒绝。刷新保留历史及占用。 | `test-runner.test.mjs`、Chrome |
| A14 | 手动停止、锁库、撤销、到期、上游限流、中断后重建均停止后续步骤，预留不回退。 | `test-runner.test.mjs`、Chrome |
| A15 | 目录、固定响应、Mock 和实际操作证据分别显示。新渠道真实状态待验证。编辑样例另做最终解码和本机像素检查。 | 模型管理、Chrome 批次报告 |
| A16 | v1、旧计划、旧账本、环境限额和旧扩展回归。伪造授权字段的 JSON 和 `.zeno` 均无法建立授权。 | `routes.test.mjs`、`grants.test.mjs`、Chrome |
| A17 | 两档视口可操作，支持 Escape 与表单焦点。合并、撤销重做、待放置、冲突副本和编辑草稿均已回归。 | 两档截图、`browser_alpha.py`、`browser_reliability.py`、`browser_integrity.py` |
| A18 | 官方出站使用固定端点，拒绝重定向、错误内容类型、超限响应及用户指定主机。含脚本标签的渠道名称在 Chrome 中按文本显示。 | `routes.test.mjs`、Chrome |

## 重大调整与边界

- 继续使用原生 ES Modules、现有 Canonical v1、账本和画布事务。权限字段仅传给网关，项目文件只携带非敏感路由摘要。这样旧项目可以直接读取，导入也不会创建授权。
- 每条渠道的 Key 存在该渠道的加密记录内，避免额外跨渠道凭据引用。单次金额写在授权路由里，余额由现有任务账本计算。配置更新和首次准入均经过同一网关队列。
- 单台电脑可以独立解锁多个页面。任一页面显式锁库会撤销全部会话，测试器停止开始后续步骤。磁盘状态仅保存批次计划和账本记录，重启后按原单查询。
- 自定义 OpenAI 兼容中转地址延期。P0 只开放经核对的官方固定端点，可在同一供应商下用不同 Key 建立多条渠道。方舟主动试连为本机配置检查，OpenAI 目录读取不变更模型能力。
- 新型号按固定能力模板启用。未知型号即使出现在目录也只能保存为候选。账号真实费率、抵扣、权限和模型表现待另有预算授权后核对。
- 样例的上游结果和额度持久化。编辑像素结论在读报告时由浏览器从固定图和原结果重算，关闭页面后仍可复验。准入拒绝即时反馈，只有已准入任务占用调用账本。
- 渠道与创作区域显示型号、资格状态和可用次数。授权确认卡并列呈现上限、总预留与到期时间，单次预留按需展开，记录详情分别列出预留和实际费用状态。官方参考价格保留在模型矩阵。
