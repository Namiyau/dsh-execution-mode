<p align="center">
  <img src="docs/banner.zh.png" alt="dsh-execution-mode：继续！继续！你看着弄！请交付完成版本~" width="100%">
</p>

<h1 align="center">dsh-execution-mode</h1>

<p align="center"><b>继续！继续！你看着弄！请交付完成版本~</b><br>
轻量自主执行与汇报控制插件。</p>

<p align="center">
  <b>简体中文</b> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.5.3-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.3.0--rc.2-6b7280?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-32%20passed-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases">下载（最新已发布版）</a> ·
  <a href="docs/technical.md">技术文档</a> ·
  <a href="docs/COMPATIBILITY-MATRIX.md">兼容性矩阵</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="TEST-REPORT.md">测试报告</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">反馈</a>
</p>

---

## 核心定位

### v0.5.0 兼容性审计

- 基于实测 DSH `0.3.0-rc.2`，`engines.dsh` 为 `>=0.3.0-rc.2 <0.4.0-0`（预发布范围已用 npm semver 核对）；不再声明未验证的 0.2.x 兼容。
- RPC 改用 DSH 官方 `ctx.connection.rpc.handle` / `rpc.call` 通道：DSH 统一鉴权与原产地校验，移除匿名 HTTP 路由与 raw fetch 兜底；仅 owner 可读写。
- 决策账本按任务/Session/Agent 严格隔离；模型只能记录 `source:'agent'`。由于原生问答 waterfall 无法被外部可靠观察，本插件不生成用户来源记录，避免伪造。
- 错误计数按任务隔离，默认第 3 次同类失败即记录阻塞；成功结果会重置当前任务计数。
- 设置即时影响提示词与恢复行为；保存时区分“内存已改”与“磁盘已持久化”。
- 诊断显示 Host/Client/RPC/Prompt/工具/事件/持久化的实测证据；未验证项明确标注。
- DSH 0.3.0-rc.2 的 `ask_user_question` 仍为 legacy（无 `timeout`）；timed/pending 需要用户自行 opt-in，本插件不伪造答案、不绕过审批。

**本插件不再管理工具如何执行，而是管理 Agent 是否需要用户介入、如何自主推进任务以及什么时候汇报。**

Yu-tao-Li、Copylee、DoYourWeb、Playwright 等工具已经具备自己的前后台执行、输入保护和授权机制。自 v0.4.0 起本插件退出工具执行管理，避免重复实现和插件间冲突。

> 升级必读：旧版提供的智能前台、后台优先、强制后台保护不再由本插件提供。请使用各电脑操控插件自身设置。本插件不接管、不修改其他插件、Skill、权限或全局配置。

## 四种自主模式

- **原生**：完全保留 DSH 原有提问、审批与决策方式；汇报模式仍可独立生效。
- **商量着来**：重要需求取舍和体验设计可以讨论，普通实现与排错自主完成，不做流程性批准。
- **你看着办（默认）**：普通技术决策、依赖选择、任务拆解与修复策略自主完成；必要时才询问。
- **我是智障**：面向无人值守，自主决策、合理假设、记录账本、主动纠错、局部阻塞绕行，并最终交付。

## 两种汇报模式

- **寡言（默认）**：专注执行，普通决策、假设与修复统一记录，任务结束时集中汇报；重要风险与阻塞不会被隐藏。
- **话痨**：开始说明方向，重要阶段、关键决策、问题、切换方案、修复和验收时简短汇报，然后继续。

两种维度独立，形成 4×2 共 8 种组合。输入框只保留自主模式与寡言/话痨两个按钮。

## 自主决策与安全边界

最高自主模式会对普通技术选择题自主决策：有明确机器可读推荐项且符合任务边界时优先采用；没有推荐项时按简单可靠、容易回退、复用现有代码、副作用少的原则选择。

以下情况保留用户介入：DSH 原生安全审批、扩大权限、密码/验证码/登录、费用与购买、不可逆数据修改、超出任务范围的重要操作、用户明确要求等待的事项、无法推断且会改变核心成果的需求。无人值守时优先寻找合法替代方案；没有替代则记录阻塞并推进其他独立工作。

当前 DSH 0.3.0-rc.2 的 `ask_user_question` 仍为 legacy 阻塞工具（无 `timeout`）；timed/pending 需要配置 opt-in，且超时不等于同意。因此本插件**不伪造用户答案**，而是用提示词分层 + `decision_ledger` 工具记录真实决策。原生问答 waterfall 无法被外部可靠观察，本插件不生成用户来源的账本记录。

## 决策账本与交付

`decision_ledger` 记录重要决策的 ID、时间、任务/Session/Agent、问题、选项、选择、来源（Agent/用户/原生工具）、依据、假设、风险、可逆性、状态与验证结果；阻塞单独记录。状态区分已决定、已实施、已验证、未验证、被替代与已撤销。账本随插件状态持久化，避免上下文压缩后丢失。

同类无进展错误默认连续 3 次后记录阻塞并切换方案；设置可调整 1–10。新证据出现时可继续，不是所有工具调用的硬性上限。

最终交付报告基于账本与实际结果，分为完成情况、重要自主决策、自动修复与调整、合理假设、未完成事项及阻塞、验证结果；不虚构次数、成功率或测试结果。简单任务简短总结即可。

## 从 v0.3.0 升级

- 保留用户已有自主模式、汇报模式与默认设置；旧的 session `mode` 仅在缺少明确自主设置时按既有 `AUTONOMY_FROM_MODE` 推导。
- 旧执行模式按钮消失；旧提示词段落通过正式的 replacement/retirement 机制撤回，不改写用户历史会话。
- 旧状态文件会自动备份为 `state.v0.3.0.json`，支持回退。
- 包 ID、存储目录、RPC 命名空间与插件标识保持不变。

验证：32 项自动化测试全部通过；v0.5.3 补齐 Host RPC 所需的 `webServer` 注入依赖，修复插件启动失败导致的 405。官方热重载后插件 active、RPC 已注册并收到客户端调用；未重启或关闭 DSH 客户端，也未改变当前会话模式。timed 提问与跨客户端并发未实机验证。详见[测试报告](TEST-REPORT.md)与[兼容性矩阵](docs/COMPATIBILITY-MATRIX.md)。
