# dsh-execution-mode v0.2.0 测试报告

日期：2026-12-04 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`
测试对象：v0.2.0 源码与打包产物。**运行中的 DSH 客户端/Host 未被关闭、退出、重启或重新加载；没有改动客户端版本。**

v0.2.0 将“执行方式”和“自主模式”拆成两个独立维度：五种执行方式保留全部原有机制，四种自主模式通过独立 Prompt Section 控制提问与推进方式。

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
| 回归测试 | **72 项：71 通过 + 1 项跳过**（跳过项是 `semver` 范围检查，本机插件目录未安装 `semver`） |
| 20 种组合 | 5 执行 × 4 自主全部组合的提示词独立性通过 |
| 独立切换 | 自主切换不改变执行模式、不 bump modeRevision、不撤销前台许可；执行切换不改变自主模式 |
| 子 Agent 继承 | 两个维度均实时继承，子 Agent 不能单独切换 |
| 旧配置迁移 | v0.1.6 会话按原执行模式推导自主模式；新安装默认 随意 + 你看着办 |
| 双按钮 UI | 注册、SSR、菜单切换、失败回退通过 |
| 行为验证 | ZIP 打包、文件整理、普通代码修改：0 次提问、无设计文档/计划/额外工具、全部实际交付 |
| 真实 DSH Schema 校验 | `assertSupportedJsonSchema` + `validateJsonSchemaValue` 通过 |
| 打包解压 | 17 个文件哈希与源码一致；packaged `apply` 成功 |
| v0.2.0 实际安装 | **未执行**（不重启/不重载当前客户端） |

## 3. 双轴独立性用例

`test/policy.test.mjs`：

- `buildAutonomyPrompt('native') === ''`；其余三种自主模式都包含：
  - 简单任务直接执行、复杂任务自主设计规划实施
  - 禁止“是否批准设计/计划/开始执行/继续下一阶段”
  - 普通技术决策、自行修复、合理假设
  - 不绕过 DSH 安全审批、不伪造授权
  - 任务复杂度适配、防止过度工程化、优先复用、验证强度与风险匹配、目标导向
- 20 种组合：执行提示词只含执行段落，自主提示词只含自主段落；`casual + native` 两段都为空。
- 模式侧重：商量着来允许需求讨论但禁止流程审批；你看着办简单任务直接完成；我是智障无人值守、跳过并继续、不擅自扩大范围。

`test/harness.test.mjs`：

- `execution and autonomy switch independently`：
  - 先在前台模式取得许可；`set-autonomy` 后 revision 不变、许可仍为 granted、执行模式不变。
  - `set-mode` 后自主模式保持不变；`set-autonomy` 为 native 后自主段落为空。
- `subagents inherit autonomy live and cannot switch it`：
  - 父会话切 autopilot，子会话立即为 autopilot 且段落含“无人值守”。
  - 子会话 `set-autonomy` 返回 `subagent-inherits`。
  - 父会话切 native，子会话自主段落为空。
- `casual + native is the only fully transparent combination`：
  - 两个 Prompt Section 都为空，工具不声明；只切自主模式后自主段落出现。

`test/store.test.mjs`：

- 会话条目包含 `autonomy` / `autonomySource`。
- v0.1.2 字符串会话与 v0.1.6 旧条目迁移：按执行模式推导自主模式（foreground → collaborative）。
- 新安装 `settingsVersion: 3`、`defaultAutonomy: 'your-call'`。

`test/client-registration.test.mjs` / `client-interaction.test.mjs`：

- 注册 3 项：执行按钮（order 40）、自主按钮（order 41）、设置页。
- 自主按钮独立切换：点击 autopilot 后 `data-autonomy="autopilot"`、`✓` 生效，执行模式保持 smart。
- 执行按钮的 pending → effective 反馈保持。

## 4. 行为验证（真实子 Agent）

由于不能重载当前 Host，行为验证采用**真实子 Agent + 注入 v0.2.0 Autopilot 提示词**的方式，在独立临时目录执行三个简单任务，观察是否存在过度规划、过度询问或过度工程化：

| 任务 | 实际结果 | 提问 | 额外产物 |
| --- | --- | --- | --- |
| ZIP 打包 | 创建 3 个文本文件，`Compress-Archive` 打包，ZipFile 校验 3 个条目 | 0 | 无设计文档/计划/工具 |
| 文件整理 | 创建 5 个文件，按 txt/images/data 分类，校验根目录无散落文件 | 0 | 无 |
| 普通代码修改 | 创建 `add.js`（故意 `a-b`）与 `node:test` 用例，先失败，修正为 `a+b`，再通过；中途自行把 CJS 改为 ESM 解决 `require` 问题 | 0 | 无 |

三个任务均直接交付，没有出现“先写设计文档”“先请求批准计划”“为简单任务开发工具”的行为。

## 5. 兼容与安全

- 未拦截 `ask_user_question`；只通过提示词减少无意义提问。
- 未修改 DSH 审批服务、沙箱、权限预设。
- 后台优先仍会请求前台许可；强制后台仍拒绝前台动作；前台模式仍直接放行。
- `modeRevision`、工具路由、活动检测、Guard、子 Agent 继承全部保留；自主切换不触发任何撤销。
- 旧配置迁移保留原有行为；新用户默认 `随意 + 你看着办`。
- 插件本身不删除或修改任何用户的技能；本机技能清理是独立操作，见 v0.1.6 报告与 Skills Manager 状态。

## 6. 未验证与限制

- **未在真实运行中的 Host 上加载 v0.2.0**：按要求不重载插件；本轮验证是源码级、模拟 ctx、React/jsdom 与打包级。
- 行为验证是“注入提示词的子 Agent”，不是“加载 v0.2.0 后的真实会话”；两者提示词内容一致，但集成路径未实机验证。
- 历史会话仍可能保留旧提示词/技能文本；新段落会在下一次组装时加入。
- 不响应 `AbortSignal` 的工具、任意系统脚本等边界与 v0.1.6 相同。

## 7. 敏感信息

诊断日志只记录：会话短 ID、工具名、证据标签、活动等级/场景、决策。**不记录**窗口标题、命令全文、键入内容、网页内容或凭据。
