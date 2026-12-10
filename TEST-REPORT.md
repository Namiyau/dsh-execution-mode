# dsh-execution-mode v0.4.0 测试报告

日期：2026-12-10 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`

| 检查 | 结果 |
| --- | --- |
| `npm test` | **13 tests：13 passed / 0 failed / 0 skipped** |
| `node --check index.js` | 通过 |
| `git diff --check` | 通过 |
| 真实客户端问答与最终组装提示词 | 未执行；不作通过声明 |
| DSH/Host 重载、刷新、重启或热更新 | 未主动执行 |

## 覆盖内容

- 四种自主模式、两种汇报模式及 8 种组合的提示词独立性；原生模式不注入自主提示。
- 普通技术决策与必须用户介入问题的语义分类；推荐项只信机器可读字段，不被“推荐/继续”字样影响。
- 错误分类、失败签名、无进展上限 3 次与证据重置。
- 决策账本：来源、状态、验证、替代、阻塞分离与报告一致性。
- v0.3.0 设置与会话迁移：明确自主设置优先、旧 `mode` 映射、备份文件、幂等性。
- 模拟 Host：仅注册两个 Prompt Section 与 `decision_ledger`，不注册 tools/pre-execute、tools/execute 或 system-prompt/assemble。
- 决策工具的 record/update/list/report/blocker 生命周期；子 Agent 会话归属。
- 无进展只记录阻塞，不取消工具、不弹窗。
- 客户端注册：恰好两个输入框按钮，无旧执行模式按钮。
- 交付报告基于账本事实，分别陈述实际验证、模拟验证与未验证。

## 明确未验证

- 真实 `ask_user_question` 交互、审批、计划审阅与迟到回复在客户端的最终表现。
- 旧会话在真实组装后的提示词撤回效果；仅通过 replacement/retirement 源码机制与本地注册检查验证。
- 跨任务、多会话真实并发与上下文压缩后的账本追溯。

本次未关闭、刷新、重启或重载 DSH/Host，未重启其他插件服务，未修改其他插件、Skill、权限或全局配置。

---

# 历史报告

- v0.3.0 / v0.2.8 的测试记录见对应 Git 标签与 Release；其中工具执行与前台相关结论已不适用于 v0.4.0。
