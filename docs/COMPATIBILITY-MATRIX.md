# dsh-execution-mode v0.5.3 兼容性矩阵

日期：2026-12-20。证据级别：**实测** = 本机 `cordis_inspect` / `plugin_manager` / 已安装源码；**上游** = GitHub release/master 源码；**未验证** = 需真实客户端或用户配置才能确认。

## 运行环境

| 项目 | 版本 / 状态 | 证据 |
| --- | --- | --- |
| 当前运行 DSH | `0.3.0-rc.2` | 实测 `Runtime.getVersion` |
| 上游最新 release | `dsh-v0.3.0-rc.2`（2026-12-14，prerelease） | 上游 releases API |
| 插件包版本 | `0.5.3` | 本地项目版本 |
| 插件加载 | bundle enabled / Host fiber active、`rpcRegistered=true`、已观察到客户端 RPC 调用 | 实测；本轮未点击切换模式 |
| 配置入口 | 自有 RPC `/dsh-execution-mode`，无 DSH Config schema | 实测 |

## DSH API 兼容性

| 能力 | 0.3.0-rc.2 ～ 0.3.x（实测 rc.2） | v0.5.3 使用方式 | 证据 |
| --- | --- | --- | --- |
| `engines.dsh` | SemVer range；有声明时优先于 peerDependencies；预发布版需与比较器同一 major.minor.patch | `>=0.3.0-rc.2 <0.4.0-0`；用 npm semver 实测 rc.2、0.3.0、0.3.1 通过，0.4.0-0 拒绝 | 上游 + 实测 |
| `systemPrompt.section()` | `name/order/text/interpolate/complete/replacement/retirement`；同名近 scope 胜；replacement/retirement 受支持 | 三个 section：旧执行段撤回、自主、汇报 | 实测 + 上游 |
| `system-prompt/assemble` | waterfall，不能增删工具；0.3.0 语义未变 | 不使用改写器 | 实测 + 上游 |
| `ctx.tools.register/execute` | 0.2.3-alpha.2 起 `setExecutor`→`setRoot`，`getAll` 可用 | 只注册 `decision_ledger` | 实测 |
| `tools/result` / `tools/pre-execute` | result=emit（冻结、隔离 listener）；pre-execute=waterfall | 只监听 result，不拦截工具 | 实测 + 上游 |
| `userQuestions.ask/askTimed/answer` | Service 可用；`user-questions/request` waterfall；timed 需 schema 含 `timeout` | 不注册监听器：外部无法可靠观察真实答案；不抢答、不伪造 | 实测 + 上游 |
| `ask_user_question` 工具 | 当前默认 legacy，schema 无 `timeout`；timed 需 opt-in `mode:'timed'` | 不自动改用户配置；诊断报告 `timedQuestionsAvailable=false` | 实测 |
| approval / plan-review | `approval/request` waterfall；intent 不进 timed 投影，永不 pending | 不自动批准、不绕过 | 上游 + 实测 |
| Agent / Subagent / Fork / Sidechat | `SessionHeader.parentSession/origin/delegationDepth`；`ctx.subagents`；sidechat 实验 | 父子继承按 parentSession；不新建 Agent | 实测 + 上游 |
| Timeline / Auto-Resume | 实验，默认关；Timeline 有 `timeline/installation`、`timeline/priority` Events；Auto-Resume 有 `sessionAutoResume` Service | 不依赖、不修改配置；记录为未启用 | 上游 |
| Web RPC / 鉴权 | `connection.rpc.handle` / `rpc.call`；RPC 注册需要 Connection 与 WebServer 均可注入；Connection 统一执行 Host/Origin 检查与认证；handler 获取 owner principal | Host inject 声明 `connection`、`webServer`；官方通道，仅 owner 可读写，不注册匿名 HTTP 路由 | 本机插件管理器诊断 + 实测 |
| Client Slot / Portal / 主题 | slot 固定 overflow，需 portal 到 body；主题 token 稳定 | 菜单用 `ReactDOM.createPortal(document.body)`，仅用现有 token | 实测 + 上游 |

## 功能状态

| 功能 | 状态 | 说明 |
| --- | --- | --- |
| 四种自主模式 / 两种汇报模式 | 可用 | 8 种组合独立 |
| 决策账本 | 可用（任务级隔离） | 模型只能写 agent 来源；不生成用户来源记录，避免伪造 |
| 错误恢复 | 可用（观察式） | 任务级计数、成功后重置、阻塞记录；不重放工具 |
| RPC 设置与诊断 | 可用 | 严格同源；保存反馈区分内存与磁盘 |
| 任务级身份 | 部分实现 | 基于 turn 边界与 root session；未接 Timeline 实验接口 |
| Timed / pending / 迟到回复 | 未启用 | 当前工具为 legacy，需用户自行 opt-in |
| 跨客户端实时同步 | 部分实现 | 客户端轮询 revision；官方 Session 投影流未直接接入 |
| 真实客户端 UI/问答验收 | 未验证 | 用户自行决定安装与验收时间 |

## 安全边界

- 不修改其他插件、Skill、权限、全局配置；不关闭/刷新/重启 DSH/Host。
- 不伪造用户答案、审批、授权或完成状态；超时不等于同意。
- 不注册 `system-prompt/assemble` 改写他插件段落；不拦截或重放原生工具调用。
- 账本与日志不记录凭据、完整命令或私人窗口标题；失败签名经脱敏哈希。
