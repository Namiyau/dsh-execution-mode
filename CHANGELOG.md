# Changelog

## 0.3.0 — 2026-12-10

> 核心定位：工具选择自由，前台权限统一。基于 v0.2.8（`77c055d`）重构，不关闭/刷新/重启 DSH/Host，不修改其他插件、Skill、权限或全局配置。

### 架构
- 新增 Tool Registry（工具能力目录）、Tool Guidance（统一引导）、Tool Adapters（版本感知适配）、Foreground Broker（前台许可与资源锁分离）四个模块，复用既有 policy/store/activity/Gate/Guard/Lease/modeRevision/Prompt Section。
- 设置页新增“工具引导策略”：原生引导 / 统一引导（默认）/ 精简引导；可随时切回原生。诊断展示已发现工具、状态、引导来源与协调状态。
- 恢复有界任务级前台许可选项：允许本任务使用前台 / 仅允许此次操作 / 继续后台尝试 / 跳过该部分；许可绑定模式版本、工具、时限，任务结束/模式切换/取消即失效。
- 使用官方 `systemPrompt.section()` 与 `system-prompt/assemble` waterfall，仅协调已验证的 WCU 0.6.x `Browser-first policy` 一句，保留原生操作知识与安全规则；不清空 `mcp:wincu` 或 `computer-use:guide`。

### 验证
- 自动化测试 103 项中 97 通过、6 跳过、0 失败。新增四模块、任务级许可、原生引导协调与模拟 Host 生命周期测试。
- 完整版本与能力边界见 [兼容性报告](docs/COMPATIBILITY.md)。真实客户端 WCU/Copylee 前台 UIA 与跨插件端到端行为未验证；本会话观察到 DSH 自动推送更新后的最终提示词，未主动刷新或重启 DSH/Host。

## 0.2.8 — 2026-12-07

> 已完成实现与自动化验证；未进行真实客户端 WCU UIA/前台操作验证，也未重载或重启 DSH/Host。

### 风险分类与授权边界

- 风险统一为 `background` / `conditional` / `foreground` / `unknown`。未知 MCP 按工具/Schema 身份 fail closed，不扫描任意参数字符串；`app_call` 仅按目标工具身份分类。
- WCU 每次读取当前进程 PID 与 profile 的路由设置；区分严格后台与 quiet 模式下可能回退前台的条件风险。`Start-Process` 检查嵌套 PowerShell 子命令；`browser_evaluate` 可能弹出窗口/对话框的代码归为 conditional。
- `conditional` / `unknown` 不弹出许可窗口并拒绝。显式用户许可仅适用于一个具体工具调用；派发前取消不会调用下游执行体。`execution_mode` 仅保留 `status`，移除 `request_foreground`。
- 原生 app/page 授权保持独立。`tools/result` 记录归一化后的最终结果；仅在元数据字段明确提供时报告 `actualChannel`，否则为 `unreported`。诊断不记录窗口标题或易碰撞 ID。

### 范围与验证

- 不改变既有执行模式名称、UI 按钮/样式、场景保护、自主模式或汇报模式。
- 自动化测试 96 项中 90 通过、6 跳过、0 失败；未做真实客户端 WCU UIA/前台验证，本轮未重载或重启 DSH/Host。

## 0.2.7 — 2026-12-06

### 与 Yu-tao-Li 电脑操控插件兼容

已只读核实本机实际加载：**dsh-computer-use-win 0.6.6**（提交审查版本 0.6.7 / `7a7ea4c`），实际 `settings.json` 为 `desktopTarget: "quiet"`、`browserFirst: true`、全部工具启用。按 v0.6.6 与 v0.6.7 的实际 `catalog.mjs`、`server.mjs`、`policy.mjs`、`windows-uia.ps1` 语义分类，而不是按工具名或 README。

