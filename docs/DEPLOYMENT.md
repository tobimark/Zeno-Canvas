# 本机运行与模型配置

## 本机试用

运行 `npm start`，打开 [Zeno Canvas](http://127.0.0.1:4173/)。默认是 Canvas Mock。网关仅监听本机，依赖同源访问。多人或远程部署需要另行加入身份认证、用户隔离、TLS、持久队列与端点授权。

更新项目文件后，在原终端按 Ctrl+C，再运行 `npm start`，然后刷新浏览器。每个网关进程启动时会加载同一份 HTML、前端代码和公开资源，运行中继续服务该版本。提示「当前网关不支持画布调用设置」时，重启正在监听该地址的服务即可加载相应的管理接口。

## 网页管理与本机存储

通过「模型」创建至少 12 个字符的口令。添加渠道并保存 Key，点击「在画布使用」按提示启用当前模型的手动调用。可在「模型选项」停用，也可在「额度与测试」签发次数和金额受限的创作额度。固定样例测试和多方案仍使用预算授权。授权最多 100 次，最长七天。金额以对应币种和最多六位小数填写。测试、创作分别扣额。实际费用由供应商按账户结算。

`local-data/gateway/providers.enc` 使用 scrypt 和 AES-256-GCM。每次保存使用独立 nonce 和同目录原子替换。Windows 对新密文应用当前账户 ACL，POSIX 密文权限使用 `0600`。解锁会话只存在页面内存，关闭或刷新页面后需要重新解锁。手动锁定撤销全部页面会话，单个会话空闲 30 分钟后过期。停用、换 Key、清除 Key 或删除渠道会撤销受影响的授权。

网关共用 `local-data/gateway/` 内的历史任务、测试批次和图像结果。每个数据目录限一个写者。进程重启后在途任务保留预留并记录为远端状态未知。测试批次恢复为已停止，可查询原任务。迁移时完整保留目录，回退前停止批次和网关并锁库。旧版可用 Mock 并查看旧账本，动态渠道需要本版网关。

未提供环境总上限时，以网页授权为准。若明确设置 `ZENO_MAX_PAID_CALLS`，网页与环境路径共同累计。设置为 0 或非法值会关闭全部模型执行。旧的 `ZENO_ONLY_MODEL` 和 `ZENO_MODEL_CALL_LIMITS` 也按相应模板限制动态绑定。环境密钥保持原来的只读配置，网页不会导入到凭据库。以下旧版示例供维护现有环境路径。

本地验收运行 `python tests/browser_provider_admin.py` 与 `python tests/browser_mh01_remediation.py`。脚本自行启动临时回环 fixture，仅返回预制响应。完整的既有浏览器矩阵可用 `python tests/browser_mh01_matrix.py` 执行。体积回归的 PNG 和旧版项目由脚本离线生成，干净检出即可复跑。Node 无运行时依赖。验收工具可用 `python -m pip install playwright` 安装，`CHROMIUM_PATH` 指向本机 Chrome。详见 [整改复验方法](evidence/mh01-r1/README.md)。

## 旧版 Seedream 4.0 免费额度验收

在火山方舟「开通管理 → 视觉模型」核对 `doubao-seedream-4-0-20260415`，确认至少还有两张可用于在线 API 的免费额度。有可抵扣额度时由方舟结算，按量价为 ¥0.20/张。网关控制调用次数，账户抵扣结果以方舟账单为准。

在已经配置 `ARK_API_KEY` 的 PowerShell 终端中，停止旧版 Zeno 服务后运行以下命令。该进程只启用 Seedream 4.0 外部模型，按当前网关账本累计最多接受两次外部调用。

```powershell
$env:ZENO_ONLY_MODEL = "seedream-4"
$env:ZENO_MAX_PAID_CALLS = "2"
npm start
```

终端还没有密钥时，可以用 `$env:ARK_API_KEY = Read-Host "火山方舟 API Key" -MaskInput` 在本机输入。启动后保留该终端，让浏览器通过本地服务执行两项验收。按量价只是费用上限估算，免费额度与实际费用由方舟控制台核对。[官方开通管理](https://console.volcengine.com/ark/region%3Acn-beijing/openManagement) · [官方定价](https://docs.volcengine.com/docs/ark/model-pricing?lang=zh&redirect=1)

## Seedream 5.0 Flash

1. 在火山方舟控制台开通 `doubao-seedream-5-0-flash-260915`。确认账号可调用、额度和计费规则。服务使用北京区 Ark 官方接口。
2. 取得付费授权后，用 PowerShell 7 从工程目录执行。下例将网关账本上的累计授权次数设置为两次，按单张输出公开价 ¥0.12 预计合计至多 ¥0.24。供应商最终账单由账户查看。

```powershell
$env:ARK_API_KEY = Read-Host "火山方舟 API Key" -MaskInput
$env:ZENO_ONLY_MODEL = "seedream"
$env:ZENO_MAX_PAID_CALLS = "2"
npm start
```

服务进程必须从持有上述环境变量的终端启动。浏览器中打开「模型」，查看配置状态。每次有费用的调用会展示供应商、将发送的图片数和预计费用，需要在界面确认。服务端同时验证授权标记和累计次数。若机器上已有占用 4173 的旧进程，可先在原终端停止旧服务。使用其他端口时，可以在同一终端设置 `$env:PORT = "4180"`。

## 启用 OpenAI

配置 `OPENAI_API_KEY`，并按已批准的预算设置 `ZENO_OPENAI_RESERVE_USD`（GPT Image）和/或 `ZENO_TEXT_RESERVE_USD`（GPT-5.4 mini）。各金额为单次预算预留，由操作者估算。OpenAI 实际按用量计费。网关记录预留和供应商请求 ID，界面显示实际费用未知。API 账户额度、组织验证和现行计费规则需由使用者确认。

`ZENO_MAX_PAID_CALLS` 接受 1–100，适用于同一账本内所有供应商的提交总数。失败、取消和超时仍占用授权次数，因为服务端可能已开始执行。网关不会自动重试付费请求。保存到 `local-data/gateway/` 的任务账本在重启后继续生效。请在账本相同的前提下依据新授权提高累计次数。Alpha 网关按单个 Node 进程运行，同一个账本目录只启动一个实例。

同时验收多个模型时，可用 `ZENO_MODEL_CALL_LIMITS` 配置分模型累计上限，例如 `{"seedream-4":10,"seedream":1}`。配置只启用 JSON 对象内列出的模型。每项接受 1–100，提交同时受该模型和全局上限约束。若同时设置 `ZENO_ONLY_MODEL`，启用范围取两者交集。旧配置可继续使用原有的单模型开关。

密钥由终端环境传给后端。优先使用密码管理器或当前终端的临时环境变量；项目文件、截图和交付记录只保存公共参数。通过临时变量配置时，停止服务后可运行 `Remove-Item Env:ARK_API_KEY` 或 `Remove-Item Env:OPENAI_API_KEY`。图像上传暂存在进程内，供应商返回的图片和任务账本写入本机私有目录。带有私有素材的项目备份和网关结果也需按本机文件的方式保管。

## 运行实际验收

先用项目自带示例做一张纯文生图和一次带编辑区及保护区的局部编辑。保存供应商请求 ID、源图、选区、结果、对比截图、运行时间及账单可用性。测试矩阵和案例记录模板见 [Alpha 里程碑](ALPHA_ACCEPTANCE.md)。

多轮与合并验收需要 Seedream 4.0 至少三张可用于在线 API 的免费额度。首轮两次已记录在同一个账本时，将 `ZENO_MAX_PAID_CALLS` 设为 `5` 并重启。运行 `tests/browser_evolution.py` 时使用 `ZENO_EVOLUTION_ACCEPTANCE=seedream-4-three-approved`，脚本只在该模型独占网关且正好剩三次授权时执行。每次编辑成功后写入项目备份，最后的合并与刷新恢复在本机完成。网关计数与免费资源包余额可分别在 Zeno 和方舟查看。

产品图、UI 和人物案例使用 `tests/browser_release.py`。使用 `ZENO_RELEASE_ACCEPTANCE=fixture` 和本地 fixture 服务器可验证四条路径，调用费用为零。真实模式需要事先确认账号额度和授权，且需要首轮杯子与游戏人物 PNG。模式 `three-free` 要求 4.0 恰好剩三次，`three-free-one-flash` 另要求 Flash 恰好剩一次。脚本只向本机端点提交，拒绝误用 fixture 或超出测试范围的供应商配置。项目与像素证据输出到 `local-data/live-alpha-release`。
