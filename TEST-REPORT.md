# dsh-execution-mode v0.3.0 测试报告

日期：2026-12-10 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`

## 1. 自动化验证

| 检查 | 结果 |
| --- | --- |
| `npm test` | **103 tests：97 passed / 6 skipped / 0 failed** |
| `git diff --check` | 通过 |
| 真实客户端 WCU/Copylee UIA 与跨插件端到端 | 未执行；不作通过声明 |
| DSH/Host 重载、重启或热更新 | 未主动执行；本会话系统提示词由 DSH 自动推送更新 |

覆盖四模块注册表/引导/适配/Broker、三种引导策略、WCU 原生段落窄范围协调、任务级许可及拒绝记忆、前台并发/模式切换/任务取消、模拟 Host 生命周期、既有五模式/自主/汇报、风险分类与工具 Schema；未验证真实客户端前台 UIA 与插件内部副作用。

兼容性矩阵与上游接口结论见 [docs/COMPATIBILITY.md](docs/COMPATIBILITY.md)。

---

# dsh-execution-mode v0.2.8 测试报告

日期：2026-12-07 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`

## 1. 自动化验证

| 检查 | 结果 |
| --- | --- |
| `npm test` | **96 tests：90 passed / 6 skipped / 0 failed** |
| `git diff --check` | 通过（Git 仅提示工作树行尾将规范化为 CRLF） |
| 真实客户端 WCU UIA/前台交互 | 未执行；不作通过声明 |
| DSH/Host 重载、重启或热更新 | 未执行 |

六项 skip 是环境相关的 UI/React/semver 检查；不计入通过数。`npm test` 已改为 Node 测试文件 glob，以支持 Windows 路径。回归覆盖四类风险、MCP/app_call 身份分类、WCU 当前 PID/profile 探测、`Start-Process`、无弹窗拒绝、单次授权、派发前取消/信号恢复与 `tools/result` 最终结果诊断；既有模式、场景保护、自主/汇报及客户端注册测试保持。

本轮未验证真实客户端 WCU UIA/前台操作；运行中的 DSH/Host 未关闭、重启、刷新或重载，Yu-tao-Li 服务未重启。下方 v0.2.7 报告仅为历史记录。

---

# dsh-execution-mode v0.2.7 测试报告

