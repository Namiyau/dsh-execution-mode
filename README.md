<p align="center">
  <img src="docs/banner.zh.png" alt="dsh-execution-mode：该在哪干，就在哪干；能自己干，就别一直问" width="100%">
</p>

<h1 align="center">dsh-execution-mode · 执行与自主控制</h1>

<p align="center"><b>Execution & Autonomy Control for DeepSeek Harness</b><br>
该在哪干，就在哪干。能自己干，就别一直问。</p>

<p align="center"><sub>五种执行方式决定“在哪干”，四种自主模式决定“多主动”；两个按钮独立切换、独立继承。</sub></p>

<p align="center">
  <b>简体中文</b> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.2.5-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--rc.5%20%E2%80%93%200.2.3-6b7280?style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-77%2F77-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.5">下载</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/blob/main/TEST-REPORT.md">测试报告</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/blob/main/CHANGELOG.md">更新日志</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">反馈</a>
</p>

---

## 为什么需要它

Agent 一旦开始调用浏览器或桌面工具，就很容易陷入两个极端：**后台模式卡住不动**，或者 **前台操作抢走鼠标键盘**。更麻烦的是，切回后台后，旧的确认弹窗、排队操作和临时许可可能仍然有效。

`dsh-execution-mode` 把「后台 / 前台」变成输入框旁边的一个模式选择，并把 **最新用户活动、任务前台必要性和当前模式** 放在一起决策：

- **正在思考也能切**：不用等任务结束，下一次工具调用立即遵循新模式。
- **旧许可不会复活**：`modeRevision` 让旧确认、排队操作和临时许可一起失效。
- **子 Agent 不会偷跑**：严格实时继承父会话模式，不能自行放宽。
- **偶尔动一下鼠标，不会挡住前台**：15 秒阈值 + 最近 10 秒输入频率，而不是只看一次输入。

## 功能亮点

| | 能力 | 说明 |
| :---: | --- | --- |
| ⚡ | **会话内实时切换** | 思考、编程、测试、调用工具期间直接切换；后续工具调用立即使用最新模式 |
| 🔒 | **modeRevision** | 旧确认、排队决策、临时许可、已放行未派发的调用全部失效；在途前台调用收到协作式取消信号 |
| 🧠 | **智能模式** | 空闲 / 轻度活动直接前台；持续活跃 / 高干扰 / 未知先评估后台，确实需要才询问 |
| 🛡️ | **五种模式** | 随意 / 智能 / 前台 / 后台优先 / 强制后台，按会话独立保存 |
| 🧭 | **任务适用性路由** | 新建标签页、已有标签页、项目测试、Windows 后台、前台协作分别选择更合适的工具 |
| 👥 | **子 Agent 严格继承** | depth > 0 的子会话实时跟随父会话；父会话切换会主动撤销子许可；Fork 保持独立 |
| 🪟 | **Windows 活动感知** | 空闲 / 轻度 / 持续活跃 / 高干扰 / 未知五级；不截屏、不读键、不记录窗口标题 |
| 🧪 | **可复现测试** | 77 项回归测试，含 React/jsdom 交互用例；真实 DSH Schema 校验与打包验证 |

## 五种模式

| 模式 | 行为 | 适合 |
| :---: | --- | --- |
| ⚪ **随意** | 完全保持 DSH 原生行为：不注入提示词、不声明工具、不检测活动、不限制工具 | 默认；不需要额外治理时 |
| 🔵 **智能** | 能后台就后台；空闲 / 轻度活动可直接前台；持续活跃 / 高干扰 / 未知先评估后台，仍不行才询问 | 大多数浏览器验收与桌面操作 |
| 🟠 **前台** | 确需前台时直接执行、不额外询问；不需要前台时仍走后台 | 明确需要看屏幕、点原生对话框 |
| 🟢 **后台优先** | 尽可能后台；确需前台时，无论用户是否空闲都先询问并取得本次许可 | 不想被打断，但允许必要确认 |
| 🔴 **强制后台** | 禁止抢占前台、焦点和真实键鼠；无法确认安全的前台 / GUI 脚本直接拒绝 | 长时间后台任务、无人值守 |

> 模式按会话保存；新建会话在 Agent 创建时快照默认模式。子 Agent（depth > 0）始终实时继承父会话；Fork 是独立会话。

## 实时切换与 modeRevision

你不需要结束当前任务。切换后：

