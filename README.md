# dsh-execution-mode（执行模式）

> 版本 `0.1.4` · 目标环境 DeepSeek Harness Desktop `0.2.3-alpha.2` · Windows
>
> [GitHub](https://github.com/Namiyau/dsh-execution-mode) · [Releases](https://github.com/Namiyau/dsh-execution-mode/releases) · MIT
>
> 本仓库是独立插件源码 + 可复现测试 + 安装包。开发期间没有重启或重载 DSH 客户端/Host，也没有修改 DSH 核心源码、其他插件、MCP 配置或技能正文；仅在用户安装后通过插件行开关重载该插件本身。

在对话输入框左侧加入执行模式下拉按钮（默认「随意」），让 Agent 在浏览器验收、桌面软件操作等可能占用电脑前台的任务中，按 **任务前台必要性 + 当前模式 + 最新用户活动** 选择后台或前台执行。v0.1.4 支持 Agent 思考/编程/测试/调用工具期间直接切换模式，并通过 `modeRevision` 让旧确认、排队操作和临时许可立即失效。

![执行模式界面](docs/screenshot.png)

> 界面示意：由 `docs/ui-preview.html` 按插件实际 CSS 变量、图标和文案渲染（非用户桌面截图，避免包含私人会话内容）；实际外观随 DSH 主题变化。

---

## 1. 五种模式

| 模式 | 无需前台 | 确需前台 | 用户空闲/轻度活动 | 用户持续活跃/高干扰/未知 |
| --- | --- | --- | --- | --- |
| **随意**（默认） | 原生 DSH | 原生 DSH | 原生 DSH | 原生 DSH |
| **智能** | 后台 | 后台 | 直接执行（自动许可） | 先重新评估后台；无法替代时询问 |
| **前台** | 后台 | 直接执行，不询问 | 直接执行 | 直接执行 |
| **后台优先** | 后台 | 无论是否空闲都先询问 | 先询问 | 先询问 |
| **强制后台** | 后台 | 拒绝；无法后台完成的部分跳过并说明 | 拒绝 | 拒绝 |

- 模式按会话独立保存；新建会话在 Agent 创建时快照当时的默认模式；Fork（depth 0）独立，子 Agent（depth > 0）严格实时继承父会话，忽略自身旧覆盖。
- 子 Agent 不能单独切换模式：Host 返回 `subagent-inherits`，UI 菜单项禁用并显示「子 Agent 实时继承父会话模式」；父会话切换后，已存在的子 Agent 立即受新约束。
- 切换模式、`turn/end`、`agent/error`、会话销毁都会立即作废前台许可。
- **随意模式完全透明**：提示词为空、不声明 `execution_mode` 工具、不启动活动采样或历史采样、不限制工具。

### 1.1 会话内实时切换与 modeRevision（v0.1.4）

- 无需结束当前任务：切换后**下一次** `tools/pre-execute` 立即读取最新模式，动态提示词在下一次组装时更新。
- 每次有效模式变化递增会话的 `modeRevision`；子 Agent 的版本令牌同时组合父链版本，父会话变化也会改变子令牌。
- 切换时：
  - 打开的确认请求通过 `AbortController` 取消；回答后再次校验版本，旧弹窗即使被回答也不能授权。
  - 排队等待决策/确认的操作在获得执行权时校验版本，失效则拒绝并提示按最新模式重试。
  - 临时前台许可绑定版本，版本不匹配时立即撤销。
  - 已放行但未派发的前台调用带版本标签，`tools/execute` 发现变化会立即 abort。
  - 正在执行的前台调用收到协作式 `AbortSignal`；不强制终止不响应取消的工具，只停止后续前台派发。
- 重新选择当前模式不会无谓取消许可；修改默认模式只作废实际受影响的会话。
- 按钮反馈：`已生效`（✓ 短暂）、`等待当前动作结束…`（… 轮询 Host 的 pending 状态）、`切换失败`（! + 错误码并回退 Host 确认值）。

## 2. 活动模型（v0.1.3 重写）

活动状态：`idle` 空闲 / `light` 轻度活动 / `active` 持续活跃 / `high` 高干扰风险 / `unknown` 未知。

- 默认**空闲阈值 15 秒**（可配置）。阈值不是唯一依据：同时使用最近 **10 秒输入次数**窗口。
- 只有偶尔一次鼠标移动、滚动或查看 DSH 输出 → `light`，智能模式**直接允许**前台。
- 持续输入（3 次以上窗口事件，或最近输入很近且窗口内已有 2 次以上）→ `active`，智能模式先评估后台，必要时询问。
- 无法取得样本 → `unknown`，按保守方式处理（智能模式询问；强制后台拒绝）。
- 历史采样：只要存在智能模式会话，就以 2–2.5 秒间隔记录窗口元数据，使首次前台决策也有频率证据。**不截屏、不读键、不枚举窗口、不落盘标题。**
- 场景识别需要佐证，进程名单独不构成高干扰：
  - 游戏：全屏 + 实际游戏进程；`javaw` 还需标题包含 Minecraft 等。
  - 影音：专门播放器 + 全屏/标题；浏览器全屏需视频标题线索。
  - 会议：会议进程 + 全屏或会议/通话/共享标题关键词。
  - 演示：演示进程 + 全屏。
  - 自定义保护应用：用户显式配置，按高干扰处理。
  - 未识别的全屏窗口只记为场景信号，活动等级仍按输入频率判断，不一律 `high`。
- Agent 自己的模拟输入通过“许可前空闲基线 + 掩码增长”区分；检测到更新的真实输入时视为用户输入。
- 前台操作前强制刷新活动状态；智能模式自动许可执行期间若检测到持续活动/高干扰，撤销许可并通过 `tools/execute` 安装可协作取消的 `AbortSignal`。用户明确许可不因用户仍活跃而反复撤销；已在执行且不响应取消的工具不会被强杀（见边界）。

## 3. 工具路由（动态提示词）

按任务适用性选择，不机械绑定某个插件：

- **Playwright Extension（`mcp__playwright__*`）**：新建标签页、常规页面操作、前后台验收；尊重现有 Token 与 Background 连接配置。
- **DoYourWeb（`browser_*`）**：**接管已有标签页优先**；DoYourWeb 不可用或需要新的独立页面时用 Playwright。其应用 MCP/CLI（`app_*`）按真实目标判断：读取/查询类后台，GUI 操作类按当前模式；**不把 `app_*` 固定归入 Copylee**。
- **Puppeteer / Playwright Core / CLI**：项目自动化测试、Three.js/WebGL、独立 Headless、截图与交互验收。
- **Yu-tao-Li（`mcp__wincu__*`）**：Windows 软件后台操作与后台浏览器备用；不再是所有浏览器任务的首选，少打扰不等于绝对后台。
- **Copylee（`computer` / 前台点击键入 / 窗口可视化）**：前台软件操作与可视化人机协作；不把 `app_*` 当作它的固定归属。
- **Native Shared Browser**：DSH 内嵌可见预览与共同调试。
- **其他工具及脚本**：按实际前台副作用遵守当前模式。

目标语义（Yu-tao-Li）：

- `browserTab` + 页面坐标 / 页面元素 / `t…:` 页面 ID = **浏览器通道，后台**，不是真实鼠标。
- 省略 `browserTab` 或 `browserTab:"desktop"` 的 `x/y` = **真实桌面坐标，前台**。
- `launch_app` 的 `desktop:"background"` = 隐藏桌面，后台；`current`/省略 = 用户桌面，前台。

现有技能/插件偏好（`chrome-playwright-preferred`、Yu-tao-Li 的 `browserFirst`）与本排序冲突时，提示词明确以**任务适用性和当前模式**为准；未修改这些技能或插件。`chrome-playwright-preferred` 本身与新版排序一致（网页优先 Playwright，桌面软件用 Computer Use）。

## 4. 工具风险分类（按参数，不只看名字）

| 工具/参数证据 | 判定 |
| --- | --- |
| `computer` 截图/等待/缩放 | 后台 |
| `computer`/`computer_batch` 中出现点击、键入、按键、滚轮等真实输入（递归检查每个 action） | 前台 |
| `app_type` 带 UIA 元素 | 后台 |
| `app_type` `mode:keys`、屏幕坐标或无元素目标 | 前台 |
| `app_mouse` 默认后台；`foreground:true` | 前台 |
| `app_desktop` 读取；`tool:focus_window` 或 `foreground:true` | 后台 / 前台 |
| `app_call` 目标为 list/get/read/search/`--help` 等 | 后台 |
| `app_call` 目标含 click/type/mouse/window/focus/launch 等 GUI 语义 | 前台 |
| `app_call` 目标无法判断 | 未知（强制后台拒绝，智能模式询问） |
| 未知 GUI 形状的 `app_*`（click/type/mouse/window…） | 未知（不归属 Copylee） |
| 未知只读/元数据 `app_*`（list/get/state…） | 后台 |
| wincu `browserTab` + 页面坐标 / 页面元素 / `t…:` 页面 ID | 后台（浏览器通道） |
| wincu 未带 `browserTab`（或 `"desktop"`）的 `x/y`、`activate:true`、`dispatch:foreground` | 前台（真实桌面） |
| wincu `launch_app` `desktop:"background"`；`current`/省略 | 后台；前台 |
| wincu `double_click` 仅 elementId（后台投递未验证） | 未知 |
| wincu `invoke`（默认 `fallbackClick:true`，可能回退真实点击） | 未知 |
| wincu `invoke` `fallbackClick:false`、`set_value`、页面 tab 输入 | 后台 |
| wincu `batch`/`testCase`：页面 tab、list/show/save；run 或桌面 click/clickText/invoke | 后台；未知 |
| Playwright 常规页面操作（CDP） | 后台 |
| `browser_run_code_unsafe`：页面专用代码；headed/launch/focus；仅有 filename | 后台；前台；未知 |
| DoYourWeb `browser_*` / Native Shared Browser（读取 `steps[].op` 作为证据） | 后台（页面/内嵌通道） |
| 未知 MCP：无桌面参数且无 browser/page/tab 语义 | 后台 |
| 未知 MCP：带 `browserTab`/`desktop`/坐标/窗口/元素参数或 browser/page/tab 名称 | 未知 |
| 未知 MCP：带 headed/GUI 文本或桌面参数 | 前台/未知 |
| 脚本：`git/npm/pnpm/node/tsc/python` 等普通开发命令 | 后台 |
| 脚本：显式 `headless:false`、`--headed`、`--ui`、Selenium 默认可见、可见 `Start-Process`、`Invoke-Item`、`start notepad`、`wscript/mshta`、pyautogui/user32 等 | 前台 |
| 脚本：Playwright/Puppeteer 无显式标志（默认 headless）、`--headless`、隐藏窗口 | 后台 |

- 强制后台按**保守拒绝**处理前台/未知风险；普通编译、文件处理、Git、代码开发不受影响。
- `ctx.tools.guard` 异常时在强制后台模式 **fail closed**，不会默认放行。

## 5. 前台许可与会话

- **自动许可**：智能模式在 `idle/light` 下自动发放，持续活动时撤销；前台模式自动发放但不因活动撤销。
- **用户明确许可**：后台优先/智能询问后用户选择「允许本次前台操作」，在任务内保持，不因用户仍活跃而反复撤销。
- 许可绑定会话、任务与 `modeRevision`；`turn/end`、`agent/error`、会话销毁、切换模式、默认模式影响、TTL 到期都会失效。
- **前台互斥**：跨会话决策互斥 + 会话级前台租约 + 同会话并发串行；避免多个 Agent 同时使用真实键鼠。另一个会话占用时，等待短暂时间后拒绝并提示稍后重试/改用后台。
- 子 Agent（depth > 0）严格实时继承父模式，不能单独切换；父会话切换会主动撤销子许可与子确认。
- UI 写入失败时回退到 Host 确认过的模式，显示「模式未保存」+ 错误码，不再出现界面与 Host 不一致。

## 6. 界面与设置

### 输入框工具栏

`conversation.input.left`（order 40）：

- 按钮：模式图标 + 简称 + 活动圆点 + `▾`；无选中底框，五种模式同形。
- 五套配色（图标与菜单模式名一致）：
  - 随意：中性灰
  - 智能：品牌蓝
  - 前台：琥珀橙
  - 后台优先：绿色
  - 强制后台：红色
- 活动圆点：空闲绿、轻度活动蓝、持续活跃琥珀、高干扰红、未知灰。
- 切换状态徽标：`…` 等待当前动作结束、`✓` 已生效（短暂）、`!` 切换失败；菜单内同步显示文字状态。
- 菜单顶部显示实时活动（等级、最近输入、10 秒输入次数、场景），打开菜单即刷新；RPC 失败显示具体错误码。
- 菜单 portal 到 `document.body`，支持 Esc/点击外部关闭；仅使用 `--dsw-alias-*` / `--dsw-static-*` 主题变量。

### 设置页

`settings.section` 的「执行模式」页：

- 新会话默认模式
- 智能模式空闲阈值（默认 15 秒，5–3600）
- 全屏游戏 / 影音播放 / 视频会议 / 全屏演示保护
- 自定义保护应用（每行一个进程名）
- 单次前台许可时长
- 同一时间只允许一个会话使用真实前台
- 路由诊断日志（时间、会话、工具、证据、决策、活动/场景；不含标题/键击/网页内容）
- 加载失败自动退避重试 + 手动「重试」+ 具体错误码

旧版未改动的 60 秒默认值会一次性迁移为 15 秒；显式设置过其他值则保留。

## 7. 安装

前置：DeepSeek Harness Desktop `0.2.3-alpha.2`，Windows。

### 方式 A：目录安装（推荐）

1. 获取源码：
   ```powershell
   git clone https://github.com/Namiyau/dsh-execution-mode.git
   ```
   或从 [Releases](https://github.com/Namiyau/dsh-execution-mode/releases) 下载 `dsh-execution-mode-0.1.4.tgz` 并解压。
2. **设置 → 插件 → 添加插件**，选择源码目录；或
   `plugin_manager { action: "install_bundle", target: "<源码目录>" }`。
3. 新建会话，输入框左侧应出现模式按钮；设置中出现「执行模式」。

### 方式 B：从源码构建安装包

```powershell
npm pack
```

产物 `dsh-execution-mode-0.1.4.tgz`；解压后按方式 A 选择目录。

### 已安装后的热重载

修改插件文件后不需要重启客户端：在 **设置 → 插件** 把该行关一次再打开；或依次执行
`plugin_manager { action: "set_plugin", target: "include:execution-mode", enabled: false }`
与同样的 `enabled: true`。Host 会重组合并重新激活。**客户端 JS** 若未随 Client HMR 更新，按一次 `Ctrl+R` 刷新页面即可（只刷新渲染页，不重启 DSH 进程/Host）。

## 8. 卸载与回滚

1. **设置 → 插件** 找到 `dsh-execution-mode` → 卸载；或 `plugin_manager { action: "remove_bundle", target: "dsh-execution-mode" }`。
2. 可选：删除数据目录 `%USERPROFILE%\.dsh\plugin-data\dsh-execution-mode`。
3. 临时关闭：禁用该 bundle，行为立即回到「随意」语义。

不涉及 DSH 核心文件、其他插件、MCP 配置或授权设置。

## 9. 已知边界

- **不是系统级沙箱**：只拦截可识别的受管工具与有明显证据的 GUI 脚本；任意进程直接操作桌面无法阻止。
- **不强行终止已在执行且不响应取消的工具**：自动许可被撤销时会 abort 协作式 signal，并停止后续前台派发；不响应取消的工具有其自身安全机制。
- Playwright Background 是连接层配置，提示词不能改写；只要求 Agent 尊重现有配置。
- 少打扰 ≠ 绝对后台；强制后台会拒绝 wincu 可识别的前台调用与未知回退。
- 脚本/GUI 文本匹配是启发式；误判会记录证据（如 `script:visible-start-process`），不记录命令全文。
- 活动检测依赖 PowerShell 5.1+/.NET；失败时 `unknown`（保守处理）。非 Windows 不启动检测。
- 用户确认需要 DSH 问答 UI；没有 UI 时保守拒绝。
- 本地 RPC 只允许 loopback，不含敏感数据；设置与模式仍按会话/用户存储。

## 10. 兼容性与指令竞争

未修改、未启停任何现有插件/MCP/授权/技能。与以下插件并存：

- `dsh-computer-use-win`（Yu-tao-Li）：共享 `conversation.input.left`，本插件 order 40；其 `browserFirst` 提示词与新版排序的冲突由本插件提示词的“任务适用性优先”兜底，未改其设置。
- `@copylee/dsh-computer-use`、`dsh-doyourweb`、`dsh-native-shared-browser`、Playwright MCP：按参数识别，不替换实现。
- `@ayanehana/dsh-reasoning-effort`、`@michengai/dsh-codex-ui`、`dsh-rainbow-composer`、`dsh-tool-manager`：不同 slot/id，未读取/修改其 DOM 或样式。
- `chrome-playwright-preferred` 技能：网页优先 Playwright、桌面用 Computer Use，与本版排序一致；未修改技能正文。

## 11. 测试与交付

- 回归测试：**62/62 通过**（`node --test --test-force-exit test/`；UI 用例需设置 `DEM_RENDER_DIR` 指向一个装了 React 19 + jsdom 的临时目录）。
- 覆盖：运行中模式切换、旧确认/旧许可竞争、排队失效、在途 abort、pending 反馈、子 Agent 严格继承、父变更使子确认失效、同模式不误伤、默认模式变更、多会话互斥、工具误拦截、前台风险漏判、Wincu 页面/桌面坐标、app_* 归属、未知浏览器 MCP、无界面开发命令。
- 实时活动采样：`npm run probe`，本机读到前台 DSH、空闲约 643s → `idle`；采样失败按 `unknown`。
- 安装包解压后再次执行 Host `apply`、真实 DSH Schema 校验与活动采样。
- 详细用例与结果见 [TEST-REPORT.md](TEST-REPORT.md)；版本变更见 [CHANGELOG.md](CHANGELOG.md)。

**未验证**（开发期间不安装/不重启）：

- 真实 DSH 页面中的像素级布局、明暗主题取色、真实问答弹窗时延；
- 客户端 bundle 是否已随 HMR 更新（如未更新，刷新页面即可）；
- 与其他插件同时启用时的 HMR 顺序。

## 12. 目录结构

```
dsh-execution-mode/
├─ index.js              Host：提示词、Gate、Guard、modeRevision、许可/互斥、活动采样、RPC
├─ client.js             客户端：输入框选择器 + 设置页
├─ lib/
│  ├─ policy.js          纯策略：模式、活动分类、场景、工具风险、提示词
│  ├─ activity.js        PowerShell 探针、10s 历史窗口、Agent 输入掩码
│  └─ store.js           设置/会话覆盖/诊断日志持久化与迁移
├─ scripts/activity.ps1  Windows 原生活动采样
├─ locale/{en,zh}.json   插件页标题与描述
├─ icon.svg              原创图标
├─ cordis.patch.yml      bundle 行（默认空闲阈值 15s）
├─ test/                 62 项回归测试、React 交互测试与实时采样脚本
├─ docs/
│  ├─ screenshot.png     界面示意（由 ui-preview.html 渲染）
│  └─ ui-preview.html    界面预览源文件
├─ CHANGELOG.md
├─ TEST-REPORT.md
├─ .gitignore
└─ package.json          engines.dsh = ^0.2.3-alpha.2，零运行时依赖
```

## 13. 设计取舍

- **零依赖 Host 插件**：不 import `@deepseek-ai/*`，本地链接安装也能加载。
- **动态提示词优先**：Agent 自行判断前台必要性；只有明确违反模式/风险无法确认时才硬拒绝。
- **确认独立于 Approval**：使用 `userQuestions`，`approval: never` 不会自动放行。
- **自动 vs 明确许可**：自动许可随活动撤销，明确许可在任务内保持，避免反复弹窗。
- **参数而非名字**：分类依据真实 Schema 与参数语义；未知 MCP 不搞一刀切。
- **本地 RPC 匿名但 loopback-only**：避免桌面壳 Cookie 差异导致设置页不可用；接口不含敏感数据。

## 14. 许可

MIT。图标为本项目原创 SVG。