- **严格后台**（不弹窗）：
  - `click` / `double_click` + `dispatch:"background"`：PostMessage，失败返回 `background_unavailable` 并建议另行前台调用，不会在本次调用中自动升级。
  - `keypress` + `dispatch:"background"`：仅单字符 WM_CHAR；和弦/功能键直接报错。
  - `type_text` + `method:"background"`：WM_CHAR，无剪贴板、无前台。
  - `set_value` + `fallbackType:false`：仅 ValuePattern/EM_REPLACESEL。
  - `invoke` + `fallbackClick:false`，或 `action` 为 `expand` / `collapse` / `scroll_into_view`。
  - `close_window` / `move_window`（`activate` 被忽略）。
  - `launch_app` + `desktop:"background"`（隐藏桌面）。
  - 浏览器页面通道：`browserTab`、`t...:数字`、`t...:address`、`new-tab`、`b...:new-tab`、`b...:connect`、`b...:library-*`（v0.6.7 新增）。
- **优先后台但可能内部回退前台**：`click` 默认元素（UIA 失败后 SendInput）、元素 `scroll`、`type_text method:"auto"`、默认 `invoke`（fallbackClick）、默认 `set_value`（fallbackType）、`launch_app` 未指定 desktop（隐藏桌面不可用时回退当前桌面）。这些按前台风险处理，仍受当前执行模式限制。
- **明确前台**：坐标点击、默认双击、默认按键、`type_text clipboard/sendinput`、`focus`/`move`/`drag`/`activate_window`。
- **激活与工作方式**：`activate:true`、`focusMode:"main"` 按前台；读取实际 `desktopTarget`，`fast` 模式下 Yu-tao-Li 会给输入动作加 `activate:true`，因此按前台；`hyperv` 为已隔离虚拟机，按后台（不占用本机前台）。
- **batch**：合并顶层 `browserTab/windowTitle/processId/nativeWindowHandle/activate` 与每个 `steps[].arguments`，逐项分类；全部后台才放行，出现前台/未知按实际风险处理；桌面 batch 中的页面元素判为未知。
- **浏览器/隐藏桌面/VM**：页面坐标不等于桌面坐标；隐藏桌面只做 UIA/窗口消息；不缓存窗口归属，不猜测过期句柄，不把整个 wincu 工具组加白名单。
- **诊断**：新增只读的 Yu-tao-Li 版本/工作方式探测，日志记录 `channel`（browser/desktop/hidden/vm/workflow）、`fallback`（none/possible/unknown）、`wincu` 工作方式和拒绝原因；确认弹窗显示通道、回退风险、确认来源和许可范围。
- 未修改 Yu-tao-Li、其设置、全局工作方式、虚拟机或浏览器授权；未重启其服务。

### 测试

- 回归测试增至 **91 项**（90 通过 + 1 项 `semver` 检查本机跳过）。
- 新增 Yu-tao-Li 兼容测试：v0.6.6 语义表、v0.6.7 library targets、fast/hyperv 工作方式、batch 合并、实际安装 catalog 的浏览器 ID 对照、只读版本/模式探测；Host 生命周期覆盖三种执行模式下的严格后台调用、自动升级检查、VM 隔离和诊断字段。

## 0.2.6 — 2026-12-06

### 智能模式：场景优先

- 重写 `sceneOf()`、`classifyActivity()`、`decideForeground()`：智能模式先判断“当前是否适合打扰”，再考虑鼠标键盘频率。
- 普通办公、编程、浏览网页、聊天、查看 DSH：允许必要的前台操作，不再因为持续输入弹窗。
- 无人值守（系统空闲）：需要前台时直接执行。
- 游戏（含窗口化/无边框）、影音、会议/通话、演示、屏幕共享、自定义保护应用：默认静默保护，优先后台，不弹窗。
- 环境检测失败或工具风险未知：返回带指引的拒绝（先核实执行通道、寻找后台替代），不默认弹窗阻塞任务；未知风险不会被当作安全。
- 其他受管会话正在使用前台：有限等待后拒绝并建议后台，不询问用户。
- 执行中进入受保护场景：监控在安全边界中止当前自动前台调用，停止新的前台派发并重新路由。
- 新增设置：普通软件活跃时“允许必要前台/持续活跃时也保护”；受保护场景“静默后台/确实需要时询问”；屏幕共享开关；自定义保护进程；输入频率窗口（真正影响采样窗口）。

### 修复重复申请前台

