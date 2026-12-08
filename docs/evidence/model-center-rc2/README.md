# RC.2 模型配置验收

版本 `1.0.0-rc.2`。黑绿渠道面板重写，侧栏列出已保存的渠道和可添加的供应商，右侧提供凭据、连接检查、模型与使用入口。模型高级选项和测试预算按需打开。

## 变更与迁移

手动创作从模型行的「在画布使用」进入。首次确认对当前渠道和型号启用调用，后续由操作者从画布发起。Key 保存和权限启用均无生成请求。停用、换 Key 或更换影响路由的配置会收回权限。旧授权与账本沿用现有格式。具有预算的旧授权继续受原次数和金额控制。为某个模型签发创作额度时，该模型切换为额度约束。

样例测试和多方案比较继续使用额度。手动调用仍记入记录，实际费用为未知。语法和单元测试覆盖会话隔离、错误绑定拒绝、停用与重启互通相关路径。 [协议](../../PROVIDER_SPEC.md#rc2-手动画布调用) · [本机部署](../../DEPLOYMENT.md)

## 复验

使用 Windows、Node 22、Python 3.12、Playwright 和本机 Chrome。测试中的供应商 Key 为虚拟值，响应来自注入 fixture，真实外部模型调用为 0 次。

```powershell
npm run check
npm test
$env:PYTHONUTF8 = '1'
$env:CHROMIUM_PATH = 'C:/Program Files/Google/Chrome/Application/chrome.exe'
npm run test:rc
python tests/browser_provider_admin.py
python tests/browser_mh01_batch_recovery.py
python tests/browser_mh01_remediation.py
```

使用已配置 Playwright 的 Python 环境。普通运行通过 `npm start` 打开回环地址，用 Canvas Mock 复现 README 示例。新配置体验由 `tests/browser_model_center.py` 在 1440 × 900 和 1280 × 720 验收。

| 场景 | 验收项目 |
|---|---|
| 添加并保存渠道 | 官方与兼容模板、Key 写入、只读目录、模型参数、渠道切换，两档视口 |
| 启用画布调用 | 取消确认零调用，确认后仍零调用，主动执行一次后记为创作，费用未知 |
| 停用、换 Key 与预算模式 | 关闭后拒绝新请求，跨绑定和过期修订拒绝，试用额度与手动配置彼此独立 |
| 原有流程 | 单图编辑、保护区、固定样例、在途停止、原单恢复、多方案、视频及历史记录 |

通过记录见 [61 模块语法检查](check.txt)、[58 项 Node 测试](node.txt)、[RC 浏览器回归](rc.txt)、[README 示例](start.txt)、[上一轮审计回归](previous-audit.txt)、[窄屏批次账本](batch-recovery-1280.json) 和 [宽屏批次账本](batch-recovery-1440.json)。

额外执行了基于 Mock、注入 fixture 和扩展适配器的 12 项 Chrome 矩阵。首次在共享工作目录运行时，两个本机用例遇到网关数据目录被占用。复验使用仅含源码、测试和资源的独立副本。该副本的 104 个受跟踪文件与提交 `e200b33` 对应文件一致。 [独立副本测试结果](matrix-local-fixture-extension.json)

[渠道面板 · 窄屏](channels-1280.png) · [渠道面板 · 宽屏](channels-1440.png) · [兼容渠道](compatible-1440.png) · [固定样例停止](batch-stopped-1440.png)

真实上游响应、账户权限和账单仍需在获得预算授权后单独验证。方舟模板的「测试连接」为本机配置校验。
