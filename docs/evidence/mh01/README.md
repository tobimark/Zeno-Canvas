# MH-01 · 现状验收记录

2026-12-08，Zeno Canvas 0.2.0-alpha.4 @ e678b1d。Windows，Node 22.22.2，Python 3.12.1，Playwright 1.65.3，Chrome 158.0.8127.38 无头模式，独立浏览器上下文。仅验证已有产品。新增管理功能仍待开发。

| 实际运行 | 结果与观测 |
|---|---|
| npm start | 默认回环 4173 启动成功。沙箱内浏览器未产出，外部 Chrome 访问沙箱端口超时。同主机另启临时服务后完成下列浏览器验证 |
| npm run check | 28 个 JS 模块全部通过语法检查 |
| npm test | 24 通过，0 失败，0 跳过。含合约、授权、并发幂等、重启额度、取消超时、像素和完整性 |
| python tests/browser_alpha.py | 1440×900 和 1280×720。示例矩形、笔刷、保护椭圆、区域绑定、项目约束、预览与 960×660 Mask 下载、Mock 编辑、合并、归档恢复、导入导出、刷新、撤销重做及旧库迁移通过 |
| python tests/browser_integrity.py，local | 草稿期间正式导出不变，修订号 6→7，拖动取消、共享素材恢复和损坏导入拒绝通过。[原始结果](integrity-local.json) |
| python tests/browser_gateway.py | fixture-server 返回固定响应。原生蒙版编辑和刷新、Flash 生成、4.0 编辑和生成、结构节点通过 |
| python tests/browser_integrity.py，extension | fixture-extension 的 blueprint 协议回写、请求 ID 和冷刷新通过。[原始结果](integrity-extension.json) |

Mock 编辑改变 81,335 像素，本地合并改变 70,056 像素。两次保护像素均为 552,250，变化均为 0。外部模型请求 0，未验证账号、付费能力及真实结算。截图中的「未启用」反映本轮禁用外部调用的环境。

[当前模型窗口，1280×720](alpha-models.png) · [Mock 编辑对照，1440×900](alpha-edit-inspector.png)

## 复现

使用已安装 Playwright 的 Python 和 Chrome。设置 CHROMIUM_PATH 指向 Chrome，ZENO_SCREENSHOTS 和 ZENO_R2_OUTPUT 分别指向 test-results 下独立目录，避免覆盖已有截图。服务和测试须处于同一个回环网络。每组分别启动、执行、停止。

1. 运行 `npm run check`、`npm test`。令 PORT 为 4287，ZENO_MAX_PAID_CALLS 为 0，CANVAS_URL 为 `http://127.0.0.1:4287/`，启动 `node server.mjs`。运行表中 alpha 和 local，用默认 ZENO_R2_MODE。
2. 保留相同端口，改用 `node tests/fixture-server.mjs`，运行 gateway 脚本。该服务注入内存响应和独立临时账本。
3. 将 PORT 与 CANVAS_URL 端口同改为 4288，启动 `node tests/fixture-extension.mjs`，令 ZENO_R2_MODE 为 extension，运行 integrity 脚本。两种测试服务均须通过脚本的 fixture 响应头检查。

[开发验收](../../ZENO-MH-01_TASKS.md)
