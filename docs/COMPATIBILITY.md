# dsh-execution-mode v0.3.0 兼容性与能力边界

日期：2026-12-10。除本会话系统提示词由 DSH 自动更新外，未关闭、刷新、重启或重新加载 DSH/Host，未重启其他插件服务，未修改其他插件、Skill、权限或全局配置。

## 运行环境（只读核实）

| 项目 | 上游最新 | 本机实际加载 | 备注 |
| --- | --- | --- | --- |
| DSH | deepseek-ai/deepseek-harness `master` | `0.2.3-alpha.2` | `Runtime.getVersion` 与安装目录一致 |
| Execution Mode | v0.2.8（`upgrade/v0.2.8`） | 本地链接，目标 v0.3.0 | 本分支基于 v0.2.8 提交 `77c055d` |
| Yu-tao-Li | `Yu-tao-Li/dsh-computer-use-win` v0.6.9 | 0.6.6 | `browserFirst:true`、`desktopTarget:quiet`、full 模式 |
| Copylee | `copylee711/dsh-computer-use` v1.2.5 | 1.2.5 | `workMode:quiet`、`sessionMode:off`、`accessMode:per-app` |
| DoYourWeb | `SheepofSheep/dsh-doyourweb` ver0.2.9 | 0.2.7 | 桥接端口监听，扩展配对文件存在 |
| Native Shared Browser | `Ruak/dsh-native-shared-browser` v1.2.0 | 1.2.0 | 已启用，`native_shared_browser` 工具可见 |
| Playwright MCP | `microsoft/playwright-mcp` v0.0.86 | 0.0.86 | `--extension --background`，25 个 MCP 工具可见 |
| Playwright CLI/Core | v1.65.2 / CLI 0.1.25 | core 1.64.0、CLI 0.1.25 | 开发库/CLI，不是 DSH 工具 |
| Puppeteer | npm 26.1.0 | 未安装 | 不虚构 DSH 工具名 |

## 已实现的统一控制

- **Tool Registry**：从实际可见工具名生成能力目录；未观测到的工具不标注为可用，不安装额外工具。
- **Tool Guidance**：三种可逆策略（原生/统一/精简）。使用官方 `systemPrompt.section()` 与 `system-prompt/assemble` waterfall，只对已验证的 WCU 0.6.x `mcp:wincu` 段中一句 `Browser-first policy` 做限定，保留其余操作知识、安全和登录说明。设置或插件卸载后恢复原生行为。
- **Foreground Broker**：Executor 前置判定统一；单次或有限任务许可，绑定模式 revision、工具、时限；任务结束、取消、模式切换立即失效；许可与真实前台资源锁分离；跨会话前台互斥沿用既有 Lease/Mutex。
- **Tool Adapters**：版本感知读取 WCU quiet/fast/hyperv/页面/隐藏桌面与 Copylee collab/efficient/quiet/background 的真实通道；不再按 `click`/`type`/`window` 关键词猜前台。

## 适配层有限兼容

- WCU：严格后台参数（`dispatch:'background'`、`method:'background'`、`fallbackType:false`、`fallbackClick:false`、`launch_app desktop:'background'`）可避免 quiet→前台升级；`WCU_NEEDS_INPUT`、自动升级调用按 conditional 阻止，不弹窗。蓝框/光晕不是接管证据。
- Copylee：本机 quiet 模式可在无后台路线时短暂借用前台并归还，这是插件原生行为，Execution Mode 无法在不改上游的前提下取消；`background` 模式下 `request_access({foreground:true})` 的 DSH 审批仍由该插件原生发起。
- DoYourWeb：`browser_*` 经 CDP 后台执行；`browserTabs.focus` 会真实置前但属于 Client Service，不在工具 schema 内；`app_*` 的 `foreground:true` 走本插件授权路径。
- Playwright MCP：本机 `--background` 默认不激活标签；`browser_tabs`/dialog/upload/`browser_run_code_unsafe` 等仍按分类器判断。

## 需要上游配合

- WCU：建议在 `runBackendOn(desk, action, args, timeoutMs, request, { onForegroundUpgrade })` 增加可选回调，在首次 `WCU_NEEDS_INPUT` 后、第二次非 quiet 执行前调用；拒绝时原样抛错且不点亮指示器。
- Copylee：建议导出 `ForegroundPermissionService`（`check/request/has/release` + 事件），在 `tools/pre-execute` 与 `quietAction` 之间统一判断，并把当前 turn 级 grant 扩展为 task 级。
- 未提供以上接口时，不得伪造其许可或直接操作其私有内存。

## 当前无法可靠约束

- 其他插件进程内部在工具调用之后发生的前台副作用。
- 通过 Client Service（如 `browserTabs.focus`）发生、未进入 `tools/pre-execute` 的置前操作。
- 已存在会话在压缩前保留的历史提示词；统一引导只追加增量更新，不改写历史消息。

## 提示词验收

本会话在源码更新后由 DSH 自动推送了系统提示词更新，可直接观察到：统一能力目录已进入 `dsh-execution-mode` 段；`mcp:wincu` 段只替换了 `Browser-first policy` 一句，后续 list_windows / new-tab / 登录 / 安全 / Excel 操作说明完整保留。`computer-use:guide` 因本机 `sessionMode:off` 未在该会话注入，未做运行时改写验证。未主动刷新或重启 DSH/Host。
