# dsh-execution-mode 技术说明

> v0.3.0 已实现并完成自动化验证；以下说明本版本行为。其余编号章节为历史说明。用户向介绍见 [README](../README.md)。

## v0.3.0：统一执行策略

- 架构：`lib/registry.js`（Tool Registry）、`lib/guidance.js`（Tool Guidance）、`lib/adapters.js`（Tool Adapters）、`lib/broker.js`（Foreground Broker）。Host 仍以 `tools/pre-execute` / `tools/execute` / `tools/result`、Lease、Mutex、modeRevision 与 Prompt Section 为准。
- 工具目录按会话实际可见工具生成，区分可用、已安装未启用、已启用未连接、Lazy、CLI/库与未知；Playwright Core 与 Puppeteer 不是 DSH 工具。
- 引导策略 `native` / `unified`（默认） / `concise`。统一引导使用官方 section + waterfall，只协调 WCU 0.6.x `mcp:wincu` 中 `Browser-first policy` 一句，不清空原生段落；切换策略或卸载后恢复。
- 适配器按 WCU quiet/fast/hyperv/浏览器/隐藏桌面与 Copylee collab/efficient/quiet/background 读取真实路由，而非按工具名推断前台。
- Broker 支持单次与有限任务许可；任务许可绑定 revision、工具与时限，与真实前台资源锁分离。任务结束、取消、模式切换立即失效。
- 自动化测试：103 项中 97 通过、6 跳过、0 失败。真实客户端 UIA 与跨插件端到端未验证。详见 [兼容性报告](COMPATIBILITY.md)。

## v0.2.8：风险、授权与结果

| 风险 | 含义 | 门控 |
| --- | --- | --- |
| `background` | 严格后台，不会回退到真实前台 | 按后台调用处理 |
| `conditional` | 可能因工具/工作方式回退到前台（如 quiet 回退） | 拒绝，不弹许可窗 |
| `foreground` | 有明确前台影响 | 按现有执行方式与许可规则处理 |
| `unknown` | 目标或通道无法可靠判定 | fail closed：拒绝，不弹许可窗 |

- MCP 目标依据工具/Schema 身份分类；未知目标 fail closed。不得扫描任意参数字符串来推断工具风险。
- `app_call` 使用目标 MCP/CLI 工具身份分类，不使用自由文本 `arguments` 作目标识别。
- WCU 每次读取当前进程 PID 与 profile 的路由设置；严格后台与 quiet 模式下可能回退前台的操作分别归入 `background` 与 `conditional`。`Start-Process` 检查嵌套 PowerShell 子命令；`browser_evaluate` 可能开窗/弹出对话框的代码归为 `conditional`。
- 显式用户许可只覆盖一个具体工具调用，不延伸到其他调用。派发前取消使用 Host 规范取消路径，不进入下游执行体；`execution_mode` 工具仅保留 `status`，移除 `request_foreground`。
- `tools/result` 记录归一化后的最终结果。只有元数据字段明确提供通道时才设置 `actualChannel`；否则记录 `unreported`。诊断不记录窗口标题或易碰撞 ID。
- app/page 原生授权仍由对应工具单独执行。既有模式名称、UI 按钮/样式、场景保护、自主/汇报模式不变。
- 自动化测试：96 项中 90 通过、6 跳过、0 失败。未验证真实客户端 WCU UIA/前台操作；本轮未重载或重启 DSH/Host。

## 1. 架构总览

插件是独立的 DSH bundle，零运行时依赖：

```text
index.js        Host：三个 Prompt Section、Gate、Guard、许可/互斥、RPC、活动采样
client.js       客户端：conversation.input.left 三个按钮 + settings.section 设置页
lib/policy.js   纯策略：模式、提示词、活动分类、工具风险、场景
lib/activity.js PowerShell 探针、10 秒历史窗口、Agent 输入掩码
lib/store.js    设置 / 每会话三轴 / 诊断日志的原子持久化
scripts/activity.ps1  Windows 原生活动采样
```

Host 不 import `@deepseek-ai/*`，所以本地链接安装也能加载。

## 2. 三个独立轴

| 轴 | 状态字段 | 提示词 Section | order |
| --- | --- | --- | --- |
| 执行方式 | `mode` | `dsh-execution-mode` | 2990 |
| 自主模式 | `autonomy` | `dsh-execution-mode-autonomy` | 2991 |
| 汇报模式 | `reporting` | `dsh-execution-mode-reporting` | 2992 |

- 每个 Section 只读取自己轴的会话状态；切换任一轴不会改写另外两个 Prompt。
- 执行方式为 `casual` 时返回空串；自主模式为 `native` 时返回空串；汇报模式两种都会返回一段简短约束（默认 `quiet`）。
- 因此“随意 + 原生”只保证这两个轴不注入，不是整个插件完全无提示词。

