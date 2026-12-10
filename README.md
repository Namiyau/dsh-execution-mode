<p align="center">
  <img src="docs/banner.zh.png" alt="dsh-execution-mode：继续，继续，继续~我不懂，你看着弄！" width="100%">
</p>

<h1 align="center">dsh-execution-mode</h1>

<p align="center"><b>继续，继续，继续~我不懂，你看着弄！</b><br>
把工作交给 Agent，把时间还给自己。</p>

<p align="center">
  <b>简体中文</b> ·
  <a href="README.en.md">English</a> ·
  <a href="README.ja.md">日本語</a>
</p>

<p align="center">
  <img alt="version" src="https://img.shields.io/badge/version-0.3.0-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--rc.5%20%2F%200.2.3-6b7280?style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-97%20passed%20%2F%206%20skipped-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.3.0">下载</a> ·
  <a href="docs/technical.md">技术文档</a> ·
  <a href="docs/COMPATIBILITY.md">兼容性报告</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="TEST-REPORT.md">测试报告</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">反馈</a>
</p>

---

## v0.3.0

> 核心定位：**工具选择自由，前台权限统一。** 工具负责具体操作，Execution Mode 负责全局引导、前后台决策、前台授权与跨插件协调。

- 执行策略层拆为 Tool Registry、Tool Guidance、Tool Adapters、Foreground Broker 四个模块，复用现有 policy/store/activity/Gate/Guard/Lease/modeRevision/Prompt Section。
- 设置页新增“工具引导策略”：原生引导 / 统一引导（默认）/ 精简引导；可逆，不修改其他插件源码、全局设置或私有内存。
- 统一能力目录按会话实际可用工具生成；不虚构 Playwright Core/Puppeteer 的 DSH 工具名，不安装额外工具。
- 版本感知适配器按 WCU quiet/fast/hyperv/浏览器/隐藏桌面及 Copylee collab/efficient/quiet/background 的真实通道判断，不再按工具关键词猜前台。
- 前台许可可选单次或有限任务许可（绑定模式版本、相关工具、时限），与真实前台资源锁分开；模式切换、任务结束、取消立即失效。
- 自动化验证：103 项中 97 通过、6 跳过、0 失败。真实客户端 WCU/Copylee 前台 UIA 与跨插件端到端行为未验证；未重载或重启 DSH/Host。

## v0.2.8

> 2026-12-07：实现完成；`npm test` 为 96 项中 90 通过、6 跳过、0 失败。真实客户端 WCU UIA/前台交互未验证；未重载或重启 DSH/Host。

- 风险分为 `background` / `conditional` / `foreground` / `unknown`。未知 MCP 按工具/Schema 身份 fail closed，不扫描任意参数文本；`app_call` 按目标工具身份分类。
- WCU 每次读取当前进程 PID/profile 的路由设置；检查嵌套 PowerShell 启动；`browser_evaluate` 可能开窗或弹出对话框时按 conditional 处理。
- `conditional` / `unknown` 不弹许可窗并拒绝；显式许可只适用于一个具体工具调用；派发前取消不调用下游执行体。`execution_mode` 只保留 `status`，移除 `request_foreground`。
- `tools/result` 记录归一化后的最终结果；只有元数据字段明确提供通道时才报告 `actualChannel`，否则是 `unreported`。诊断不记录窗口标题或易碰撞 ID；app/page 原生授权仍独立。
- 现有模式名称、UI 按钮/样式、场景保护、自主/汇报模式不变。自动化验证结果见 [测试报告](TEST-REPORT.md)；不声称真实客户端 WCU UIA/前台验证，也不重载/重启 DSH/Host。

## 先说人话

你有没有遇到过这种 Agent：

- 🖱️ 你在打游戏，它突然把鼠标抢走，去点浏览器。
- 🧠 你只想让它改一行代码，它先问你三轮需求，再写一份设计文档。
- 😴 你睡了一觉起来，发现它还在问“是否批准下一步计划？”。
- 📦 你说“帮我打个 ZIP”，它给你建了个构建系统。

`dsh-execution-mode` 就是给 DeepSeek Harness 装三个旋钮：**在哪干、多主动、说多少**。

## 三个按钮，各管一摊

### 🖱️ 执行方式——你忙你的，他干他的

决定 Agent 在哪里工作，尽量别打扰你正常用电脑。

| 模式 | 人话 |
| --- | --- |
| 随意 | 不管，DSH 原来怎样就怎样 |
| 智能 | 场景优先：普通办公允许必要前台；游戏/影音/会议/演示/共享静默转后台 |
| 前台 | 需要看屏幕就直接干，不额外问 |
| 后台优先 | 尽量后台；真要前台，先问你 |
| 强制后台 | 不许抢前台；干不了的部分跳过并说明 |

