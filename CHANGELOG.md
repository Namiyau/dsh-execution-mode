# Changelog

## 0.5.0 — 2026-12-15

> 全面兼容性审计与功能升级；基于实际运行 DSH 0.3.0-rc.2，不重启/刷新 DSH/Host，不修改其他插件、Skill、权限或全局配置。

- `engines.dsh` 扩为 `>=0.2.2-rc.5 <0.4.0-0`，覆盖 0.3.0-rc.x 与 0.3.0 正式版；文档同步为实测版本。
- RPC 改为严格 loopback + 同源 Origin 校验，无 Origin、外部 Origin、DNS rebinding 均拒绝；写操作不再可被本机任意进程调用。
- 决策账本按 task/session/root/agent 严格隔离；模型工具不再接受 `source`、`taskId`、自定义 `id` 或 `verified` 状态。原生问答 waterfall 无法被外部可靠观察，因此不生成用户来源记录，避免伪造。
- 错误恢复改为任务级 tracker：按任务隔离、动态读取重试上限、默认第 3 次失败记录阻塞、成功结果重置计数；不拦截或重放工具。
- 设置项 `autoOrdinaryDecisions`、`assumeForNonCritical`、`continueAfterBlocker`、`activeErrorRecovery` 真正作用于提示词和恢复逻辑；`noProgressRetryLimit`、`ledgerLimit`、保留期动态生效。
- `save-settings` 区分内存保存与磁盘持久化；写入失败明确返回错误；账本清理改为按会话范围。
- 诊断新增真实生效证据：Host/Client/RPC/提示词段落/工具注册/结果事件/持久化/timed 能力；未验证项保持未验证。
- 客户端读取 revision 并轮询同步多客户端状态；菜单加入 ResizeObserver、极端视口 clamp 与卸载保护。
- 恢复并新增 11 项 v0.5.0 行为测试；全套 30 项通过。
- 新增 [兼容性矩阵](docs/COMPATIBILITY-MATRIX.md)；三语 README 与技术文档统一版本、下载链接和测试数量。

未验证：真实客户端问答与 timed/pending、跨客户端并发、Timeline/Auto-Resume 实验接口。未发布、未推送。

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