## 2.1 场景优先的智能模式（v0.2.6）

智能模式先判断“当前是否适合打扰”，再决定前台：

| 条件 | 决策 |
| --- | --- |
| 受保护场景（game/video/meeting/presentation/share/custom） | 默认静默拒绝前台，建议后台；设置为 ask 时才询问；autopilot 始终静默 |
| 工具风险 unknown | 拒绝并提示先核实执行通道/后台替代，不弹窗 |
| 活动检测失败（unknown） | 拒绝并提示跳过非关键操作，不弹窗 |
| 系统空闲 | 允许，自动许可 |
| 普通办公/编程/浏览/聊天 | 允许，自动许可；不因持续输入弹窗 |
| 普通软件活跃 + smartNormalPolicy=protect | 静默保护（或 ask） |
| 其他会话占用前台 | 有限等待后拒绝并建议后台 |

- 拒绝状态按根会话保存：`taskDenials`，覆盖不同工具/参数/子 Agent；turn/end 或用户切换执行方式清除。
- 允许状态是显式/自动许可；派发前还会重新检查任务拒绝、模式和场景。
- 场景证据：前台窗口/进程/类名/全屏/覆盖比例、媒体会话播放状态、摄像头/麦克风占用、会议/共享标题、自定义保护列表。进程名单独不构成保护场景。

## 3. 会话状态与继承

- 会话条目：`{ mode, source, autonomy, autonomySource, reporting, reportingSource }`。
- `source` / `autonomySource` / `reportingSource`：`user`（用户显式）、`inherit`（跟随父会话）、`migrate`（旧版本迁移）。
- 子 Agent（`header.delegationDepth > 0`）沿父链实时解析，忽略自身旧覆盖；Fork（depth 0）在创建时快照父状态，之后独立。
- 旧配置迁移：
  - v0.1.2 字符串会话 → `mode + user`；
  - v0.1.6 → 按执行模式推导自主模式（casual→native、smart/background-first→your-call、foreground→collaborative、force-background→autopilot）；
  - v0.2.0 → 补 `reporting: quiet`（`migrate`）。
- 新安装默认：`casual + your-call + quiet`；`settingsVersion` 4。

## 4. modeRevision

- 每个会话有一个 revision 令牌；子 Agent 的令牌组合父链版本。
- 有效的**执行方式**切换会 `bumpRevision` 并作废：打开的前台确认、排队操作、临时前台许可、已放行未派发的调用；在途前台调用收到协作式 `AbortSignal`。
- **自主模式 / 汇报模式**切换不递增 revision、不撤销许可、不取消工具；只在下一次提示词组装生效。
- 用户切换执行方式还会清除任务级拒绝（taskDenials）和未派发预约。
- 重新选择当前模式不递增 revision；修改默认模式只作废实际受影响的会话。

## 5. 前台许可、互斥与 Guard

- 许可类型：`auto`（智能模式自动）与 `explicit`（用户明确允许）。
- **授权与占用分离**：许可只是“可以做”，真正的资源锁是 foregroundOccupancy，只在 tools/execute 到结果期间持有；foregroundReservations 是派发前 15 秒预约，未派发会自动释放并记录 allowed-not-dispatched。
- 等待用户回答时不持有全局决策互斥锁；其他会话占用时在锁外有限等待。
- `auto` 在活动达到 `active/high` 时撤销；`explicit` 不因用户仍活跃而反复撤销。
- 许可绑定会话、任务与 modeRevision；`turn/end`、`agent/error`、会话销毁、执行方式切换、TTL 到期都会失效。
- 许可到期时若正在执行前台动作，会续期而不是中止；动作结束后再按最新状态处理。
- 跨会话决策互斥 + 会话级租约 + 同会话并发串行；另一个会话占用前台时拒绝并提示稍后重试。
- `ctx.tools.guard` 在强制后台模式下同步拒绝前台/未知风险，异常时 fail closed。
- `ctx.on('tools/pre-execute')` 做完整决策与确认；`tools/execute` 负责协作式取消与 stale 检查。
- **不是系统沙箱**：只对可识别的受管工具与有明显证据的 GUI 脚本生效。

## 6. 工具风险分类

按真实参数与目标语义分类，不只看名字：

