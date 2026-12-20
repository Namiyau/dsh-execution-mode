# dsh-execution-mode v0.5.3 测试报告

日期：2026-12-20 · 环境：DeepSeek Harness Desktop `0.3.0-rc.2` / Windows / Node `v24.16.0`

| 检查 | 结果 |
| --- | --- |
| `npm test` | **32 tests：32 passed / 0 failed / 0 skipped** |
| `node --check index.js` | 通过 |
| `git diff --check` | 通过 |
| 真实客户端问答与最终组装提示词 | 未执行；不作通过声明 |
| DSH 客户端 | 修复后通过官方 Plugin Manager 热重载；插件为 active，诊断 `rpcRegistered=true` 且观察到 RPC 调用；未重启或关闭客户端 |
| DSH/Host 重启 | 未执行 |

## v0.5.3 Host RPC 依赖回归

- 修复前 Plugin Manager 实测：`include:execution-mode` 为 `failed`，诊断 `connection: RPC channels require a WebServer`；与客户端 HTTP 405 一致。
- Host `inject` 增加 `webServer`，并添加自动化回归断言，确保 `connection` 与 `webServer` 同时声明。
- 修复后通过官方 Plugin Manager 仅禁用/启用该插件以热重载；当前插件为 `active`，Host 诊断显示 RPC 注册成功，并已有 RPC 调用。
- 未关闭、刷新或重启 DSH 客户端；未通过菜单更改当前会话的模式。

## v0.5.0 新增行为覆盖

- RPC 同源校验：无 Origin、外部 Origin、DNS rebinding 被拒绝；合法同源可用。
- 任务级 tracker 隔离、动态上限、成功重置；账本跨任务读/改/阻塞结算全部被拒绝。
- 工具 schema 不再暴露 `source`、`taskId`、`id`；模型记录恒为 `agent` 来源与 `decided/unverified` 状态；无用户来源伪造。
- 设置保存即时影响提示词与恢复逻辑；磁盘持久化失败明确反馈；旧账本按 scope 保留。
- 诊断输出 Host/Client/RPC/Prompt/工具/事件/持久化与 timed 能力证据。
- 恢复前端交互测试：Portal、向上展开、窄窗、resize、关闭、互斥、RPC、继承、卸载。

真实客户端问答、timed/pending、跨客户端并发与 Timeline/Auto-Resume 未验证，原因见兼容性矩阵。

## 覆盖内容

- 四种自主模式、两种汇报模式及 8 种组合的提示词独立性；原生模式不注入自主提示。
- 普通技术决策与必须用户介入问题的语义分类；推荐项只信机器可读字段，不被“推荐/继续”字样影响。
- 错误分类、失败签名、无进展上限 3 次与证据重置。
- 决策账本：来源、状态、验证、替代、阻塞分离与报告一致性。
- v0.3.0 设置与会话迁移：明确自主设置优先、旧 `mode` 映射、备份文件、幂等性。
- 模拟 Host：仅注册两个 Prompt Section 与 `decision_ledger`，不注册 tools/pre-execute、tools/execute 或 system-prompt/assemble。
- 决策工具的 record/update/list/report/blocker 生命周期；子 Agent 会话归属。
- 无进展只记录阻塞，不取消工具、不弹窗。
- 客户端注册：恰好两个输入框按钮，无旧执行模式按钮。
- 交付报告基于账本事实，分别陈述实际验证、模拟验证与未验证。

## v0.5.2 RPC 注册验证

- 具体错误：`transport failure for /dsh-execution-mode/client-ready: HTTP 405`，说明 POST 落到只允许 GET/HEAD 的资源回退路由，Host RPC 路由未注册。
- 修复后将 `connection` 放入插件顶层 `inject`，并在 `apply()` 中直接注册 `ctx.connection.rpc.handle('/dsh-execution-mode', ...)`。
- 通过 Plugin Manager 官方热重载后，状态日志确认 `host-ready /dsh-execution-mode`、`rpc state` 与 `rpc client-ready` 恢复。
- 自动化测试 31 项全部通过；未重启、未关闭、未刷新客户端。

## v0.5.1 真实切换验证

- 在同一 DSH 客户端窗口中实际打开自主与汇报菜单，菜单内不再显示“Host 通道未连接”。
- 自主模式由“我是智障”切到“原生”，按钮与 Prompt Section 同步更新；随后恢复为“我是智障”。
- 汇报模式由“话痨”切到“寡言”，按钮与 Prompt Section 同步更新；随后恢复为“话痨”。
- 状态日志确认 `set-autonomy native/autopilot` 与 `set-reporting quiet/talkative` 均由 RPC 成功写入，且 `rpc state` 持续轮询。
- 菜单错误提示改为显示具体 RPC 错误码，便于后续定位。

## v0.4.1 UI 回归覆盖

- 自主/汇报菜单默认向上展开，左边距与按钮对齐，宽度分别为 340/260px，视口不足时自动切换方向并限制最大高度。
- Portal 挂载到 `document.body`；窄窗口与低高度场景不越界。
- 窗口 resize 重新定位；页面滚动、外部点击、ESC、再次点击 trigger 均可关闭；菜单内部点击不会误关。
- 两个菜单互斥；选项选择调用对应 RPC；子 Agent 继承状态下选项禁用；组件卸载后事件监听清理。
- `docs/ui-preview.html` 已更新为当前两按钮与向上展开设计，不再展示旧执行模式。独立 Playwright 浏览器验证了静态预览：正常窗口菜单向上展开且完全在视口内；420×360 窄窗口下自动固定到视口左上角且内部滚动，边界检查通过；深色/浅色配色下元素结构正常。该检查针对静态预览页，不等同真实 DSH 客户端交互验证。

## v0.5.0 真实客户端验证

- 运行环境：DSH Desktop `0.3.0-rc.2`，插件通过 `link:D:/swf临时/dsh-execution-mode` 安装。
- 通过 Plugin Manager 官方热重载（先禁用再启用 bundle）加载当前本地代码，**未重启、未关闭、未刷新客户端**。
- Host 日志出现 `host-ready`（`/dsh-execution-mode` 官方 RPC 通道注册成功）；已打开客户端随后持续产生 `rpc state` 与 `rpc client-ready` 调用，说明官方 `connection.rpc.call` 链路恢复。
- 由于当前会话的桌面工具拒绝向 DSH 主窗口注入输入，未执行真实鼠标点击验收；菜单选择 RPC 路径由 `client-interaction.test.mjs` 覆盖，Host RPC/权限由 `v050.test.mjs` 覆盖。
- 热重载期间本会话收到一次自主/汇报提示词 retirement 与重新注册通知；未修改用户设置，未影响会话内容。

## 明确未验证

- 真实 `ask_user_question` 交互、审批、计划审阅与迟到回复在客户端的最终表现。
- 旧会话在真实组装后的提示词撤回效果；仅通过 replacement/retirement 源码机制与本地注册检查验证。
- 跨任务、多会话真实并发与上下文压缩后的账本追溯。

本次未关闭、刷新或重启 DSH 客户端，未重启 Host；通过官方 Plugin Manager 热重载了本插件自身，未修改其他插件、Skill、权限或全局配置。

---

# 历史报告

- v0.3.0 / v0.2.8 的测试记录见对应 Git 标签与 Release；其中工具执行与前台相关结论已不适用于 v0.4.0。