- 新增按根会话（含子 Agent）保存的任务级拒绝状态：选择“继续后台尝试”或“跳过该部分”后，本任务内不再弹窗。
- 拒绝状态覆盖不同工具、不同参数和子 Agent，不能通过更换调用绕过。
- 任务结束或用户主动切换执行方式后清除；允许前台会刷新当前任务的显式许可。

### 前台许可与资源互斥

- 把“用户授权”“实际执行”“前台资源占用”分开：授权不再长期占用资源锁，只有真实派发期间才占用。
- 新增派发前预约（15 秒未派发自动释放并记录 `allowed-not-dispatched`），修复并发放行与派发之间的竞争窗口。
- 等待用户回答不再持有全局决策互斥锁；其他会话占用时在锁外有限等待。
- 许可到期不再中止正在执行的前台动作：运行中自动续期，结束后再按最新状态处理。
- 派发前重新检查模式、任务拒绝、资源占用与最新场景；过期许可不会继续生效。
- 保留 `modeRevision`、协作式取消、turn/end 与异常清理。

### Windows 场景检测

- `scripts/activity.ps1` 新增：窗口覆盖比例、显示器数量、Windows 媒体会话播放状态、摄像头/麦克风占用（注册表 CapabilityAccessManager）、应用名摘要。
- 媒体会话与设备占用做短时缓存，避免每 2 秒重复查询；查询失败明确标记 `mediaSupported:false`。
- 游戏不再仅凭 Steam/进程名判断：需要全屏或足够大的窗口；会议不再仅凭 Teams/飞书进程名：需要摄像头/麦克风、会议标题或全屏证据。
- 不截屏、不记录键盘内容、不保存窗口标题；诊断只保留元数据。

### Agent 输入识别

- `createInputTracker()` 改为按会话记录；`effectiveIdle()` 区分当前会话模拟输入、其他会话模拟输入和真实用户输入。
- 在 `tools/execute` 生命周期内开始/结束追踪，而不是只在授予许可时标记；旧基线会过期并重置。

### 前台申请与诊断

- 确认弹窗显示：当前任务、具体原因、工具、确定/仅风险、后台替代与无法后台的原因、当前前台进程/场景/依据、许可范围。
- `request_foreground` 增加 `operation`、`background_alternative`、`background_blocked_reason`；缺少具体原因时不弹窗，要求 Agent 先重新评估。
- 诊断日志关联同一次调用：风险/证据、活动/场景、申请/许可/拒绝/排队、派发阻断、执行成功/失败/取消；不记录标题、凭据或完整命令。

### 测试

- 回归测试增至 **81 项**（80 通过 + 1 项 `semver` 检查本机跳过）。
- 新增：任务级拒绝与子 Agent 绕过、未派发预约释放、无人值守直接执行、窗口化游戏/媒体/摄像头会议静默保护、检测失败/未知风险不重复询问、弹窗原因与许可范围、诊断关联、Windows 探针字段与并发采样、按会话输入追踪。
- 真实 Windows 探针实测通过（窗口元数据、显示器数、媒体会话、摄像头/麦克风字段）。

## 0.2.5 — 2026-12-05

### 修复潜在问题

- **未知 MCP 桌面动词**：未知 MCP 工具名含 `window/activate/foreground/focus/desktop/mouse/keyboard/click/type/drag/scroll/input/sendkeys` 时归为未知，不再因为“没有坐标参数”被当作后台。
- **UIA 回退真实前台**：
  - wincu `set_value` 可能回退为 focus-and-type，桌面目标改为未知（浏览器页面元素仍后台）。
  - wincu `type_text` 的 `auto`/`clipboard` 在非 Win32 编辑上会借用窗口粘贴，桌面目标改为未知；`method:'background'` 仍后台，`sendinput` 仍前台。
  - wincu `dispatch:'background'` 在目标丢弃消息时会重试前台，桌面目标改为未知；浏览器页面通道仍后台。
- **本地匿名 RPC 边界**：在 loopback 基础上增加同源 Origin 校验（跨站页面 403）；`set-mode`/`set-autonomy`/`set-reporting` 只接受仍然存活的会话（`unknown-session`），并限制 sessionId 长度。
- **旧 RPC 响应覆盖新状态**：客户端 state 请求增加序号，只有最新响应能写入 UI；慢响应或上一会话的响应会被丢弃。
- 保留原有插件兼容性、状态持久化与轻量资源模型；未新增定时器或后台轮询。