- Copylee：截图/等待后台；点击/键入/按键/滚轮前台；`app_type` 带 UIA 元素后台，`mode:keys`/坐标前台。
- `app_call`：只读/`--help` 后台；GUI 目标前台；无法判断未知。
- wincu：
  - `browserTab` + 页面坐标/页面元素 = 浏览器通道后台；
  - 无 `browserTab`（或 `"desktop"`）的 `x/y` = 真实桌面指针前台；
  - `launch_app` `desktop:"background"` 后台，`current`/省略前台；
  - `invoke` 默认 `fallbackClick:true` 未知，`false` 后台；
  - `set_value` 桌面目标未知（可能 focus-and-type），页面元素后台；
  - `type_text` `background` 后台、`sendinput` 前台、`auto`/`clipboard` 桌面未知；
  - `click` `dispatch:'background'` 桌面未知（可能重试前台）；
  - `double_click` 仅 elementId 未知。
- Playwright：页面操作后台；`browser_run_code_unsafe` 按 headed/launch/focus 判断；不可读代码未知。
- 未知 MCP：无桌面参数且无 browser/page/tab 语义后台；带桌面参数、桌面动词（window/activate/focus/desktop/mouse/…）或 browser/page/tab 名字未知；只读前缀（list/get/…）仍后台。
- 脚本：`git/npm/node/tsc/python` 后台；显式 headed/可见 GUI 前台；Playwright/Puppeteer 无标志默认 headless。

## 6.1 Yu-tao-Li 电脑操控兼容（v0.2.7）

本机实际加载：`dsh-computer-use-win 0.6.6`，`settings.json` 为 `desktopTarget: quiet`、`browserFirst: true`。审查版本 0.6.7（`7a7ea4c`）与 0.6.6 的差异只有浏览器 library targets 和 data path；执行语义一致。

| 通道 | 判据 | 风险 |
| --- | --- | --- |
| 严格后台 | click/double_click + dispatch:background、keypress + background、type_text + method:background、set_value + fallbackType:false、invoke + fallbackClick:false 或 action=expand/collapse/scroll_into_view、close_window/move_window、launch_app + desktop:background | background |
| 页面通道 | browserTab（非 desktop）、t...:数字、t...:address、new-tab、b...:new-tab、b...:connect、b...:library-* | background |
| 隐藏桌面/VM | launch_app desktop:background；desktopTarget=hyperv | background |
| 可能回退前台 | 默认元素 click、元素 scroll、type_text auto、默认 invoke、默认 set_value、未指定 desktop 的 launch_app | foreground（fallback possible） |
| 明确前台 | 坐标点击、默认双击、默认按键、type_text clipboard/sendinput、focus/move/drag/activate_window、activate:true、focusMode:main、fast 模式输入动作 | foreground |


- `wincu.js` 只读探测临时控制目录的 `settings.json`（15 秒缓存）和 profile 里的 package.json（60 秒缓存），得到版本、desktopTarget、workMode、browserFirst；失败时 `available:false`，分类退回参数语义。
- `fast` 模式：Yu-tao-Li 的 modeArgs 给输入动作加 activate:true，因此严格后台参数也按前台。`hyperv`：操作在来宾内，按后台。
- batch 合并顶层目标与 steps[].arguments 后逐项分类；桌面 batch 中的页面元素判为未知；全部后台才放行。
- 不缓存窗口归属，不猜测过期句柄；隐藏桌面的 UIA/窗口消息按严格后台参数工作，真实键鼠不被自动升级。
- 诊断记录 channel（browser/desktop/hidden/vm/workflow）、fallback（none/possible/unknown）、wincu 工作方式；弹窗显示通道、回退风险和确认来源。

### 6.2 工具生态兼容矩阵（v0.2.7）

| 工具 | 风险分类（代码层） | 提示词路由建议 | 源码 / 模拟测试 | Windows 实机验证 |
| --- | --- | --- | --- | --- |
| DeepSeek Harness | 平台本身，不参与分类 | 平台 | 运行中 | 当前 Host 运行中 |
| Playwright MCP | 已实现：页面通道后台；evaluate 的 focus/fullscreen、run_code_unsafe 代码按风险 | 已覆盖 | 已覆盖（policy 用例） | 本轮未执行 |
| Playwright | 已实现：脚本默认 headless 后台，显式 headed 前台 | 已覆盖 | 已覆盖（脚本用例） | 本轮未执行 |
| Puppeteer | 已实现：同上 | 已覆盖 | 已覆盖（脚本用例） | 本轮未执行 |
| DoYourWeb | 已实现：browser_* 页面后台；browser_act GUI 检测；app_* 安全网 | 已覆盖 | 已覆盖（browser_* 用例） | 本轮未执行 |
| Yu-tao-Li Computer Use | 已实现：v0.2.7 通道级（严格后台/可能回退/明确前台） | 已覆盖 | 已覆盖（0.6.6/0.6.7 兼容用例 + 实际 catalog） | 只读核实版本/Schema，未执行 UIA/PostMessage |
| Copylee Computer Use | 已实现：computer / computer_batch 参数级；app_* 按语义 | 已覆盖 | 已覆盖（Copylee 用例） | 本轮未执行 |
| Native Shared Browser | 已实现：browser-lane 页面后台 | 已覆盖 | 已覆盖（browser-lane 用例） | 本轮未执行 |

