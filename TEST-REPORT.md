# dsh-execution-mode v0.2.5 测试报告

日期：2026-12-05 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`
测试对象：v0.2.5 源码与打包产物。**运行中的 DSH 客户端/Host 未被关闭、退出、重启、刷新或重新加载；没有强制热更新插件。**

v0.2.5 做两件事：修复潜在风险；新增独立的“汇报模式”第三轴（寡言 / 话痨）。

## 1. 可复现命令

```powershell
git clone https://github.com/Namiyau/dsh-execution-mode.git
cd dsh-execution-mode
node --check index.js client.js lib/policy.js lib/store.js lib/activity.js
node --test --test-force-exit --test-timeout=30000 test/
```

UI 用例需要 React 19 + jsdom，把 `DEM_RENDER_DIR` 指向装有这两个包的临时目录。

## 2. 结果摘要

| 项目 | 结果 |
| --- | --- |
| 语法检查 | 5 个 JS 文件全部通过 |
| 回归测试 | **77 项：76 通过 + 1 项跳过**（跳过项是 `semver` 范围检查，本机插件目录未安装 `semver`） |
| 40 种组合 | 5 执行 × 4 自主 × 2 汇报全部组合的提示词独立性通过 |
| 三轴独立切换 | 汇报切换不改另外两轴、不 bump revision、不撤销许可 |
| 子 Agent 继承 | 三轴均实时继承，均不能单独切换 |
| 旧配置迁移 | v0.2.0 会话补 `reporting: quiet`；新安装默认 随意 + 你看着办 + 寡言 |
| 双按钮→三按钮 | 注册 4 项（执行/自主/汇报/设置），汇报按钮单击切换 |
| 行为验证 | 同一多步任务：寡言 1 条过程消息，话痨 5 条；均 0 次提问、直接交付 |
| 真实 DSH Schema 校验 | `assertSupportedJsonSchema` + `validateJsonSchemaValue` 通过 |
| 打包解压 | 17 个文件哈希与源码一致；packaged `apply` 成功 |
| v0.2.5 实际安装 | **未执行**（按要求不重载当前客户端） |

## 3. 修复项与验证

### 3.1 未知 MCP 的窗口/桌面动词

`classifyUnknownMcp` 现在检查工具名中的 `window / activate / foreground / focus / desktop / mouse / keyboard / click / type / keypress / drag / scroll / input / sendkeys`：

- `mcp__unknown__activate_window`、`window_focus`、`desktop_click`（无参数）→ **unknown**，不再后台。
- `list_windows` 这类只读前缀仍 **background**；一旦带 `windowTitle` 等桌面参数 → **unknown**。
- 普通无界面 API（无桌面参数、无桌面动词）仍 **background**。

### 3.2 UIA 回退真实前台

按 wincu 0.6.6 的真实工具描述修正：

| 调用 | 旧判定 | 新判定 | 原因 |
| --- | --- | --- | --- |
| `set_value` 桌面元素 | background | **unknown** | ValuePattern/EM_REPLACESEL 失败时会 focus-and-type |
| `set_value` 浏览器页面元素 | background | background | 页面通道，不碰桌面 |
| `type_text` `auto` / `clipboard` 桌面 | background | **unknown** | 非 Win32 编辑会借用窗口粘贴 |
| `type_text` `method:'background'` | background | background | 明确后台投递 |
| `type_text` `sendinput` | foreground | foreground | 真实键鼠 |
| `click` `dispatch:'background'` 桌面 | background | **unknown** | 目标丢弃消息时会重试前台 |
| `invoke` 默认 `fallbackClick:true` | unknown | unknown | 保持 |
| `invoke` `fallbackClick:false` | background | background | 保持 |
| `double_click` 仅 elementId | unknown | unknown | 后台投递未验证 |

### 3.3 本地匿名 RPC 边界

- loopback 之外仍 403。
- 新增**同源 Origin 校验**：浏览器请求的 `Origin` 必须与 `Host` 一致；`http://evil.example` → 403，`http://127.0.0.1:<port>` → 200。无 Origin 的非浏览器客户端（curl/测试）在 loopback 上允许。
- `set-mode` / `set-autonomy` / `set-reporting` 只接受**仍然存活**的会话；未知会话 → `unknown-session`；sessionId 长度上限 200。
- 设置写入仍只接受已知字段，由 `normalizeSettings` 收敛。

