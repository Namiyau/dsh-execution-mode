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
  <img alt="version" src="https://img.shields.io/badge/version-0.2.7-5b7cfa?style=flat-square">
  <img alt="DSH" src="https://img.shields.io/badge/DSH-0.2.2--rc.5%20%2F%200.2.3-6b7280?style=flat-square">
  <img alt="Windows" src="https://img.shields.io/badge/platform-Windows-0078D4?style=flat-square">
  <img alt="tests" src="https://img.shields.io/badge/tests-90%20passed%20%2F%201%20skipped-2fbf8f?style=flat-square">
  <img alt="MIT" src="https://img.shields.io/badge/license-MIT-2fbf8f?style=flat-square">
</p>

<p align="center">
  <a href="https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.2.7">下载</a> ·
  <a href="docs/technical.md">技术文档</a> ·
  <a href="CHANGELOG.md">更新日志</a> ·
  <a href="TEST-REPORT.md">测试报告</a> ·
  <a href="https://github.com/Namiyau/dsh-execution-mode/issues">反馈</a>
</p>

---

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

## 和 Yu-tao-Li 电脑操控插件一起用

Yu-tao-Li 的 `dsh-computer-use-win` 负责实际操控，Execution Mode 只决定“要不要打扰你”。v0.2.7 按它的真实通道分类：

- `dispatch:"background"` 的点击/双击、单字符按键、`method:"background"` 输入、`fallbackType:false`、`fallbackClick:false`、`invoke` 的展开/折叠/滚动到视图：明确后台，不弹窗。
- 浏览器页面（`t...:57`、`t...:address`、`new-tab`、`b...:library-*`）：页面内操作，不占桌面鼠标键盘。
- 隐藏桌面（`desktop:"background"`）和 Hyper-V 等已隔离虚拟机：按后台处理，不碰本机前台。
- 默认元素点击、元素滚动、`type_text auto`、默认 `invoke`/`set_value`、未指定 desktop 的 `launch_app`：可能内部回退前台，仍会按当前执行模式检查；`fast` 工作方式下 Yu-tao-Li 会主动激活窗口，也按前台处理。
- 不修改 Yu-tao-Li 的设置、浏览器连接、文件上传或它自己的安全授权。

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
