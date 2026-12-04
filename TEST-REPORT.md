# dsh-execution-mode v0.1.6 测试报告

日期：2026-12-04 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`
测试对象：v0.1.6 源码与打包产物。**运行中的 DSH 客户端/Host 未被关闭、退出、重启或重新加载；没有改动客户端版本。**

v0.1.6 的目标是：通过动态提示词增加与五种模式联动的自主执行策略，减少“反复确认设计方案/计划/阶段”的流程性询问，同时保留安全审批、前台确认和全部既有机制。

## 1. 本机技能清理（与插件分开处理）

通过现有 **Skills Manager** 的本地策略接口（`@michengai/dsh-skills-manager` 的 `setSkillEnabled`）可逆禁用，**未删除、未移动任何原始技能文件**，不影响 Claude Code / Codex 等其他客户端继续使用这些技能。

| 技能 | 来源 | 结果 |
| --- | --- | --- |
| `using-superpowers` | `~/.codex/skills` | 已禁用 |
| `brainstorming` | `~/.codex/skills` | 已禁用 |
| `executing-plans` | `~/.codex/skills`、`~/.claude/skills` | 两处均禁用 |
| `finishing-a-development-branch` | `~/.codex/skills`、`~/.claude/skills` | 两处均禁用 |

- 状态文件：`C:\Users\vrt20\.dsh\skills-manager\state.json`，只写入 `disabledSkills` 本地策略；源文件不变。
- 生效验证：本会话随后的技能目录已不再列出这四个技能（`using-superpowers`、`brainstorming`、`executing-plans`、`finishing-a-development-branch` 均消失），说明 Skills Manager 的策略已实时应用到技能目录。
- 保留：`test-driven-development`、`systematic-debugging`、`requesting-code-review`、`receiving-code-review`、`dispatching-parallel-agents`、`verification-before-completion`、`subagent-driven-development`、`writing-plans` 等；检查后未发现其他技能含强制设计/计划审批门禁。
- 重复来源排查：`.agents` 中没有同名技能；`.claude` 只有 `executing-plans` / `finishing-a-development-branch`，已一并禁用；`.codex` 是四个技能的主来源。

> 该清理是本机操作，不随插件分发；插件本身不会删除或禁用任何用户的技能。

## 2. 可复现命令

```powershell
git clone https://github.com/Namiyau/dsh-execution-mode.git
cd dsh-execution-mode
node --check index.js client.js lib/policy.js lib/store.js lib/activity.js
node --test --test-force-exit --test-timeout=30000 test/
npm run probe
```

UI 用例需要 React 19 + jsdom，把 `DEM_RENDER_DIR` 指向装有这两个包的临时目录。

## 3. 结果摘要

| 项目 | 结果 |
| --- | --- |
| 语法检查 | 5 个 JS 文件全部通过 |
| 回归测试 | **67 项：66 通过 + 1 项跳过**（跳过项是 `semver` 范围检查，本机插件目录未安装 `semver`；同一范围已用 DSH 同款 `semver` 手动验证） |
| 自主执行提示词 | 四种受管模式均注入；随意模式仍为空字符串 |
| 模式切换 | 切换后下一次提示词组装包含新模式的自主规则 |
| 子 Agent 继承 | 父会话切到强制后台后，子会话提示词包含“自主执行/无人值守” |
| 前台确认一致性 | 前台模式不再声称“自动请求确认”；智能/后台优先/强制后台各自描述真实行为 |
| 真实 DSH Schema 校验 | `assertSupportedJsonSchema` + `validateJsonSchemaValue` 通过 |
| 打包解压 | 17 个文件哈希与源码一致；packaged `apply` 成功 |
| v0.1.6 实际安装 | **未执行**（不重启/不重载当前客户端） |
| 真实无人值守长跑 | **未执行**（见第 6 节） |

## 4. 自主执行策略用例

`test/policy.test.mjs` 新增：

- 四种受管模式都包含共享自主规则：
  - `简单任务直接执行`
  - `复杂任务自行设计、规划并实施`
  - `是否批准设计` / `是否批准计划` / `是否继续下一阶段`
  - `普通技术决策`
  - `不绕过 DSH 的安全审批`
  - `不伪造用户回答或授权`
  - `先讨论`
- 模式侧重：
  - 智能：`用户不活跃时尽量自主推进`、`重要设计偏好`
  - 前台：`重要设计偏好`、`禁止反复进行流程性审批`、`直接放行，不额外询问`，且不再包含“自动请求用户确认”
  - 后台优先：`高度自主`、`仅在真正必要时询问`、`请求本次许可`
  - 强制后台：`无人值守`、`合理假设`、`跳过并继续`、`不存在前台确认`
- `buildPrompt('casual') === ''`：随意模式完全透明。

`test/harness.test.mjs` 新增/加强：

- 运行中从强制后台切到前台：下一次 `tools/pre-execute` 允许，提示词出现“自主执行/重要设计偏好/禁止反复进行流程性审批”。
- 再切回强制后台：下一次调用拒绝，提示词出现“无人值守/跳过并继续”。
- 子 Agent 实时继承父会话强制后台：子提示词包含“强制后台/自主执行/无人值守”。
- 随意模式：空提示词、不声明工具、不采样、不干预（原有测试保持）。

## 5. 安全与一致性检查

- 未禁用 `ask_user_question` 工具；只通过提示词减少无意义提问。
- 未修改 DSH 的审批服务、沙箱、权限预设或任何安全策略。
- 前台确认逻辑未改：智能/后台优先仍按原规则确认；前台模式仍直接放行；强制后台仍拒绝。
- `modeRevision`、实时切换、子 Agent 继承、Guard、工具路由、活动检测全部保留；v0.1.6 只新增提示词段落和一处按模式的确认文案。
- 提示词明确“自主执行不等于跳过验证”，保留测试与交付验证要求。

## 6. 未验证与限制

- **未在真实运行中的 Host 上加载 v0.1.6**：按要求不重载插件；本轮验证是源码级、模拟 ctx 和打包级。
- **未做真实无人值守长跑**：没有让一个真实 Agent 在强制后台模式下连续跑数小时；自主行为由提示词约束，不是硬编码门禁。
- 历史 Skill 上下文：已存在会话的历史消息里可能仍保留旧技能文本；新提示词明确“禁止流程性审批”，但旧文本仍在上下文中，效果取决于模型对“用户级/最新指令优先”的遵循。新建会话不会加载已禁用的四个技能。
- 技能清理只影响本机 DSH 的 Skills Manager 策略；其他客户端（Claude Code/Codex）仍可看到并使用原始技能文件。
- 不响应 `AbortSignal` 的工具、任意系统脚本等边界与 v0.1.5 相同。

## 7. 敏感信息

诊断日志只记录：会话短 ID、工具名、证据标签、活动等级/场景、决策。**不记录**窗口标题、命令全文、键入内容、网页内容或凭据。
