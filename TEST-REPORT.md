# dsh-execution-mode v0.1.4 测试报告

日期：2026-12-03 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`
测试对象：v0.1.4 源码与打包产物。**运行中的 DSH Host 仍保持 v0.1.3；没有重启、退出或重新加载 DSH 客户端/Host。**
按用户要求，v0.1.4 的安装时机由用户决定。

## 1. 可复现命令

```powershell
git clone https://github.com/Namiyau/dsh-execution-mode.git
cd dsh-execution-mode
node --check index.js client.js lib/policy.js lib/store.js lib/activity.js
node --test --test-force-exit --test-timeout=30000 test/
npm run probe
```

UI 用例需要 React 19 + jsdom。把 `DEM_RENDER_DIR` 指向一个装有这两个包的临时目录：

```powershell
$env:DEM_RENDER_DIR="<临时目录>"
node --test --test-force-exit test/client-*.test.mjs
```

测试代码全部在仓库内：

| 文件 | 覆盖 |
| --- | --- |
| `test/policy.test.mjs` | 模式/活动/场景/工具风险/提示词 |
| `test/activity.test.mjs` | 10s 历史窗口、输入掩码、探针 |
| `test/harness.test.mjs` | Host 生命周期、Guard、许可、互斥、modeRevision、子 Agent、RPC |
| `test/store.test.mjs` | 设置/会话迁移、日志边界 |
| `test/tool-schema.test.mjs` | 标准 JSON Schema required |
| `test/client-registration.test.mjs` | slot/id/order/locale/CSS |
| `test/client-render.test.mjs` | React SSR 冒烟 |
| `test/client-interaction.test.mjs` | 真实 React 交互、失败回退、pending→effective |
| `test/probe-live.mjs` | 实时活动采样 |

## 2. 结果摘要

| 项目 | 结果 |
| --- | --- |
| 语法检查 | 5 个 JS 文件全部通过 |
| 回归测试 | **62/62 通过**（含 3 项 React/jsdom UI 测试） |
| 实时活动采样 | 通过：前台 DSH、空闲约 643s → `idle`；预热后单次采样 0–1ms |
| 真实 DSH Schema 校验 | `assertSupportedJsonSchema` + `validateJsonSchemaValue` 通过 |
| 打包解压 | 15+ 文件哈希与源码一致；packaged `apply` 成功 |
| v0.1.4 实际安装 | **未执行**（尊重用户决定安装时机） |
| GitHub 仓库/Release | 见第 6 节 |

## 3. v0.1.4 重点用例

### 3.1 会话内实时切换 / modeRevision

- `live mode switch applies to the next call and the next prompt assembly`
  - 强制后台 → 前台：下一次 `computer left_click` 允许；动态提示词下一次组装出现「前台」。
  - 前台 → 强制后台：下一次调用立即拒绝，无需结束任务。
- `modeRevision invalidates an open confirmation and prevents an old grant`
  - 智能 + 高干扰场景打开确认；切换强制后台后 `questions[0].signal.aborted === true`。
  - 旧弹窗仍被回答「允许」，但版本校验拒绝，`permission.state === 'none'`。
- `mode switch aborts in-flight foreground work and reports pending`
  - 已放行调用执行中切换模式：`exec.signal.aborted === true`。
  - `set-mode` 返回 `pending: true`；调用结束后 `state.pending === false`。
- `re-selecting the same mode keeps the current grant`
  - 重新选择当前模式不递增 revision、不撤销许可。
- `changing the default mode invalidates existing temporary grants`
  - 默认模式前台 → 智能：受影响的会话许可撤销；子 Agent 版本随父链变化。
- `a parent mode change invalidates a child confirmation`
  - 子 Agent 的确认在父模式切换时被 abort，回答也不能授权。

### 3.2 子 Agent 继承

- `subagents inherit live and cannot switch their own mode`
  - `depth:1` 子会话 `state.inherited === true`；父 smart → 子 smart；父 force → 子 force。
  - 子 `set-mode` 返回 `error.code === 'subagent-inherits'`，不写入覆盖。
  - 父切换会撤销子已持有的前台许可。
- `a subagent cannot fall back to its own stored user override`
  - 父会话已不存在、子会话残留旧 v0.1.3 `source:'user'` 覆盖时，仍只使用 `inherit` 快照/默认值，不会放宽为旧用户模式。
- `forks snapshot the parent mode and remain independent`
  - `depth:0` fork 在创建时快照父模式，父后续切换不影响 fork。

### 3.3 工具风险分类

- Wincu 目标语义：
  - `click {browserTab, x, y}`、`double_click {browserTab, x, y}`、`move/scroll {browserTab, x, y}` → **后台**。
  - `click {elementId:'t1abcd:node-7'}`、`web:t1abcd:...`、`browserTab + elementId` → **后台**。
  - `click {x, y}`、`browserTab:'desktop' + x/y` → **前台**。
  - `launch_app {desktop:'background'}` → 后台；`current`/省略 → 前台。
  - 桌面 `invoke` 默认 fallbackClick → 未知；`fallbackClick:false` → 后台。
  - `batch` 页面 tab → 后台；桌面 click/clickText/invoke → 未知；list/show/save → 后台；run → 未知。
- `app_*` 归属：
  - `app_list_tools`/`app_get_state` → 后台；`app_click`/`app_type_text` → 未知。
  - `app_call` 只读/`--help` 后台；GUI 目标前台；无法判断未知。
- 未知 MCP：
  - 普通 API 后台；带 `x/y`、`browserTab`、`desktop` 等参数的未知；
  - `mcp__unknown__browser_click` / `page_list` / `tab` → 未知（不会走原生 `browser_*` 后台分支）。
- Playwright：
  - 页面操作后台；`browser_run_code_unsafe` 页面专用后台、headed/launch 前台、仅 filename 未知。
- DoYourWeb：
  - `browser_*` 页面通道后台；`browser_act.steps[].op` 写入证据（如 `browser-lane:click+extract`）。
- 脚本：
  - `git/npm/pnpm/node/tsc/python` 后台；
  - `--headed`/`headless:false`/Selenium 默认/可见 `Start-Process`/`Invoke-Item`/`start notepad`/`wscript`/pyautogui 前台；
  - Playwright/Puppeteer 默认 headless、`--headless`、隐藏窗口后台。

### 3.4 智能模式与活动

- 默认 15s、10s 窗口；1 次输入不阻止前台；3 次以上或持续输入为 active。
- 场景需佐证：Steam/飞书/Teams/javaw 仅进程名不判高干扰；全屏游戏、会议标题、播放器等组合证据。
- 自动许可在 active/high 撤销；用户明确许可不因仍活跃反复撤销；未知风险询问。
- 随意模式：空提示词、不声明工具、不采样、不干预。

### 3.5 UI

- slot 注册/id/order、locale、CSS、SSR 渲染。
- RPC 不可用时写入失败回退到确认值并显示「模式未保存」。
- 假 RPC 成功返回 `pending:true`：按钮 `data-switch="pending"`、徽标 `…`；1 秒轮询到 `pending:false` 后 `data-switch="effective"`、徽标 `✓`。
- v0.1.4 菜单对继承中的子 Agent 显示继承说明并禁用模式项（Host 同时拒绝）。

## 4. 实时采样与 Schema

实时采样（v0.1.3 环境，活动探针未改）：

```
first sample (490ms): ok=true process=DeepSeek Harness fullscreen=false idle=643016ms
t+1s level=idle scene=- events=0 confidence=low idle=643s (sample 1ms)
...
t+6s level=idle scene=- events=0 confidence=low idle=648s (sample 1ms)
```

真实 DSH Schema 校验器：

```
assertSupportedJsonSchema: parameters + output ok
validateJsonSchemaValue: sample outputs ok
```

## 5. 运行中的 Host

- 当前安装仍是 v0.1.3；未关闭、退出、重启或重新加载 DSH 客户端/Host。
- v0.1.3 曾实测匿名 loopback RPC 200、设置迁移 15s；v0.1.4 的 RPC 字段（revision/pending/inherited）由单元测试覆盖，未在真实 Host 上激活验证。
- 安装/热重载步骤见 README；如果用户选择安装，插件行关/开即可，客户端 JS 可能需要刷新页面（不是重启进程）。

## 6. GitHub 发布验证

- 仓库：https://github.com/Namiyau/dsh-execution-mode
- Release：https://github.com/Namiyau/dsh-execution-mode/releases/tag/v0.1.4
- 安装包：`dsh-execution-mode-0.1.4.tgz`
- 发布后实际下载 Release 资产并重新计算 SHA-256，与 Release 说明一致（见最终交付信息）。
- 发布前扫描：无 Token、Cookie、OAuth 凭据、本机会话日志、DSH 完整配置或私人项目文件；README 中本机绝对路径已移除。

## 7. 敏感信息

诊断日志只记录：会话短 ID、工具名、证据标签、活动等级/场景、决策。**不记录**窗口标题、命令全文、键入内容、网页内容或凭据。

## 8. 未验证与限制

- v0.1.4 未在真实 DSH 页面/Host 中激活；状态徽标、继承菜单禁用、真实问答弹窗关闭时延为 UI/jsdom 与逻辑测试，不是实机验收。
- 未验证与其他插件同时启用时的 HMR 顺序。
- 真实多会话并发下的鼠标键盘互斥只做逻辑测试。
- 不响应 `AbortSignal` 的工具不能被强制终止；插件只停止后续派发并释放许可。
- 任意系统脚本无法被完全约束；分类基于参数/命令证据，存在漏判可能。
- README 截图是 `docs/ui-preview.html` 按插件实际 CSS 变量、图标和文案渲染的界面示意，不是用户桌面截图（避免包含私人会话内容）。