### 3.4 旧 RPC 响应覆盖新状态

客户端 `useExecutionState` 增加请求序号：只有最新一次 `state` 响应可以写入 UI；慢响应、切换会话前发出的响应会被丢弃。切会话时序号递增并清空旧状态。

### 3.5 兼容性、持久化与资源

- `settingsVersion` 4；v0.2.0 会话补 `reporting: quiet`，不改变执行/自主状态。
- 未新增定时器、轮询或额外 Agent；汇报模式只增加一个 Prompt Section。
- 原有执行方式、工具路由、活动检测、前台许可、Guard、modeRevision 全部保留。

## 4. 汇报模式用例

`test/policy.test.mjs`：

- 40 种组合：执行提示词只含执行段、自主提示词只含自主段、汇报提示词只含汇报段；`casual + native` 执行/自主为空，汇报仍按 quiet/talkative 注入。
- 寡言：减少非必要文字、不逐条解释工具调用、重要风险/最终交付仍说明、不得掩盖风险。
- 话痨：开始说明目标、重要阶段主动汇报、汇报后继续、不重复、不机械播报、不把内部思考当进度、不增加无意义询问。

`test/harness.test.mjs`：

- 汇报切换：先取得前台许可；`set-reporting` 后 revision 不变、许可仍 granted、执行/自主不变。
- 子 Agent 继承：父切 talkative，子立即 talkative 且段落含“话痨”；子 `set-reporting` 返回 `subagent-inherits`。
- RPC：跨站 Origin 403；同源 200；未知会话 `unknown-session`。

`test/client-*.test.mjs`：

- 注册 4 项：执行 40、自主 41、汇报 42、设置。
- 汇报按钮单击：`data-reporting` quiet → talkative，`aria-pressed` 同步，执行/自主不变。
- 执行按钮 pending→effective、自主按钮独立切换保持。

## 5. 真实汇报效果对比

同一多步任务（TDD 修复 + ZIP 打包 + 校验），分别以寡言/话痨策略运行真实子 Agent：

| 指标 | 寡言 | 话痨 |
| --- | --- | --- |
| 可见过程消息 | **1 条**（最终交付） | **5 条**（目标、环境/失败、修复/测试、ZIP、最终） |
| messages.log 大小 | 650 B | 1777 B |
| 提问次数 | 0 | 0 |
| 额外文档/计划/工具 | 无 | 无 |
| 任务结果 | 测试通过、ZIP 2 条目 | 测试通过、ZIP 2 条目 |

说明：子 Agent 场景下的“可见消息”是它对父会话的输出，不是真实桌面用户的 UI 气泡；行为差异（1 vs 5 条、内容结构）是真实产生的，但最终 UI 呈现未在重载后的 Host 上实机验证。

## 6. 未验证与限制

- **未在真实运行中的 Host 上加载 v0.2.5**：按要求不重载；验证为源码级、模拟 ctx、React/jsdom、打包级。
- 汇报行为的“用户可见中途消息”依赖模型在工具调用之间输出助手消息；DSH 是否在特定 UI 中折叠/流式显示由 DSH 决定，插件不拦截工具日志或伪造消息。
- 历史会话可能保留旧提示词；新段落下一次组装生效。
- 不响应 `AbortSignal` 的工具、任意系统脚本等边界与 v0.2.0 相同。

## 7. 敏感信息

诊断日志只记录：会话短 ID、工具名、证据标签、活动等级/场景、决策。**不记录**窗口标题、命令全文、键入内容、网页内容或凭据。
