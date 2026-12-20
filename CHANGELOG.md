# Changelog

## 0.5.3 — 2026-12-20

> 修复 Host 插件启动失败，补齐官方 RPC 所需的 WebServer 依赖。

- 根因：当前 DSH Plugin Manager 实测 `include:execution-mode` 因 `connection: RPC channels require a WebServer` 进入 failed，导致 `/dsh-execution-mode` 未注册并返回 HTTP 405。
- 修复：Host 插件顶层 `inject` 增加 `webServer`，与 `connection` 一同进入 RPC 注册上下文。
- 新增回归测试，断言 Host RPC 同时声明 `connection` 与 `webServer` 依赖。
- DSH `0.3.0-rc.2` 实测：官方 Plugin Manager 热重载后插件为 active，诊断显示 `rpcRegistered=true` 且已有 RPC 调用；未关闭或重启客户端。未点击切换，避免改动当前会话模式。

## 0.5.2 — 2026-12-19

> 修复 v0.5.1 发布后再次出现的 `HTTP 405` 通道失败。

- 根因：`ctx.inject(['connection'], ...)` 在当前 Host 启动顺序下未可靠触发，导致 `/dsh-execution-mode` RPC 路由未注册，客户端 POST 落到只允许 GET/HEAD 的资源回退路由并返回 405。
- 修复：将 `connection` 放入插件顶层 `inject`，并在 `apply()` 中直接调用 `mountRpc(ctx)`，确保插件激活时 RPC 路由已注册。
- 同步改动 `client.js` 触发 Client HMR 重载；仅修改 Host 文件不会刷新浏览器端模块。
- 热重载后状态日志确认 `host-ready /dsh-execution-mode`、`rpc state`、`rpc client-ready` 恢复，405 消失。
- 自动化测试仍为 31 项全部通过；未重启、未关闭、未刷新 DSH 客户端。

## 0.5.1 — 2026-12-17

> 针对 v0.5.0 发布后仍出现的“自主模式无法切换”做全量复查与收尾。

- 根因复查：Host 官方 RPC 通道代码正确，但浏览器端 Client 模块在仅更新 manifest 后未可靠重载，导致菜单持续显示“Host 通道未连接”。通过 DSH Plugin Manager 官方热重载重新加载插件后，官方 `connection.rpc.call` 链路恢复。
- 菜单错误提示改为显示具体 RPC 错误码，避免只报告笼统的通道失败。
- 真实客户端验收：在同一窗口中实际完成“我是智障 → 原生 → 我是智障”与“话痨 → 寡言 → 话痨”四次切换；按钮、Prompt Section 与状态日志均同步，菜单无 Host 通道错误。
- 未重启、未关闭、未刷新 DSH 客户端；未修改其他插件、Skill、权限或全局配置。
- 自动化测试仍为 31 项全部通过。

## 0.5.0 — 2026-12-15

> 全面兼容性审计与功能升级；基于实际运行 DSH 0.3.0-rc.2，不重启/刷新 DSH/Host，不修改其他插件、Skill、权限或全局配置。

- `engines.dsh` 按实际运行版本最小支持口径设为 `>=0.3.0-rc.2 <0.4.0-0`，覆盖 0.3.0-rc.2、0.3.0 正式版和后续 0.3.x；不再声明未验证的 0.2.x 兼容。
- RPC 改用 DSH 官方 `ctx.connection.rpc.handle` / `rpc.call` 通道，由 DSH 统一执行 Host/Origin 校验和认证，仅 owner 可读写；移除匿名 HTTP 路由与 raw fetch 兜底。
- 决策账本按 task/session/root/agent 严格隔离；模型工具不再接受 `source`、`taskId`、自定义 `id` 或 `verified` 状态。原生问答 waterfall 无法被外部可靠观察，因此不生成用户来源记录，避免伪造。
- 错误恢复改为任务级 tracker：按任务隔离、动态读取重试上限、默认第 3 次失败记录阻塞、成功结果重置计数；不拦截或重放工具。
- 设置项 `autoOrdinaryDecisions`、`assumeForNonCritical`、`continueAfterBlocker`、`activeErrorRecovery` 真正作用于提示词和恢复逻辑；`noProgressRetryLimit`、`ledgerLimit`、保留期动态生效。
- `save-settings` 区分内存保存与磁盘持久化；写入失败明确返回错误；账本清理改为按会话范围。
- 诊断新增真实生效证据：Host/Client/RPC/提示词段落/工具注册/结果事件/持久化/timed 能力；未验证项保持未验证。
- 客户端读取 revision 并轮询同步多客户端状态；菜单加入 ResizeObserver、极端视口 clamp 与卸载保护。
- 菜单项标题与描述改为分行显示，避免在窄菜单中挤成一行。
- 恢复并新增 12 项 v0.5.0 行为测试；全套 31 项通过。
- 真实验证：通过 DSH Plugin Manager 官方热重载插件，Host 注册 `/dsh-execution-mode` RPC 通道，已打开客户端的状态轮询立即恢复；未重启、关闭或刷新客户端。
- 新增 [兼容性矩阵](docs/COMPATIBILITY-MATRIX.md)；三语 README 与技术文档统一版本、下载链接和测试数量。