1. Host 立即递增该会话的 `modeRevision`，下一次 `tools/pre-execute` 读取最新模式。
2. 动态提示词在下一次组装时更新；同一轮已经组装好的提示词不会中途变化。
3. 旧确认请求被取消，回答后再次校验 revision；旧弹窗即使被回答也不能授权。
4. 排队中的确认 / 决策在获得执行权时校验 revision，失效则拒绝并提示按最新模式重试。
5. 临时许可绑定 revision；已放行未派发的调用在 `tools/execute` 重新校验；正在执行的前台调用收到协作式 `AbortSignal`。

```text
切换模式
   │  revision 12 → 13
   ├─ 打开的确认请求      → aborted
   ├─ 排队中的确认 / 决策  → invalidated
   ├─ 临时前台许可        → revoked
   ├─ 已放行未派发调用     → stale → abort
   └─ 正在执行的前台调用   → cooperative abort
```

按钮会给出简洁反馈：`…` 等待当前动作结束、`✓` 已生效、`!` 切换失败并回退到 Host 确认值。不响应取消的工具不会被强制杀死；插件只停止后续前台派发并释放许可。

## 三个独立的轴（v0.2.5）

输入框左侧有三个按钮，分别控制三个互不干涉的维度：

| 按钮 | 决定 | 选项 |
| --- | --- | --- |
| 执行方式 | 在哪干 | 随意 / 智能 / 前台 / 后台优先 / 强制后台 |
| 自主模式 | 多主动 | 原生 / 商量着来 / 你看着办 / 我是智障 |
| 汇报模式 | 过程说多少 | 寡言 / 话痨 |

- 三个按钮独立存储、独立切换、独立继承；切换任一按钮不会撤销前台许可、不会取消正在运行的工具，也不改变另外两个维度。
- **随意 + 原生** = 唯一完全无干预组合；其余任意组合至少注入一个提示词段落。
- 新用户默认 **随意 + 你看着办**；旧配置按原执行模式推导自主模式，尽量保留旧行为。

### 四种自主模式

| 模式 | 行为 |
| --- | --- |
| 原生 | 不注入任何自主提示词，不干预 DSH 提问策略 |
| 商量着来 | 允许有价值的需求讨论、重要设计偏好和体验取舍；禁止流程性审批 |
| 你看着办 | 普通技术决策自主处理，仅真正必要时询问 |
| 我是智障 | 无人值守，最大程度自主推进；非关键阻塞跳过并继续其他工作 |

### 所有非原生自主模式共享

- 简单任务直接执行，不强行进入设计、计划或逐项评审流程。
- 复杂任务自主设计、规划并实施，不等待用户逐项批准。
- 禁止询问“是否批准设计 / 计划 / 开始执行 / 继续下一阶段”，也不把它们包装成选项。
- 普通技术决策自行判断；出错自行排查、修复、尝试替代方案。
- 非关键不确定性合理假设推进；局部受阻跳过并继续其他工作。
- 只在缺少必要信息、必须人工授权、重大不可逆风险或确实无法继续时询问。
- 用户明确“先讨论 / 暂不实施 / 等我确认”时严格遵守。
- 不绕过 DSH 安全审批、不伪造授权；`ask_user_question` 保持可用，只减少无意义提问。

### 复杂度适配与防过度工程化

- 简单任务（打包 ZIP、整理文件、改一处代码、跑一条命令）直接完成，不写设计文档、实施计划、规格说明或额外工具。
- 复杂任务才自主拆解、规划和实施。
- 优先复用现有代码、脚本、依赖和成熟工具；不为一次性任务开发框架或通用平台。
- 不擅自扩大范围，不增加用户未要求的抽象、配置层、兼容层或测试矩阵。
- 验证强度与任务风险匹配；以实际交付为准。
- 自主程度越高，越强调独立决策、简单可靠、持续推进和实际成果，但不牺牲质量、安全与授权。

### 两种汇报模式

| 模式 | 行为 |
| --- | --- |
| 寡言（默认） | 减少非必要过程文字；只在重要风险、真正阻塞、必须授权和最终交付时说明 |
| 话痨 | 开始时简述目标；重要阶段完成、发现问题、修复、测试、验收时主动汇报；汇报后继续 |

- 第三个按钮只显示图标，单击直接切换，悬停显示当前模式与切换说明；不长期占用文字宽度。
- 汇报模式只调整过程文字，不拦截工具日志、安全审批和必要错误，也不把内部思考当成进度。
- 切换汇报模式不撤销前台许可、不递增 modeRevision、不取消运行中的工具；下一次提示词组装生效。