### 新增独立汇报模式

- 第三个输入框工具栏按钮（`conversation.input.left`，id `execution-reporting`，order 42），只显示图标，单击在两种模式间切换，悬停显示当前模式与切换说明。
- **寡言（Quiet）**：减少非必要过程文字，专注完成任务；只在重要风险、真正阻塞、必须授权和最终交付时说明；不得掩盖风险。
- **话痨（Talkative）**：开始时简述目标与方向；在重要阶段完成、发现问题、修复错误、测试和验收时主动汇报；汇报后直接继续，不等待回复；不重复、不逐条播报工具调用、不把内部思考当进度。
- 汇报模式按会话保存，支持工作途中实时切换、Host 状态确认、失败回退和子 Agent 实时继承。
- 切换汇报模式不修改执行方式/自主模式，不撤销前台许可，不递增 modeRevision，不取消运行中的工具。
- 三个 Prompt Section 独立（order 2990 / 2991 / 2992）；汇报策略在下一次组装生效，不中断当前推理。
- 设置页新增“新会话默认汇报模式”，默认寡言；旧配置迁移为寡言。
- 不拦截工具日志、安全审批和必要错误；不增加定时 LLM 请求、额外 Agent 或消息生成系统。

### 测试

- 回归测试增至 **77 项**（76 通过 + 1 项 `semver` 检查本机跳过）。
- 新增：5×4×2 共 40 种组合的提示词独立性、汇报模式独立切换、子 Agent 汇报继承、跨站 Origin 拒绝、未知会话拒绝、客户端汇报按钮单击切换、旧响应丢弃。
- 行为验证：同一多步任务分别以寡言/话痨策略运行真实子 Agent，比较中途消息数量与内容；详见 TEST-REPORT。

## 0.2.0 — 2026-12-04

### 执行方式与自主模式解耦（双轴）

- **执行方式**（原有五模式）完整保留：随意 / 智能 / 前台 / 后台优先 / 强制后台；工具路由、活动检测、前台许可、Guard、modeRevision、实时切换、子 Agent 继承全部不变。
- **自主模式**（新增四模式）：原生 / 商量着来 / 你看着办 / 我是智障。
  - 原生：不注入任何自主提示词，不干预 DSH 提问策略。
  - 商量着来：允许有价值的需求讨论和重要设计决策；禁止流程性审批。
  - 你看着办：普通技术决策自主处理，仅真正必要时询问。
  - 我是智障：面向无人值守，最大程度自主推进，非关键阻塞跳过并继续。
- `lib/policy.js`：新增 `AUTONOMY_IDS` / `AUTONOMY_MODES` / `normalizeAutonomy` / `buildAutonomyPrompt` / `autonomySummary`；`AUTONOMY_RULES` 与模式侧重从执行提示词中彻底移出，执行提示词不再包含自主段落。
- 新增共享自主规则：简单任务直接执行；复杂任务自主设计、规划、实施；禁止“是否批准设计/计划/开始执行/继续下一阶段”；普通技术决策自行判断；出错自行修复；非关键不确定性合理假设；只在缺必要信息、必须人工授权、重大不可逆风险或确实无法继续时询问；用户明确“先讨论/暂不实施”时严格遵守；不绕过 DSH 安全审批、不伪造授权。
- 新增任务复杂度适配、目标导向、执行效率与防过度工程化规则：简单任务（打包 ZIP、整理文件、改一处代码、跑一条命令）直接完成，不写设计文档/实施计划/规格说明/额外工具；复杂任务才自主拆解规划；优先复用现有代码与成熟工具；不擅自扩大范围或增加用户未要求的抽象、配置层、兼容层、测试矩阵；验证强度与任务风险匹配；以实际交付为准。
- 自主模式越高，越强调独立决策、简单可靠、持续推进和实际成果，但不得牺牲必要质量、安全、授权与用户明确约束。
- 两个维度独立存储、独立 RPC、独立 Prompt Section（order 2990 / 2991）：
  - `set-autonomy` 不修改执行模式、不 bump modeRevision、不撤销前台许可、不取消正在运行的工具。
  - `set-mode` 不修改自主模式。
  - 子 Agent 实时继承两个维度，且都不能单独切换。