- 风险分类是代码层约束；提示词只是工具选择建议，不保证某个工具一定被使用。
- 所有工具均为可选，不是依赖；不安装任何一个，插件仍可独立工作。
- 实机验证列如实区分“已只读核实 Schema”和“已执行真实操作”；本轮没有执行真实 UIA/PostMessage/浏览器联调。
- 不绕过各工具的原生授权：浏览器连接、文件上传、页面登录、圈画确认、页面/文件授权仍由对应工具负责；没有官方合作或原生集成声明。
## 7. 活动模型

- 五级：`idle / light / active / high / unknown`。
- 默认空闲阈值 15 秒；输入频率窗口由 activityWindowSec 配置并真正用于 createActivityHistory。
- 受保护场景优先于输入频率：游戏/影音/会议/演示/共享/自定义应用直接判为高干扰。
- 原生探针额外读取媒体会话播放状态、摄像头/麦克风占用、窗口覆盖比例和显示器数量；媒体/设备查询短时缓存，失败标记 mediaSupported:false。
- 输入追踪按会话区分：当前会话的模拟输入、其他会话的模拟输入、真实用户输入；在 tools/execute 生命周期内开始/结束。
- 偶尔一次输入为 `light`，智能模式直接允许前台；持续输入为 `active`。
- 场景需要佐证：全屏 + 游戏进程、会议标题、播放器等；进程名单独不判高干扰。
- Agent 自己的模拟输入通过空闲基线与掩码区分；不支持时按 `unknown` 保守处理。
- Smart 会话存在时，以 2–2.5 秒间隔采样窗口元数据，给首次决策提供频率证据；不截屏、不读键、不记录标题。

## 8. 本地 RPC

- 路由：`/dsh-execution-mode/<endpoint>`，POST + `application/json`。
- 只接受 loopback（127.0.0.1 / ::1 / ::ffff:127.0.0.1）。
- 浏览器请求要求 `Origin` 与 `Host` 同源；跨站 403。无 Origin 的非浏览器客户端在 loopback 上允许。
- `set-mode` / `set-autonomy` / `set-reporting` 只接受仍然存活的会话（不存在 → `unknown-session`），sessionId 长度上限 200。
- 端点：`state`、`set-mode`、`set-autonomy`、`set-reporting`、`settings`、`save-settings`、`diagnostics`、`clear-log`。
- 匿名路由只用于本地 UI，不携带敏感数据；不是公网 API。

## 9. 客户端

- 三个独立注册项：`conversation.input.left` 的 `execution-mode`(40)、`execution-autonomy`(41)、`execution-reporting`(42)。
- 执行/自主有下拉菜单；汇报是图标按钮，单击切换。
- `state` 请求带序号，只有最新响应可以写入 UI，避免旧响应覆盖新状态。
- 设置写入失败会回退到 Host 确认值，并显示错误码。
- 样式只用 `--dsw-alias-*` / `--dsw-static-*` 主题变量，适配明暗主题。

## 10. 资源与持久化

- 状态文件：`DSH_HOME/plugin-data/dsh-execution-mode/state.json`，防抖 800ms + 原子写（tmp+rename）。
- 诊断日志新到旧、上限由 `logSize` 控制；只记录会话短 ID、工具、证据、活动/场景、决策。
- 定时器只在存在 Smart 会话时运行历史采样；卸载时清理探针、采样器、许可与监听。
- 未增加定时 LLM 请求、额外 Agent 或消息生成系统。

## 11. 测试

- `node --test --test-force-exit test/`：91 项（90 通过 + 1 项 semver 范围检查在本机跳过）。
- 覆盖 40 种组合、三轴独立切换、子 Agent 继承、旧配置迁移、工具风险、RPC 边界、三按钮 UI、任务级拒绝、场景决策、预约/占用、诊断关联、Windows 探针字段与并发采样；另有 Yu-tao-Li 0.6.6/0.6.7 兼容测试（严格后台、自动回退、浏览器 ID、fast/hyperv、batch、实际安装 catalog 对照）。
- 行为验证：同一多步任务下寡言 1 条过程消息、话痨 5 条；详细结果见 [TEST-REPORT](../TEST-REPORT.md)。

## 12. 已知限制

- 不响应 `AbortSignal` 的工具无法被强制终止；插件只停止后续前台派发并释放许可。
- 任意系统脚本/进程直接操作桌面无法被完全约束。
- 话痨模式的“用户可见消息”依赖模型在工具调用之间输出助手消息；插件不伪造消息、不拦截工具日志。
- 历史会话可能保留旧提示词；新段落在下一次组装生效。