> 前台确认只针对真实屏幕/键鼠占用，**不是**设计或计划审批。

## 智能模式如何判断

活动等级分五级，默认空闲阈值 **15 秒**，同时看最近 **10 秒输入次数**：

| 等级 | 典型情况 | 智能模式 |
| :---: | --- | --- |
| 🟢 **空闲** | 15 秒内没有输入 | 直接允许前台 |
| 🔵 **轻度活动** | 偶尔一次鼠标移动 / 滚动 / 查看输出 | 直接允许前台 |
| 🟠 **持续活跃** | 最近 10 秒多次输入或持续操作 | 先重新评估后台替代方案 |
| 🔴 **高干扰** | 全屏游戏 / 影音 / 会议 / 演示，或匹配自定义保护应用 | 先评估后台；需要前台时询问 |
| ⚪ **未知** | 探针无法取得样本 | 保守处理，必要时询问 |

场景判断需要佐证，不会只因为进程名是 Steam / 飞书 / Teams / `javaw` 就判定高干扰。自动许可会在用户持续活跃时撤销；**用户明确许可**不会因为用户仍活跃而反复撤销。

## 工具路由

不机械绑定某个插件，按任务适用性、连接状态和实际权限选择：

| 任务 | 首选 | 说明 |
| --- | --- | --- |
| 新建标签页、常规网页、前后台验收 | **Playwright Extension** | 尊重现有 Token 与 Background 连接配置 |
| 接管已有标签页 | **DoYourWeb** | 优先接管；不可用或需要新独立页面时用 Playwright |
| 项目测试、Three.js / WebGL、独立 Headless | **Puppeteer / Playwright Core / CLI** | 默认 headless；显式 headed 才按前台处理 |
| Windows 软件后台、后台浏览器备用 | **Yu-tao-Li（wincu）** | 不是所有浏览器任务首选；`browserTab` + 页面坐标是浏览器通道，桌面 `x/y` 才是真实指针 |
| 前台软件操作、可视化协作 | **Copylee** | 前台点击 / 键入 / 窗口可视化；不把 `app_*` 固定归入 Copylee |
| DSH 内嵌预览、共同调试 | **Native Shared Browser** | 页面 / 内嵌通道保持后台 |

> DoYourWeb 的应用 MCP/CLI（`app_*`）按真实目标判断：读取 / 查询类走后台，GUI 操作遵守当前模式；不把 `app_*` 固定归入 Copylee。Yu-tao-Li 的 `browserTab` + 页面坐标 / 页面元素是浏览器通道；省略 `browserTab` 或 `browserTab:"desktop"` 的 `x/y` 才是真实桌面指针；`launch_app` 的 `desktop:"background"` 是隐藏桌面。

提示词会明确：现有技能或插件偏好（如 `chrome-playwright-preferred`、wincu `browserFirst`）与任务适用性冲突时，以任务适用性和当前模式为准；仓库不修改这些插件或技能。

## 界面

<p align="center">
  <img src="docs/screenshot.png" alt="执行模式菜单：五种模式、活动等级与切换状态" width="820">
</p>

<p align="center"><sub>界面示意：按插件实际 CSS、图标和文案渲染，避免包含私人会话内容；实际外观随 DSH 主题变化。</sub></p>

- 输入框左侧：模式图标 + 简称 + 活动圆点 + `▾`；五种模式各有配色。
- 菜单顶部：实时活动（等级、最近输入、10 秒输入次数、场景）+ 切换状态。
- 设置 → 执行模式：默认模式、15 秒空闲阈值、游戏 / 影音 / 会议 / 演示保护、自定义保护应用、许可时长、单前台互斥、路由诊断。

## 安装

### 环境要求

- **DeepSeek Harness Desktop `0.2.2-rc.5` 及以上**（正式版 `0.2.2` 与开发版 `0.2.3` 均可；`engines.dsh` = `>=0.2.2-rc.5 <0.3.0`）
- **Windows 10 / 11**
- Windows 活动检测需要 PowerShell 5.1+ / .NET；非 Windows 不会启动采样

> v0.1.5 起同时兼容 DSH 正式版 0.2.2 与开发版 0.2.3。若你使用 `0.2.2-rc.5`，直接安装本版本即可；旧版本（≤ v0.1.4）声明 `^0.2.3-alpha.2`，会被正式版拒绝。

