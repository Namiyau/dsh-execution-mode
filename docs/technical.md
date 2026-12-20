# dsh-execution-mode v0.5.3 技术说明

> 项目定位：工具选择自由，前台权限交给工具自身；本插件只负责自主、汇报、决策与交付。基于实测 DSH 0.3.0-rc.2，`engines.dsh` 允许 0.3.0-rc.2 ～ 0.3.x；详见 [兼容性矩阵](COMPATIBILITY-MATRIX.md)。用户向介绍见 [README](../README.md)。

## 模块

| 文件 | 职责 |
| --- | --- |
| `index.js` | Host 生命周期、两个 Prompt Section、`decision_ledger` 工具、RPC、无进展观察 |
| `lib/policy.js` | 四种自主 / 两种汇报定义、设置归一化、提示词构建、安全边界 |
| `lib/store.js` | 设置、会话覆盖、决策账本、诊断日志的原子持久化与 v0.3.0 迁移 |
| `lib/decision.js` | 问题语义分类、推荐项选择、错误分类、无进展计数（确定性，无额外 LLM） |
| `lib/ledger.js` | Host 管理的任务级决策账本与阻塞记录 |
| `lib/delivery.js` | 基于账本和实际结果的交付报告 |
| `client.js` | 两个输入框按钮与设置/账本查看界面 |

已删除：`lib/activity.js`、`scripts/activity.ps1`、`lib/wincu.js`、`lib/adapters.js`、`lib/broker.js`、`lib/registry.js`、`lib/guidance.js` 及对应测试。没有 Windows 活动探针、前台 Gate/Guard、工具风险分类、后台定时器或 PowerShell 子进程。

## 自主与提示词

- `dsh-execution-mode` 段落返回空文本并通过 replacement/retirement 撤回旧执行模式说明，不改写历史会话。
- `dsh-execution-mode-autonomy` 与 `dsh-execution-mode-reporting` 使用官方 `systemPrompt.section()`；原生自主模式返回空串，完全保留 DSH 原生提问策略。
- 子 Agent 实时继承父会话自主与汇报模式；`revision` 用于使旧决定失效，不取消普通工具调用。

## 决策边界（基于本机 DSH 0.3.0-rc.2 实证）

- `ask_user_question` 是 legacy 阻塞工具，schema 只有 `questions`（id/question/header/options/multi_select），没有 `timeout`、`recommended`、`default` 或来源字段；答案为 `{answers:[{id,selected,custom?}]}`。
- `askTimed` / `answer` / `pending` / 迟到回复属于 opt-in `mode:'timed'`，当前安装未启用；`pending` 也不代表用户选择。
- `user-questions/request` 是 waterfall，抢答后答案与人类输入在协议层不可区分；伪造答案会影响计划审阅审批与 `approval/asked`/`approval/decided` 审计。
- 因此 v0.5.0 只观察原生问答 waterfall 的真实答案，不抢答、不构造用户消息或批准。模型写入的决策恒为 `agent` 来源；timed/pending 需用户自行 opt-in，当前环境未启用。

## 账本

状态：decided / implemented / verified / unverified / superseded / revoked；来源：agent / user / native-tool。账本有大小与保留期上限，写入 `plugin-data/dsh-execution-mode/state.json`。`decision_ledger` 支持 record / update / list / report / blocker / resolve-blocker，不负责批准任何工具。

## 恢复与交付

`tools/result` 只观察错误签名；同类错误达到上限后写入阻塞（不取消工具、不弹窗），并记录错误类别。交付报告由账本与真实结果生成，实际验证、模拟验证、未验证分别陈述。

## 验证

自动化 31 项通过。真实客户端已通过官方插件热重载恢复官方 RPC 通道，未重启或关闭 DSH 客户端；真实客户端问答链、timed/pending 与跨客户端并发仍未验证。