适合：打游戏时让它下资料、开会时让它整理文件、晚上挂机跑测试。它不会突然把你的窗口顶掉。

### 智能模式怎么判断

它先看“现在适不适合打扰你”，而不是你多久没动鼠标：

| 当前情况 | 行为 |
| --- | --- |
| 系统空闲 / 无人值守 | 需要前台就直接做 |
| 普通办公、编程、浏览、聊天 | 允许必要前台，不弹窗 |
| 游戏（含窗口化）、影音、会议、演示、屏幕共享、自定义应用 | 默认静默转后台，不打扰 |
| 另一个受管会话占着前台 | 有限等待，然后后台或稍后重试 |
| 检测失败 / 风险未知 | 先核实通道、找后台替代；不反复弹窗 |

- 拒绝过一次“继续后台”或“跳过”后，本任务内不会再问；换工具、换参数、子 Agent 都不能绕过。任务结束或切换执行方式后重置。
- 设置里可以改：普通软件活跃时是否保护、受保护场景静默还是询问、游戏/影音/会议/演示/共享开关、自定义保护进程、输入频率窗口。

### 🧠 自主模式——我不懂，你看着弄

决定它多主动：是每步都问你，还是自己拿主意。

| 模式 | 人话 |
| --- | --- |
| 原生 | 不干预 DSH 原来的提问方式 |
| 商量着来 | 可以讨论重要设计，但别搞流程审批 |
| 你看着办 | 普通技术决策自己定，真卡住再问 |
| 我是智障 | 无人值守：自己规划、自己干，非关键问题跳过 |

它不是“让 AI 乱来”：安全审批、必须你本人授权的操作、重大不可逆风险，仍然会停下来问。

### 💬 汇报模式——边做边汇报，或者做完再汇报

| 模式 | 人话 |
| --- | --- |
| 寡言 | 闷头干，重要风险和最终结果再说 |
| 话痨 | 边干边说关键进展，说完继续，不等你回复 |

适合：想边喝咖啡边看进度 → **话痨**；去睡觉 → **寡言**。

## 三个维度互不打架

- 切换**自主模式**或**汇报模式**，不会撤销前台许可、不会取消正在跑的工具、不会改执行方式。
- 切换**执行方式**会按设计作废旧的前台许可——避免旧许可继续放行前台动作。
- 子 Agent 实时继承三个维度，不能自己放宽。
- 执行方式选“随意”、自主模式选“原生”时，这两个维度不注入提示词；**汇报模式仍会加一小段汇报约束**（默认寡言）。

## 🧩 好工具，当然要一起用！

> 专业的事交给专业的工具，我只负责让它们别打扰你。

`dsh-execution-mode` 不是新的浏览器引擎，也不是电脑操控工具。它是 DSH 上的一层**轻量执行策略**：工具负责执行，它负责判断“这次操作该不该占用你的前台、要不要先问你、过程中说多少”。

<p align="center">
  <a href="docs/ecosystem-light.png"><picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/ecosystem-dark.png">
    <img src="docs/ecosystem-light.png" alt="工具生态架构图：DeepSeek Harness、Execution Mode 三轴，以及浏览器、电脑操控、测试和共同调试工具" width="100%">
  </picture></a><br>
  <sub>点开看大图 · 明暗主题自动切换 · 下方表格是同一信息的文字版</sub>
</p>

### 各司其职