### 从 Release 安装（推荐）

1. 打开 [v0.2.5 Release](https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.5)，下载 `dsh-execution-mode-0.2.5.tgz`，解压到任意目录。
2. 在 DeepSeek Harness 打开 **设置 → 插件 → 添加插件**，选择解压后的目录。
3. 新建会话，输入框左侧应出现执行模式按钮；设置中出现「执行模式」。

> 不需要重启 DSH 进程 / Host。若客户端 JS 未随 HMR 更新，刷新一次页面即可。

### 从源码安装

```powershell
git clone https://github.com/Namiyau/dsh-execution-mode.git
cd dsh-execution-mode
```

然后在 **设置 → 插件 → 添加插件** 选择源码目录。

## 使用

1. 点击输入框左侧的模式按钮，选择模式；**无需结束当前任务**。
2. 菜单打开时会刷新活动状态；切换中会显示 `…`，完成后显示 `✓`，失败会回退并显示错误码。
3. 子 Agent 会话会显示「继承父会话」，模式项不可单独切换；父会话切换后立即生效。
4. 需要精细控制时，到 **设置 → 执行模式** 调整默认模式、空闲阈值、保护场景和诊断日志。

## 兼容性

| 项目 | 说明 |
| --- | --- |
| DSH | `>=0.2.2-rc.5 <0.3.0`；正式版 0.2.2 与开发版 0.2.3 均可 |
| 系统 | Windows 10 / 11 |
| 运行时依赖 | 零运行时依赖；Host 插件不 import `@deepseek-ai/*` |
| 其他插件 | 与 Yu-tao-Li、Copylee、DoYourWeb、Playwright、Native Shared Browser 并存；共享输入框 slot 时使用独立 id / order |
| 技能偏好 | 不修改现有技能或插件；任务适用性冲突时由动态提示词兜底 |

> 兼容性结论来自 DSH `0.2.2-rc.5` 官方包源码与类型比对、真实 `semver` 评估和模拟 ctx 测试；没有在真实 `0.2.2` 客户端上安装验收。`dsh.client.immediately` 在 0.2.2 中未找到读取点，即使不支持也只是延迟加载客户端 bundle。

## 安全与边界

- **不是系统级沙箱**：只拦截可识别的受管工具与有明显证据的 GUI 脚本；任意进程直接操作桌面无法被完全约束。
- **协作式取消**：正在执行且不响应 `AbortSignal` 的工具不会被强制杀死；插件只停止后续前台派发并释放许可。
- **不截屏、不读键、不记标题**：活动检测只读前台窗口元数据与输入时间；诊断日志不包含窗口标题、命令全文、键入内容或网页内容。
- **本地 RPC 仅 loopback**：设置与模式同步接口不含敏感数据，不依赖 Cookie 鉴权。
- **启发式分类**：脚本 / GUI 文本匹配存在漏判和误判可能；强制后台对未知风险采取保守拒绝。
- **用户确认需要 DSH 问答 UI**：没有可用问答界面时，智能 / 后台优先会保守拒绝，而不是静默放行。

## 开发与测试

```powershell
npm test
npm run probe
```

- 77 项回归测试：`npm test`；UI 用例需要 React 19 + jsdom，通过 `DEM_RENDER_DIR` 指向临时目录。
- 实时活动采样：`npm run probe`。
- 详细用例与实测 / 模拟 / 未验证边界见 [TEST-REPORT.md](TEST-REPORT.md)。
- 版本变更见 [CHANGELOG.md](CHANGELOG.md)。

<details>
<summary><b>仓库结构</b></summary>

```text
dsh-execution-mode/
├─ index.js              Host：提示词、Gate、Guard、modeRevision、许可/互斥、活动采样、RPC
├─ client.js             客户端：输入框选择器 + 设置页
├─ lib/                  纯策略、活动探针、持久化
├─ scripts/activity.ps1  Windows 原生活动采样
├─ locale/               插件页中英文案
├─ docs/                 Banner、界面示意、预览源文件
├─ test/                 77 项回归测试与实时采样脚本
├─ CHANGELOG.md
└─ TEST-REPORT.md
```
</details>

## 许可证

MIT License，见 [LICENSE](LICENSE)。

<p align="center"><sub>Made for DeepSeek Harness · <a href="https://github.com/Namiyau/dsh-execution-mode/releases">Releases</a> · <a href="https://github.com/Namiyau/dsh-execution-mode/issues">Issues</a></sub></p>
