# dsh-execution-mode v0.1.5 测试报告

日期：2026-12-04 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`
测试对象：v0.1.5 源码与打包产物。**运行中的 DSH 客户端/Host 未被关闭、退出、重启或重新加载；没有改动客户端版本。**

v0.1.5 的核心目标是让插件同时兼容正式版 DSH `0.2.2-rc.5` 与开发版 `0.2.3-alpha.2`。
兼容性结论来自**官方 npm 包源码与类型比对 + 真实 semver 评估 + 模拟 ctx 测试**；
没有第二台 `0.2.2-rc.5` 客户端可供实机安装，因此不声称"已在 0.2.2 实机运行"。

## 1. 可复现命令

```powershell
git clone https://github.com/Namiyau/dsh-execution-mode.git
cd dsh-execution-mode
node --check index.js client.js lib/policy.js lib/store.js lib/activity.js
node --test --test-force-exit --test-timeout=30000 test/
npm run probe
```

UI 用例需要 React 19 + jsdom，把 `DEM_RENDER_DIR` 指向装有这两个包的临时目录：

```powershell
$env:DEM_RENDER_DIR="<临时目录>"
node --test --test-force-exit test/client-*.test.mjs
```

测试代码全部在仓库内：

| 文件 | 覆盖 |
| --- | --- |
| `test/policy.test.mjs` | 模式/活动/场景/工具风险/提示词 |
| `test/activity.test.mjs` | 10s 历史窗口、输入掩码、探针 |
| `test/harness.test.mjs` | Host 生命周期、Guard、许可、互斥、modeRevision、子 Agent、RPC、跨版本提示词上下文 |
| `test/store.test.mjs` | 设置/会话迁移、日志边界 |
| `test/tool-schema.test.mjs` | 标准 JSON Schema required |
| `test/compat.test.mjs` | `engines.dsh` 范围、客户端清单字段 |
| `test/client-*.test.mjs` | slot 注册、SSR、真实 React 交互 |
| `test/probe-live.mjs` | 实时活动采样 |

## 2. 结果摘要

| 项目 | 结果 |
| --- | --- |
| 语法检查 | 5 个 JS 文件全部通过 |
| 回归测试 | **66 项：65 通过 + 1 项跳过**（跳过项是 `semver` 范围检查，本机插件目录未安装 `semver`；同一范围已用 DSH 同款 `semver` 手动验证，见 3.1） |
| `engines.dsh` 范围 | `>=0.2.2-rc.5 <0.3.0`；用真实 `semver`（DSH 同款依赖）验证 |
| 真实 DSH Schema 校验 | `assertSupportedJsonSchema` + `validateJsonSchemaValue` 通过 |
| 打包解压 | 全部文件哈希与源码一致；packaged `apply` 成功 |
| 实时活动采样 | 通过：前台 DSH、空闲约 643s → `idle`；预热后单次采样 0–1ms |
| v0.1.5 实际安装 | **未执行**（不重启/不重载当前客户端；安装时机由用户决定） |
| 0.2.2-rc.5 实机运行 | **未验证**（见第 6 节） |

## 3. 兼容性证据（官方 0.2.2-rc.5 包比对）

### 3.1 版本门槛

DSH 的 `@deepseek-ai/dsh-app-boot` 用下面的逻辑判断插件：

```js
function satisfies(runtimeVersion, range) {
  return range.trim() !== "" && semver.satisfies(runtimeVersion, range, { includePrerelease: true });
}
// engines.dsh 存在时，它单独决定；否则看 @deepseek-ai/dsh* 的 peerDependencies
```

用 DSH 同款 `semver` 实测：

```text
^0.2.3-alpha.2           0.2.2-rc.5=false  0.2.3-alpha.2=true   0.2.3-alpha.3=true   0.2.2=false
>=0.2.2-rc.5 <0.3.0      0.2.2-rc.5=true   0.2.3-alpha.2=true   0.2.3-alpha.3=true   0.2.2=true
```

因此旧版被正式版拒绝是**版本声明**问题；放宽到 `>=0.2.2-rc.5 <0.3.0` 后两个版本线都被接受。

### 3.2 Host API 逐项核对（0.2.2-rc.5 官方包）

| 插件使用 | 0.2.2-rc.5 实际 | 结论 |
| --- | --- | --- |
| `ctx.systemPrompt.section({ name, order, text })` | 存在；要求 `name`、有限 `order`、`text` | 兼容 |
| `PromptSection.replacement/retirement` | 0.2.3 才有；0.2.2 忽略未知字段 | 兼容（仅不替换旧文本） |
| `ctx.on('tools/pre-execute')` | 存在，返回 `{kind:'allow'|'deny'}` | 兼容 |
| `ctx.on('tools/execute')` + 替换 `exec.signal` | 存在，`ToolDispatchExecution` 明确允许替换 signal | 兼容 |
| `ctx.on('tools/result')` | 存在 | 兼容 |
| `ctx.tools.guard(fn)` | 存在，返回 `{reason, info?}` 或 `undefined` | 兼容 |
| `ctx.tools.register(def, { when })` | 存在；**要求** `output: { schema, render }` | 兼容（插件已是该形态） |
| `agent/created`、`agent/error` | 存在，payload 为 `{ agent }` | 兼容 |
| `session/event`（`turn/end`）、`session/disposed` | 存在 | 兼容 |
| `sessions.get(id)` / `sessions.list()` | 存在 | 兼容 |
| `userQuestions.ask({ questions, agent, signal })` | 存在；答案 `{ answers: [{ id, selected }] }` | 兼容 |
| `webServer.register({ kind, path, handler, auth })` | 存在；0.2.2 **没有路由鉴权**，`auth` 被忽略 | 兼容 |
| 客户端 `conversation.input.left` / `settings.section` | 均存在 | 兼容 |
| `dsh.bundle.patch` | 存在 | 兼容 |
| `dsh.client.{platform,inject}` | 存在（同类插件在正式版可用） | 兼容 |
| `dsh.client.immediately` | 未在 0.2.2 源码中找到读取点 | 未验证；未知字段被忽略，不影响加载 |

### 3.3 修复的两个真实不兼容

1. **子 Agent 识别**
   - DSH 会话头字段是 `delegationDepth`（0.2.2 与 0.2.3 一致），不是 `depth`。
   - v0.1.4 读取 `header.depth`，在真实运行时永远 `undefined`，子 Agent 被当作 Fork。
   - v0.1.5 改为 `header.delegationDepth ?? header.depth`；测试同时覆盖真实字段与合成回退。

2. **系统提示词的会话解析**
   - 0.2.2 的 `AssembleContext` 只有 `{ scope, signal }`，运行时额外传 `{ agent, scope: agent }`；没有 `session`。
   - v0.1.4 只读 `context.session`，在 0.2.2 上会退回默认模式，按会话切换不生效。
   - v0.1.5 依次解析 `session → agent.session → scope.session`；测试覆盖三种形态。

## 4. 用例覆盖

### 4.1 兼容性

- `engines.dsh` 接受 `0.2.2-rc.5`、`0.2.2`、`0.2.3-alpha.2/3`，拒绝 `0.3.0` 与 `0.2.1-rc.5`。
- 客户端清单 `dsh.bundle.patch`、`dsh.client.platform/inject`、`./client` 导出保持不变。
- 提示词在 `{ session }`、`{ agent }`、`{ scope }` 三种上下文下都解析到同一会话；无会话时回退默认模式。
- 子 Agent 用 `delegationDepth: 1` 与 `depth: 1` 都能被识别并实时继承父模式。

### 4.2 会话内切换 / modeRevision

- 运行中切换后，下一次 `tools/pre-execute` 立即使用新模式；提示词下一次组装更新。
- 旧确认被 `AbortController` 取消，回答后再次校验 revision；旧弹窗不能授权。
- 排队操作在获得执行权时校验 revision；临时许可绑定 revision；在途调用收到协作式 abort。
- 重新选择当前模式不撤销许可；修改默认模式只影响实际受影响的会话。

### 4.3 工具风险与路由

- Wincu：`browserTab` + 页面坐标 = 后台；桌面 `x/y` = 前台；`launch_app desktop:"background"` = 后台。
- `app_*` 不固定归 Copylee；未知 GUI 形状归未知，只读/元数据归后台。
- 未知 MCP 带桌面参数或 browser/page/tab 语义归未知；普通无界面 API 后台。
- 强制后台 Guard 异常 fail closed；普通 `git/npm/node/tsc`、文件操作、Headless 脚本不受影响。

### 4.4 UI

- slot 注册/id/order、locale、CSS、SSR。
- RPC 不可用时写入失败回退并显示"模式未保存"。
- 假 RPC 返回 `pending:true`：按钮 `…`；轮询到 `pending:false` 后 `✓`。

## 5. 打包与公开产物

- `dsh-execution-mode-0.1.5.tgz`，解压后全部文件与源码哈希一致，`apply` 成功。
- Release 资产与 SHA-256 见仓库 Release 页面与最终交付说明。

## 6. 未验证与限制

- **没有在真实 `0.2.2-rc.5` 客户端上安装运行**：本机只有 `0.2.3-alpha.2`，且按要求不关闭/重启/重载客户端。兼容性结论来自官方包源码、类型、真实 semver 与模拟 ctx，不等于实机验收。
- `dsh.client.immediately` 在 0.2.2-rc.5 中的读取点未找到；即使不支持，也只是延迟加载客户端 bundle，不影响功能。
- 0.2.2 没有提示词替换机制：切换模式后新约束会追加，旧文本仍留在历史里。
- 不响应 `AbortSignal` 的工具不能被强制终止；插件只停止后续前台派发并释放许可。
- 任意系统脚本无法被完全约束；分类基于参数/命令证据，存在漏判可能。
- 多会话真实并发下的鼠标键盘互斥只做逻辑测试。

## 7. 敏感信息

诊断日志只记录：会话短 ID、工具名、证据标签、活动等级/场景、决策。**不记录**窗口标题、命令全文、键入内容、网页内容或凭据。