日期：2026-12-06 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`
测试对象：v0.2.7 源码与打包产物。**运行中的 DSH 客户端/Host 未被关闭、退出、重启、刷新或重新加载；Yu-tao-Li 服务未重启；没有强制热更新插件。**

v0.2.7 重点修复与 Yu-tao-Li `dsh-computer-use-win` 的兼容性：明确后台的 UIA/PostMessage 调用不再误弹窗，可能自动回退前台的调用仍受 Execution Mode 检查。

## 1. 只读核实结果

| 项目 | 实测 |
| --- | --- |
| 本机实际加载 | **dsh-computer-use-win 0.6.6**（`%TEMP%\dsh-wcu-control-*` 的 `settings.json` 与 profile `package.json`） |
| 审查版本 | **0.6.7 / `7a7ea4c`**（GitHub 只读获取；与 0.6.6 的执行语义差异只有 `LIBRARY_TARGET` 与 data path） |
| 工作方式 | `desktopTarget: "quiet"`，`workMode: quiet` |
| 浏览器 | `browserFirst: true`，`browserEnabled: true`，`browserAttachUser: false`，扩展启用 |
| 桌面工具 | `computerUseEnabled: true`，全部工具启用 |
| 虚拟机 | `vmBackend: "hyperv"`，但 `desktopTarget` 不是 hyperv，当前仍走本机 quiet |
| 实际语义依据 | `mcp/catalog.mjs`、`mcp/server.mjs`（`mayUpgrade`/`modeArgs`/`launchApp`）、`mcp/policy.mjs`、`scripts/windows-uia.ps1`（click/double_click/keypress/type_text/set_value/invoke/scroll 分支） |

## 2. 可复现命令

```powershell
git clone https://github.com/Namiyau/dsh-execution-mode.git
cd dsh-execution-mode
node --check index.js client.js lib/policy.js lib/store.js lib/activity.js lib/wincu.js
node --test --test-force-exit --test-timeout=30000 test/
```

UI 用例需要 React 19 + jsdom，把 `DEM_RENDER_DIR` 指向装有这两个包的临时目录。Yu-tao-Li 兼容用例在未安装该插件时自动跳过安装对照项。

## 3. 分类结果与验证

### 3.1 严格后台（不弹窗）

| 调用 | 依据 |
| --- | --- |
| `click` / `double_click` + `dispatch:"background"` | PostMessage；失败 `background_unavailable`，不会本次自动前台 |
| `keypress` + `dispatch:"background"` | 单字符 WM_CHAR；和弦直接报错 |
| `type_text` + `method:"background"` | WM_CHAR；无剪贴板/前台 |
| `set_value` + `fallbackType:false` | 仅 ValuePattern/EM_REPLACESEL |
| `invoke` + `fallbackClick:false` | 仅 UIA pattern |
| `invoke` + `action:expand/collapse/scroll_into_view` | 仅 UIA pattern |
| `close_window` / `move_window` | WM_CLOSE / SetWindowPos，`activate` 被忽略 |
| `launch_app` + `desktop:"background"` | 隐藏桌面 |
| 浏览器页面 | `browserTab`、`t...:数字`、`t...:address`、`new-tab`、`b...:new-tab`、`b...:connect`、`b...:library-*` |

Host 测试：smart / background-first / force-background 三种模式逐项调用，全部 `allow` 且问题数 0；诊断日志包含 `channel`、`fallback:"none"`、`wincu:"quiet"`。

### 3.2 可能自动回退前台（仍检查）

| 调用 | 真实语义 |
| --- | --- |
| 默认元素 `click` | UIA 失败后 `Assert-InputAllowed` → `WCU_NEEDS_INPUT` → server `mayUpgrade` 前台重试 |
| 元素 `scroll` | ScrollPattern 失败后升级真实滚轮 |
| `type_text` `auto` | Win32 编辑后台；其他控件借用窗口剪贴板粘贴 |
| 默认 `invoke` | 无 pattern 时 fallback click（真实输入） |
| 默认 `set_value` | 无 ValuePattern 时 focus + 全选 + 粘贴 |
| `launch_app` 未指定 desktop | quiet 先试隐藏桌面，不可用时回退当前桌面 |

测试：background-first 下默认元素 click 触发 1 次确认；force-background 下直接拒绝且不弹窗；`fast` 模式下严格 UIA 参数也按前台（因为 `modeArgs` 加 `activate:true`）。

### 3.3 浏览器、隐藏桌面、VM

- 浏览器页面 ID 与实际安装 `catalog.mjs` 的 `isBrowserElementId` 对照通过（0.6.6）；0.6.7 的 library targets 用 fixtures 覆盖。
- `browserTab:"desktop"` + 坐标按桌面前台；页面坐标不当作桌面坐标。
- 隐藏桌面 `launch_app desktop:"background"` 与严格后台 UIA 参数按后台；真实键鼠不会被自动升级。
- `desktopTarget:"hyperv"` 时所有 wincu 调用按后台（来宾内操作），测试用测试钩子模拟；未修改实际 VM 配置。
- 未缓存窗口归属，不信任过期句柄；这是有意的保守选择，报告限制中注明。

### 3.4 batch

- 顶层 `browserTab/windowTitle/processId/nativeWindowHandle/activate` 与每个 `steps[].arguments` 合并后逐项分类。
- 全部后台（含 `wait`）→ background；出现前台（如默认元素 click）→ foreground；出现未知步骤/桌面 batch 内页面元素 → unknown。
- 顶层 `activate:true` 会使后续步骤按前台。
- `testCase:run` 未知（保存的工作流不可见）；`testCase:list/show/save` 与 `experience:list/save/forget` 后台。

### 3.5 诊断

- `state` 与 `diagnostics` 返回只读 `wincu` 信息：版本、`desktopTarget`、`workMode`、`vmBackend`、`browserFirst`。
- 日志记录 `channel`（browser/desktop/hidden/vm/workflow）、`fallback`（none/possible/unknown）、`wincu` 工作方式、风险/证据、许可/拒绝/派发/结果；确认弹窗显示通道、回退风险、确认来源（Execution Mode）和许可范围。
- 不记录窗口标题、输入内容、凭据或完整命令。

## 4. 测试统计

| 类型 | 结果 |
| --- | --- |
| 源码回归 | **91 项：90 通过 + 1 项跳过**（跳过项是 `semver` 范围检查，本机插件目录未安装 `semver`） |
| Host 生命周期 | 39 项通过（pre-execute / execute / result / RPC / 三轴 / 场景 / 预约） |
| Yu-tao-Li 兼容 | 6 项通过（v0.6.6 fixtures、v0.6.7 library、fast/hyperv、batch、实际 catalog 对照、只读探测） |
| Windows 探针实测 | 通过（媒体会话、摄像头/麦克风、窗口覆盖、显示器数、并发采样） |
| 打包解压 | 17 个文件哈希与源码一致；packaged `apply` 成功 |
| 真实 DSH 客户端验收 | **未执行**（不重载 Host） |
| Yu-tao-Li 实机联调 | **未执行**（不重启其服务；分类基于真实源码与本地安装 schema） |

## 5. 未验证与限制

- 没有在真实 DSH 客户端里重新加载 v0.2.7；Host 行为是模拟 ctx + 真实工具生命周期钩子。
- 没有重启 Yu-tao-Li，也没有实机执行 UIA/PostMessage 操作；分类依据是其 0.6.6/0.6.7 源码与实际安装 schema。
- 隐藏桌面/VM 的“隔离”判断来自 `desktopTarget` 与 `launch_app desktop:"background"`；不缓存窗口归属，因此不会把普通桌面窗口误判为隐藏窗口。
- `fast` 模式的判定基于 `modeArgs` 源码；实际运行模式以 `settings.json` 为准，读取失败时退回参数语义。
- 屏幕共享/游戏等场景识别的限制与 v0.2.6 相同。
- 不响应 `AbortSignal` 的工具仍无法强制终止；插件只中止信号、停止后续派发并释放许可。

## 6. 敏感信息

诊断日志只记录：会话短 ID、callId、工具名、证据标签、活动等级/场景、通道、回退风险、决策。**不记录**窗口标题、命令全文、键入内容、网页内容、摄像头/麦克风内容或凭据。
