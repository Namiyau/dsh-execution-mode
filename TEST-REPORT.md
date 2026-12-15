# dsh-execution-mode v0.5.0 测试报告

日期：2026-12-15 · 环境：DeepSeek Harness Desktop `0.3.0-rc.2` / Windows / Node `v24.16.0`

| 检查 | 结果 |
| --- | --- |
| `npm test` | **30 tests：30 passed / 0 failed / 0 skipped** |
| `node --check index.js` | 通过 |
| `git diff --check` | 通过 |
| 真实客户端问答与最终组装提示词 | 未执行；不作通过声明 |
| DSH/Host 重载、刷新、重启或热更新 | 未主动执行 |

## v0.5.0 新增行为覆盖

- RPC 同源校验：无 Origin、外部 Origin、DNS rebinding 被拒绝；合法同源可用。
- 任务级 tracker 隔离、动态上限、成功重置；账本跨任务读/改/阻塞结算全部被拒绝。
- 工具 schema 不再暴露 `source`、`taskId`、`id`；模型记录恒为 `agent` 来源与 `decided/unverified` 状态；无用户来源伪造。
- 设置保存即时影响提示词与恢复逻辑；磁盘持久化失败明确反馈；旧账本按 scope 保留。
- 诊断输出 Host/Client/RPC/Prompt/工具/事件/持久化与 timed 能力证据。
- 恢复前端交互测试：Portal、向上展开、窄窗、resize、关闭、互斥、RPC、继承、卸载。

真实客户端问答、timed/pending、跨客户端并发与 Timeline/Auto-Resume 未验证，原因见兼容性矩阵。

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

## v0.4.1 UI 回归覆盖

- 自主/汇报菜单默认向上展开，左边距与按钮对齐，宽度分别为 340/260px，视口不足时自动切换方向并限制最大高度。
- Portal 挂载到 `document.body`；窄窗口与低高度场景不越界。
- 窗口 resize 重新定位；页面滚动、外部点击、ESC、再次点击 trigger 均可关闭；菜单内部点击不会误关。
- 两个菜单互斥；选项选择调用对应 RPC；子 Agent 继承状态下选项禁用；组件卸载后事件监听清理。
- `docs/ui-preview.html` 已更新为当前两按钮与向上展开设计，不再展示旧执行模式。独立 Playwright 浏览器验证了静态预览：正常窗口菜单向上展开且完全在视口内；420×360 窄窗口下自动固定到视口左上角且内部滚动，边界检查通过；深色/浅色配色下元素结构正常。该检查针对静态预览页，不等同真实 DSH 客户端交互验证。

## 明确未验证

- 真实 `ask_user_question` 交互、审批、计划审阅与迟到回复在客户端的最终表现。
- 旧会话在真实组装后的提示词撤回效果；仅通过 replacement/retirement 源码机制与本地注册检查验证。
- 跨任务、多会话真实并发与上下文压缩后的账本追溯。

本次未关闭、刷新、重启或重载 DSH/Host，未重启其他插件服务，未修改其他插件、Skill、权限或全局配置。

---

# 历史报告

- v0.3.0 / v0.2.8 的测试记录见对应 Git 标签与 Release；其中工具执行与前台相关结论已不适用于 v0.4.0。
