# 本机运行与模型配置

## 本机试用

运行 `npm start`，打开 [Zeno Canvas](http://127.0.0.1:4173/)。默认是 Canvas Mock。网关仅监听本机，依赖同源访问。多人或远程部署需要另行加入身份认证、用户隔离、TLS、持久队列与端点授权。

更新项目文件后，在原终端按 Ctrl+C，再运行 `npm start`，然后刷新浏览器。每个网关进程启动时会加载同一份 HTML、前端代码和公开资源，运行中继续服务该版本。提示「当前网关不支持画布调用设置」时，重启正在监听该地址的服务即可加载相应的管理接口。

## Vercel 前端

1. 在 Vercel 导入 GitHub 仓库，将 Production Branch 设为 `main`，Root Directory 使用仓库根目录。仓库里的 `vercel.mjs` 指定静态构建、`/docs/` 路由和同域 API 转发。可以在本机运行 `npm run build:web` 检查 `dist/` 产物。
2. 在 Vercel 项目的环境变量中为 Production 填写 `ZENO_API_ORIGIN`，例如 `https://zeno-demo-api.example.com`。填写已完成云端部署的 **Zeno 网关** 的 HTTPS 来源，地址末尾无需加 `/api`。Preview 另配测试网关。每次更新变量后重新部署，使路由读取新的配置。
3. 把 `ARK_API_KEY` 配在模型网关的服务端环境变量里。上线前在部署域名检查项目保存、刷新、素材上传、模型执行和结果下载，并验证试用会话及额度限制。

Vercel 配置仅部署前端。当前 Node 网关的本机入口仍限定回环地址。上线试用需要先部署支持 HTTPS 来源校验、会话鉴权、工作空间隔离和持久存储的网关。仅部署静态文件也需要网关提供工作空间接口，Canvas Mock 使用同一份项目存储。

## 网页管理与本机存储

通过「模型」创建至少 12 个字符的口令。添加渠道并保存 Key，点击「启用并选用」按提示启用当前模型的手动调用。可用模型可通过「在画布选用」直接切换。可在「模型选项」停用调用，也可在「额度与测试」签发次数和金额受限的创作额度。固定样例测试和多方案仍使用预算授权。授权最多 100 次，最长七天。金额以对应币种和最多六位小数填写。测试、创作分别扣额。实际费用由供应商按账户结算。

1.1 版本使用 Node.js 22.16+。工作空间位于用户级目录，可从「模型 → 数据与存储」查看、备份、校验或安排迁移。凭据使用原 scrypt 和 AES-256-GCM 信封，密文随 SQLite 完整快照保存。原口令继续有效。解锁会话留在内存中，停止服务或锁库即失效。

首次升级时用原浏览器和原地址打开应用，以便读取旧 IndexedDB。旧网关文件与 IndexedDB 保留供回滚。详细路径和跨设备操作见[迁移、备份与回滚](WORKSPACE.md)。

未提供环境总上限时，以网页授权为准。若明确设置 `ZENO_MAX_PAID_CALLS`，网页与环境路径共同累计。设置为 0 或非法值会关闭全部模型执行。旧的 `ZENO_ONLY_MODEL` 和 `ZENO_MODEL_CALL_LIMITS` 也按相应模板限制动态绑定。环境密钥保持原来的只读配置，网页不会导入到凭据库。以下旧版示例供维护现有环境路径。

本地验收运行 `npm run test:browser`。脚本自行启动隔离的本机服务，使用临时工作空间、确定性素材、Canvas Mock 和预制供应商响应。浏览器测试依赖与启动方式见[开发与测试](../README.md#开发与测试)。单独复验渠道和额度时可运行 `python tests/browser_provider_admin.py`。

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

`ZENO_MAX_PAID_CALLS` 可设为 0 关闭外部调用，或设为 1–100 限制同一账本内所有供应商的累计提交总数。失败、取消和超时仍占用授权次数，因为服务端可能已开始执行。网关不会自动重试付费请求。1.1 版将任务账本保存在本机 SQLite 工作空间，重启后继续累计。提高次数前请核对同一账本已有用量和新增授权。同一工作空间只启动一个写入实例。

同时验收多个模型时，可用 `ZENO_MODEL_CALL_LIMITS` 配置分模型累计上限，例如 `{"seedream-4":10,"seedream":1}`。配置只启用 JSON 对象内列出的模型。每项接受 1–100，提交同时受该模型和全局上限约束。若同时设置 `ZENO_ONLY_MODEL`，启用范围取两者交集。旧配置可继续使用原有的单模型开关。

密钥由终端环境传给后端。优先使用密码管理器或当前终端的临时环境变量；项目文件、截图和交付记录只保存公共参数。通过临时变量配置时，停止服务后可运行 `Remove-Item Env:ARK_API_KEY` 或 `Remove-Item Env:OPENAI_API_KEY`。图像上传暂存在进程内，供应商返回的图片和任务账本写入本机私有目录。带有私有素材的项目备份和网关结果也需按本机文件的方式保管。

## 运行实际验收

先用项目自带示例做一张纯文生图和一次带编辑区及保护区的局部编辑。保存供应商请求 ID、源图、选区、结果、对比截图、运行时间及账单可用性。既有用例和记录见[模型能力矩阵](MODEL_MATRIX.md)和[局部编辑案例](LIVE_ALPHA_RELEASE.md)。

多轮与合并验收需要 Seedream 4.0 至少三张可用于在线 API 的免费额度。首轮两次已记录在同一个账本时，将 `ZENO_MAX_PAID_CALLS` 设为 `5` 并重启。运行 `tests/browser_evolution.py` 时使用 `ZENO_EVOLUTION_ACCEPTANCE=seedream-4-three-approved`，脚本只在该模型独占网关且正好剩三次授权时执行。每次编辑成功后写入项目备份，最后的合并与刷新恢复在本机完成。网关计数与免费资源包余额可分别在 Zeno 和方舟查看。

产品图、UI 和人物案例使用 `tests/browser_release.py`。使用 `ZENO_RELEASE_ACCEPTANCE=fixture` 和本地 fixture 服务器可验证四条路径，调用费用为零。真实模式需要事先确认账号额度和授权，且需要首轮杯子与游戏人物 PNG。模式 `three-free` 要求 4.0 恰好剩三次，`three-free-one-flash` 另要求 Flash 恰好剩一次。脚本只向本机端点提交，拒绝误用 fixture 或超出测试范围的供应商配置。项目与像素证据输出到 `local-data/live-alpha-release`。