- 随意 + 原生 = 唯一完全无干预组合；其余任意组合至少注入一个提示词段落。
- 旧配置迁移：v0.1.6 会话按其执行模式推导自主模式（casual→native、smart/background-first→your-call、foreground→collaborative、force-background→autopilot），保留原有行为；新安装默认 `随意 + 你看着办`。
- 新用户默认：`defaultMode: casual` + `defaultAutonomy: your-call`。
- 未拦截 `ask_user_question`、未伪造用户回答、未自动删除或修改其他用户的技能、未绕过后台优先的前台确认与强制后台限制。
- 新增第二个输入框工具栏按钮（`conversation.input.left`，id `execution-autonomy`，order 41），沿用现有视觉；两个按钮分别显示当前状态。设置页新增“新会话默认自主模式”。
- 未新增第六种执行模式，未开发技能管理系统，未重写 Superpowers。

### 测试

- 回归测试增至 **72 项**（71 通过 + 1 项 `semver` 范围检查在本机跳过）。
- 新增：20 种执行×自主组合的提示词独立性、执行/自主独立切换、自主切换不撤销前台许可、子 Agent 双轴继承、随意+原生透明、旧配置迁移、双按钮注册与自主按钮交互。
- 行为验证（真实子 Agent + 注入 Autopilot 策略）：ZIP 打包、文件整理、普通代码修改三个简单任务均直接完成、0 次提问、无设计文档/计划/额外工具；详见 TEST-REPORT。

## 0.1.6 — 2026-12-04

### 与五种模式联动的自主执行策略

- 在 `lib/policy.js` 新增共享的 `AUTONOMY_RULES` 与按模式的 `AUTONOMY_MODE_RULES`，由现有 `buildPrompt()` 注入；随意模式仍返回空字符串，完全透明。
- 所有受管模式统一遵循：简单任务直接执行；复杂任务自主设计、规划、实施；禁止“是否批准设计/计划/开始执行/继续下一阶段”这类流程性询问；普通技术决策自行判断；出错自行排查修复；非关键不确定性合理假设推进；只在缺少必要信息、必须人工授权、重大不可逆风险或确实无法继续时询问；用户明确“先讨论/暂不实施”时严格遵守。
- 明确保留安全边界：不绕过 DSH 安全审批、不伪造用户回答或授权；`ask_user_question` 工具保持可用，只通过提示词减少无意义提问，避免工具被拒绝后反复重试。
- 模式侧重：
  - **智能**：按任务复杂度、决策重要性、用户活跃度调整；用户不活跃时尽量自主推进。
  - **前台**：允许重要设计偏好、视觉/体验取舍、必须本人操作的人机协作；禁止流程性审批。
  - **后台优先**：高度自主，技术方案/顺序/测试/修复自行决定，前台确认规则不变。
  - **强制后台**：面向无人值守，最大程度自主分析、规划、开发、测试、排错、修复、交付；局部受阻跳过并继续，最后汇总。
- 修正公共提示词中的前台确认描述：改为按模式生成（`FOREGROUND_CONFIRMATION`），前台模式不再错误声称“会自动请求用户确认”，智能/后台优先/强制后台各自描述真实行为，并明确前台确认只针对真实屏幕/键鼠占用，不代表设计或计划审批。
- 自主执行随 `modeRevision` 实时切换：下一次提示词组装生效；子 Agent 通过既有实时继承获得同一策略。
- 未新增模式、UI、技能管理系统或工具；未修改 DSH 核心、其他插件或技能原文。

### 测试

- 回归测试增至 **67 项**（66 通过 + 1 项 `semver` 范围检查在本机跳过）。
- 新增：五种模式的自主执行关键词、流程性审批禁令、模式侧重、前台确认与实际行为一致性；模式切换后提示词更新；子 Agent 继承自主策略；随意模式仍为空提示词。

## 0.1.5 — 2026-12-04

### 兼容正式版 DSH 0.2.2 与开发版 0.2.3