未验证：真实客户端问答与 timed/pending、跨客户端并发、Timeline/Auto-Resume 实验接口。

## 0.4.1 — 2026-12-10

> UI 回归修复，不回退 v0.4.0 架构；不发布、不推送。

- 修复自主/汇报菜单向下展开导致溢出视口的问题：共用 Hook 默认向上展开，按 trigger 位置与视口可用空间计算方向、宽度、左边距和最大高度。
- 恢复 `ReactDOM.createPortal()`，菜单挂载到 `document.body`，避免输入框父容器的定位、overflow 与层叠上下文影响。
- 使用独立 `triggerRef` / `menuRef`；自主菜单宽 340px、汇报菜单宽 260px、间距 6px、安全边距 8px，高度不足时内部滚动。
- 修复再次点击按钮不能收起、两个菜单可同时展开、外部点击/ESC/滚动处理不完整、菜单内点击被误判为外部点击等问题。
- 补齐 ARIA（haspopup/expanded/controls、menu、menuitemradio、aria-checked）与方向键/Home/End 键盘导航。
- 恢复真实前端交互回归测试：定位、Portal、边缘与窄窗口、缩放/滚动、关闭方式、互斥、RPC 选择与回退、继承状态、卸载清理。
- `docs/ui-preview.html` 更新为当前两按钮/自主菜单向上展开设计，移除旧执行模式界面。

测试：19 项全部通过。真实 DSH 客户端未验证。

## 0.4.0 — 2026-12-10

> 项目重新定位：**不再管理工具如何执行，而是管理 Agent 是否需要用户介入、如何自主推进任务以及什么时候汇报。** 主宣传语：继续！继续！你看着弄！请交付完成版本~

### 退出旧职责
- 删除五种执行模式及输入框按钮、Windows 活动/场景检测、PowerShell 探针、前台租赁/预约/授权、工具风险分类与 Tool Registry/Guidance/Adapters/Broker。
- 删除 WCU/Copylee 专项适配与跨插件提示词覆盖；所有工具恢复原生运行方式。本插件不修改其他插件、Skill、权限或全局配置。
- 明确告知：智能前台、后台优先、强制后台保护不再由本插件提供，请使用各电脑操控插件自身设置。

### 新职责
- 保留四种自主模式与两种汇报模式及其稳定 ID、名称、图标与趣味风格；默认仍为「你看着办 + 寡言」，不覆盖用户已有设置。
- 最高自主模式加入确定性决策分类、推荐项校验、错误分类、无进展计数、阻塞绕行与最终交付报告；不引入额外 LLM 或常驻 Agent。
- 新增 Host 管理的 `decision_ledger`：记录决策来源、依据、假设、风险、状态、验证与阻塞，持久化并设上限；不伪造用户答案或审批。
- 输入框从三个按钮改为两个；设置页只保留默认自主/汇报、五项自主开关、无进展重试上限与账本查看。
- 基于本机 DSH 0.2.3 实证：`ask_user_question` 是 legacy 阻塞工具，无可靠非阻塞结算与来源字段，因此不提供等待时间选项、不抢答、不伪造 AskUserQuestionAnswer。

### 迁移与验证
- v0.3.0 的自主/汇报设置与会话覆盖无损迁移；旧 `mode` 仅在缺少明确自主设置时按既有映射推导；旧状态备份为 `state.v0.3.0.json`。
- 旧执行模式提示词通过 replacement/retirement 撤回，不改写历史会话。
- 自动化测试 13 项全部通过。真实客户端问答链与最终提示词未做实机验证；未重载、刷新或重启 DSH/Host。

## 0.3.0 — 2026-12-10

> 核心定位：工具选择自由，前台权限统一。历史版本，安装包与标签保留。

- 四模块重构（Tool Registry / Tool Guidance / Tool Adapters / Foreground Broker）与工具引导策略；这些能力在 v0.4.0 中已移除。

## 0.2.8 — 2026-12-07

> 历史版本：风险分类、单次前台许可与 WCU 兼容修复；相关能力在 v0.4.0 中已移除。