| 工具 | 它擅长 | 和 Execution Mode 的关系 |
| --- | --- | --- |
| [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness) | 插件化 Agent 宿主，Everything is a Plugin | 运行平台；三轴策略注入它的提示词与工具生命周期 |
| [Playwright MCP](https://github.com/microsoft/playwright-mcp) | 用结构化可访问性树操作页面 | 页面通道默认后台；`evaluate` 的 focus/fullscreen 与 `run_code_unsafe` 代码按风险分类 |
| [Playwright](https://github.com/microsoft/playwright) | Chromium / Firefox / WebKit 的测试与自动化 | 脚本风险分类：默认 headless 后台，显式 headed 前台 |
| [Puppeteer](https://github.com/puppeteer/puppeteer) | Chrome / Firefox 的自动化与截图 | 同上，按脚本实际启动参数判断 |
| [DoYourWeb](https://github.com/SheepofSheep/dsh-doyourweb) | 接管已登录的 Chrome / Edge 标签页，支持页面标注 | `browser_*` 页面操作按后台；`app_*` 不归属、按参数判断 |
| [Yu-tao-Li Computer Use](https://github.com/Yu-tao-Li/dsh-computer-use-win) | Windows UIA、隐藏桌面、浏览器通道与虚拟机 | v0.2.7 通道级分类：严格后台 / 可能回退 / 明确前台 |
| [Copylee Computer Use](https://github.com/copylee711/dsh-computer-use) | 后台桌面、四档工作模式、屏幕圈画协作 | `computer` / `computer_batch` 参数级分类；`app_*` 按语义判断 |
| [Native Shared Browser](https://github.com/Ruak/dsh-native-shared-browser) | 右侧栏同一个实时页面，用户与 Agent 一起操作 | 页面内操作按后台；不替代它的共享会话授权 |

### 兼容性，说清楚

| 层面 | 状态 |
| --- | --- |
| 工具风险分类 | 上述工具均已实现；Yu-tao-Li 按 v0.6.6 / v0.6.7 实际通道细分 |
| 提示词工具选择建议 | 已写入执行模式提示词（按任务适用性、连接状态、实际权限） |
| 源码 / 模拟测试 | 91 项回归测试（90 通过 + 1 跳过）；Yu-tao-Li 另有 0.6.6 / 0.6.7 兼容用例 |
| Windows 实机验证 | DSH 本身在运行；Yu-tao-Li 已只读核实版本与 Schema；本轮未执行真实 UIA / PostMessage 联调 |

- 所有工具都是**可选**的，不是依赖；不装任何一个，插件也能正常工作。
- Execution Mode 不绕过各工具的原生授权：浏览器连接、文件上传、页面登录、Copylee 的圈画确认、Yu-tao-Li 的页面 / 文件授权仍由它们自己负责。
- 不是官方合作或原生集成，只是社区工具之间的策略协作。

### 谢谢你们

感谢 [DeepSeek Harness](https://github.com/deepseek-ai/deepseek-harness)、[Playwright](https://github.com/microsoft/playwright)、[Puppeteer](https://github.com/puppeteer/puppeteer)、[Playwright MCP](https://github.com/microsoft/playwright-mcp)、[DoYourWeb](https://github.com/SheepofSheep/dsh-doyourweb)、[Yu-tao-Li](https://github.com/Yu-tao-Li/dsh-computer-use-win)、[Copylee](https://github.com/copylee711/dsh-computer-use) 和 [Native Shared Browser](https://github.com/Ruak/dsh-native-shared-browser) 的作者与贡献者。没有你们，我这个插件也就只能管管空气了。 (｡･ω･｡)ﾉ

## 用起来

<p align="center">
  <img src="docs/screenshot.png" alt="输入框左侧的三个按钮与执行方式菜单" width="820">
</p>

<p align="center"><sub>界面示意：按插件实际样式在本地渲染，不是真实桌面截图。</sub></p>

1. 点输入框左边的三个按钮，选一个组合。
2. 直接派活，不用先批准设计、计划或实施方案。
3. 想换随时换：自主/汇报下一次提示词组装生效；执行方式下一次工具调用生效。

## 安装

要求：**DeepSeek Harness Desktop 0.2.2-rc.5 或更新**（0.2.3 开发版也可）、**Windows 10/11**。

1. 从 [Release](https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.7) 下载 `dsh-execution-mode-0.2.7.tgz`，解压到任意目录。
2. 设置 → 插件 → 添加插件，选择解压后的目录。
3. 新建会话，输入框左侧会出现三个按钮。

不需要重启 DSH：插件行关一次再开即可重载；客户端 JS 没热更新就刷新页面。

## 边界（很重要）

- **不是系统沙箱**：只能拦可识别的受管工具和有明显证据的 GUI 脚本；任意程序直接操作桌面拦不住。
- **强制后台**会拒绝可识别的前台/GUI 操作，但不能保证所有第三方工具都听话。
- **自主模式**（包括“我是智障”）不会绕过安全审批，也不会伪造你的授权。
- 不截屏、不读键、不记录窗口标题；诊断日志只有元数据。
- 用户确认依赖 DSH 的问答 UI；没有 UI 时会保守拒绝。
- 智能模式的场景识别基于前台窗口、媒体会话和摄像头/麦克风占用；无法识别所有游戏或共享方式，识别不到时按未知/保守策略处理。
- 兼容 DSH `0.2.2-rc.5` 到 `0.2.3`；`0.3` 起未验证。

## 更多

- **技术细节**（三轴架构、modeRevision、Guard、RPC、风险分类、活动检测）：[docs/technical.md](docs/technical.md)
- **更新日志**：[CHANGELOG.md](CHANGELOG.md)
- **测试报告**：[TEST-REPORT.md](TEST-REPORT.md)
- **问题反馈**：[Issues](https://github.com/Namiyau/dsh-execution-mode/issues)
- **License**：MIT

<p align="center"><sub>继续，继续，继续~ (￣▽￣)~*</sub></p>