- `engines.dsh` 从 `^0.2.3-alpha.2` 放宽为 `>=0.2.2-rc.5 <0.3.0`。DSH 的兼容性检查是
  `semver.satisfies(runtime, range, { includePrerelease: true })`，因此正式版 `0.2.2-rc.5` 与开发版
  `0.2.3-alpha.2` 都会被接受；`0.3.0` 起仍被拒绝。
- 修复子 Agent 识别：DSH 的会话头字段是 `delegationDepth`（0.2.2 与 0.2.3 一致），此前读取的
  `header.depth` 在真实运行时不存在，导致子 Agent 被当作 Fork 处理。现在读取
  `delegationDepth ?? depth`，子 Agent 的实时继承、禁止单独切换、父变更撤销子许可才真正生效。
- 修复系统提示词的会话解析：0.2.2 的 `AssembleContext` 没有 `session` 字段，只传 `{ agent, scope: agent }`；
  现在按 `session → agent.session → scope.session` 依次解析，旧版也能按会话应用模式。
- 逐项核对 0.2.2-rc.5 的真实 API 后确认可用：`systemPrompt.section`、`tools/pre-execute`、
  `tools/execute`（允许替换 signal）、`tools/result`、`tools.guard`、`tools.register` 的
  `output { schema, render }`、`agent/created`、`agent/error`、`session/event`、`session/disposed`、
  `sessions.get/list`、`userQuestions.ask`、`webServer.register`（0.2.2 没有路由鉴权，`auth` 字段被忽略）、
  客户端 `conversation.input.left` / `settings.section` / `slots` / `locale` / `connection`。
- 0.2.3 才有的 `PromptSection.replacement` / `retirement` 在 0.2.2 上会被忽略：模式切换后新约束仍会追加，
  只是不会替换旧提示词文本。

### 测试

- 回归测试增至 **66 项**：新增 `engines.dsh` 范围测试、0.2.2 提示词上下文（`agent`/`scope`）解析测试、
  `delegationDepth` 与 `depth` 回退识别测试；原有子 Agent 用例改用真实字段名。

## 0.1.4 — 2026-12-03

### 会话内实时模式切换

- 新增 `modeRevision`：每次有效模式变化递增本会话版本；子 Agent 的版本令牌同时组合父链版本。
- 切换模式立即使旧确认请求、排队中的确认/决策、临时前台许可和已放行但未派发的调用失效：
  - 打开的确认请求通过 `AbortController` 取消，并在回答后再次校验版本，旧弹窗即使被回答也不能重新授予权限。
  - 排队等待互斥锁/确认的操作在获得执行权时校验版本，版本变化直接拒绝并提示按最新模式重试。
  - 临时许可绑定版本；版本变化后 `activeLease` 立即撤销。
  - 已放行的前台调用带版本标签；`tools/execute` 发现版本变化时立即 abort 协作式 signal。
- 正在执行的动作在安全边界结束：所有前台调用都安装可协作取消的 `AbortSignal`，模式切换时 abort；不强制终止不响应取消的工具，只停止后续前台派发。
- 模式切换无需结束当前任务：后续 `tools/pre-execute` 立即读取最新模式，动态提示词在下一次组装时更新。
- **子 Agent 严格实时继承**：`depth > 0` 的子会话始终跟随父会话当前模式，忽略自身旧覆盖；`set-mode` 返回 `subagent-inherits`，UI 菜单项禁用并显示继承说明。Fork（depth 0）仍是独立会话，创建时快照父模式。
- 按钮生效反馈：`已生效`（✓ 短暂显示）、`等待当前动作结束…`（… 轮询 Host 的 pending 状态）、`切换失败`（! + 错误码并回退到 Host 确认值）。
- 父会话切换模式会主动撤销所有子 Agent 的前台许可、确认请求和已放行调用；无需子 Agent 结束任务。
- 重新选择当前模式不会无谓作废旧许可；修改默认模式只作废实际受影响的会话。

### 工具路由与风险分类

- 提示词消除 Playwright 与 DoYourWeb 的已有标签页冲突：**新建标签页/常规网页用 Playwright；已有标签页接管用 DoYourWeb**，DoYourWeb 不可用时 Playwright 兜底。
- 不再把 `app_*` 固定归入 Copylee：Copylee 只描述前台软件/可视化能力；DoYourWeb 等插件的 `app_*` 按真实目标判断（读取/查询后台，GUI 操作按模式），未知 GUI 形状的 `app_*` 归为未知。
- 修正 Yu-tao-Li 目标语义：
  - `browserTab` + 页面坐标 / 页面元素 / `t…:` 页面 ID = **浏览器通道，后台**；
  - 省略 `browserTab` 或 `browserTab:"desktop"` 的 `x/y` = **真实桌面坐标，前台**；
  - `launch_app` 的 `desktop:"background"` = 隐藏桌面，后台；`current`/省略 = 用户桌面，前台。
- UIA/批量：`double_click` 仅 elementId、`invoke` 默认 `fallbackClick:true` 归为未知；`batch`/`testCase` 递归检查，页面 tab 的批量操作归后台，桌面 click/clickText/invoke 归未知。
- 未知 MCP：带 `browserTab`/`desktop`/坐标/窗口/元素参数或 browser/page/tab 名称的归未知；普通无界面 API 仍后台。
- 浏览器通道读取真实参数：`browser_act.steps[].op` 写入证据；Playwright 保持页面后台、headed/focus 前台、不可读代码未知。
- GUI 脚本补充 `Invoke-Item`、`wscript/mshta`、`start notepad`、`notepad/explorer` 命令、Python GUI 库等证据；普通 `git/npm/node/tsc/python`、文件操作、无界面 API 不受影响。
- 修正 `mcp__unknown__browser_*` 被通用 `browser_` 分支误判为后台的问题（仅非 MCP 的 DoYourWeb 原生 `browser_*` 直接归浏览器通道）。

### 智能模式

- `cordis.patch.yml` 默认空闲阈值同步为 **15 秒**。
- 保留 `idle/light/active/high/unknown` 与 10 秒输入频率；偶尔移动鼠标/查看输出不阻止前台。
- 决策继续综合任务前台必要性、当前模式和最新活动；用户持续活跃时先评估后台，确实需要才询问；区分自动许可与用户明确许可。
- 随意模式仍完全透明：空提示词、不声明工具、不启动活动/历史采样、不限制工具。

### 测试与交付

- 回归测试增至 **62 项**，新增运行中切换、旧确认/旧许可竞争、排队失效、在途 abort、pending 反馈、子 Agent 严格继承、父变更使子确认失效、子 Agent 父缺失时忽略旧用户覆盖、同模式不误伤、默认模式变更、Wincu 页面坐标/隐藏桌面、app_* 归属、未知浏览器 MCP 等用例。
- 新增 React/jsdom 用例验证按钮 `pending → effective` 状态。
- 未修改 DSH 核心、其他插件/MCP/技能；未重启 DSH 客户端/Host。

## 0.1.3 — 2026-12-03

### 活动判断

- 活动状态从 4 级扩展为 5 级：`idle` / `light` / `active` / `high` / `unknown`；智能模式允许 `idle` 与 `light` 直接使用前台。
- 默认空闲阈值从 60s 改为 **15s**；新增最近 **10s 输入频率**窗口，结合最近输入时间与输入次数判断，避免偶尔移动鼠标或查看 DSH 输出长期阻止前台。
- 新增 Smart 会话的低频历史采样（每 2–2.5s 一次，仅窗口元数据），首个前台决策不再只有“最近一次输入”。
- 场景识别需要佐证：Steam、飞书、Teams、`javaw` 等进程名单独不再判定为游戏/会议；需要全屏、会议标题关键词或专门播放器/游戏进程等组合证据。未知全屏窗口按活动等级处理，不再一律 `high`。
- 自定义保护应用仍按用户意图判定为高干扰；保护开关可分别关闭游戏/影音/会议/演示。
- 保留 Agent 模拟输入掩码；前台操作前强制刷新活动状态。
- 智能模式的自动许可在执行中检测到持续活动/高干扰时撤销，并通过 `tools/execute` 安装可协作取消的 `AbortSignal`；用户明确许可不会因用户仍活跃而反复撤销。

### 工具路由与风险分类

- 取消“Yu-tao-Li 是所有后台浏览器任务首选”的提示词倾向；改为按任务适用性排序：Playwright Extension（常规网页/新标签页/前后台验收）→ Puppeteer/Playwright Core/CLI（项目测试、Three.js/WebGL、Headless）→ Yu-tao-Li（Windows 软件后台与后台浏览器备用）→ Copylee（前台软件/可视化）→ DoYourWeb（接管已有标签页，新建备用）→ Native Shared Browser（内嵌预览）。
- 提示词明确：现有技能或插件偏好（chrome-playwright-preferred、wincu browserFirst）与任务适用性冲突时，以任务适用性和当前模式为准；未修改这些插件或技能。
- `lib/policy.js` 按真实参数重写工具风险分类：
  - `app_call` 按目标 MCP/CLI 判断，只读调用为后台、GUI 目标为前台、不可判断为未知，不再一律前台。
  - Yu-tao-Li 区分 `elementId`（后台 UIA/页面）、屏幕 `x/y`（真实指针）、`browserTab + elementId`（页面后台）、`activate`/`dispatch`；`double_click` 的“后台投递未验证”按未知；`invoke` 默认 `fallbackClick:true` 按未知，`fallbackClick:false` 才按后台；`set_value` 按后台；`type_text` 区分 sendinput/background/焦点未知。
  - 递归检查 `computer_batch.actions`、Wincu `batch` 的 `steps` 与 `testCase.operation`。
  - Playwright 不再一律后台：`browser_run_code_unsafe` 按代码证据（headed/launch/focus/页面专用/文件名不可读），`browser_evaluate` 检查 focus/bringToFront；普通 CDP 页面操作仍为后台。
  - 未知 MCP 按参数形状判断：带桌面参数/headed 文本才升级风险，普通 API 调用保持后台。
  - Headless 脚本识别更细：`headless:false`/`--headed`/`--ui` 为前台；无显式标志的 Playwright/Puppeteer 默认 headless；Selenium 默认可见；普通 `git/npm/node/tsc/python` 不受影响。
  - Guard 异常在强制后台模式下 **fail closed**，不再默认放行。

### 授权与会话

- 前台许可区分 `auto`（智能模式自动）与 `explicit`（用户明确允许）；只有自动许可会因持续活动撤销。
- 父会话切换模式后，已有子 Agent 通过实时父链解析同步受新约束；子会话自己通过 UI 设置的模式优先。
- 前台互斥：跨会话决策互斥 + 会话级前台租约 + 同会话并发串行；避免多个 Agent 同时争抢真实鼠标键盘。
- UI 写入失败时回退到上一次 Host 确认的模式并显示“模式未保存”，不再让界面与 Host 状态不一致。
- 随意模式保持透明：空提示词、不声明 `execution_mode` 工具、不启动活动采样/历史采样、不限制工具。

### 其他

- 插件本地 RPC 改为 loopback-only 的匿名路由（无敏感数据），避免桌面壳与浏览器 Cookie 处理差异导致设置页一直“加载中”；设置页增加重试与具体错误码。
- 设置页空闲阈值默认 15s；旧版本未改动的 60s 默认值自动迁移为 15s，显式自定义值保留。
- 新增 50 项回归测试、实时活动采样脚本、CHANGELOG 与本测试报告。
- 未修改 DSH 核心、其他插件、MCP 配置或技能正文；未重启 DSH 客户端/Host。

## 0.1.2 — 2026-12-03

- 修复 WebServer 路由鉴权迁移（DSH 0.2.2+ 移除 `connection.requestRejection`），菜单实时活动行恢复。
- 非随意模式触发按钮去掉灰色选中底框，活动行移到菜单顶部。
- 设置页增加重试与错误码；客户端增加 raw fetch 兜底。

## 0.1.1 — 2026-12-03

- 修复原始工具 JSON Schema 的 `required` 形态导致 Host 行激活失败（`JsonSchemaError`）。
- 新增工具 Schema 回归测试。

## 0.1.0 — 2026-12-03

- 首个版本：五模式输入框选择器、动态提示词、Windows 活动检测、前台确认、强制后台 Guard、设置页与诊断日志。
