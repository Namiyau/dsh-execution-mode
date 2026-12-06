# dsh-execution-mode v0.2.6 测试报告

日期：2026-12-06 · 环境：DeepSeek Harness Desktop `0.2.3-alpha.2` / Windows / Node `v24.16.0`
测试对象：v0.2.6 源码与打包产物。**运行中的 DSH 客户端/Host 未被关闭、退出、重启、刷新或重新加载；没有强制热更新插件。**

v0.2.6 重点修复智能模式的实际使用问题：重复申请前台、把“用户动了鼠标”当成打扰理由、Agent 输入误判、许可与资源锁混在一起、申请原因与诊断不完整。

## 1. 可复现命令

```powershell
git clone https://github.com/Namiyau/dsh-execution-mode.git
cd dsh-execution-mode
node --check index.js client.js lib/policy.js lib/store.js lib/activity.js
node --test --test-force-exit --test-timeout=30000 test/
```

UI 用例需要 React 19 + jsdom，把 `DEM_RENDER_DIR` 指向装有这两个包的临时目录。

## 2. 结果摘要

| 类型 | 结果 |
| --- | --- |
| 源码测试 | **81 项：80 通过 + 1 项跳过**（跳过项是 `semver` 范围检查，本机插件目录未安装 `semver`） |
| Host 决策模拟（真实 `tools/pre-execute`/`execute`/`result` 生命周期） | 35 项通过 |
| Windows 探针实测 | 通过：窗口/进程/全屏/覆盖比例/显示器数/媒体播放/摄像头/麦克风字段，3 个并发采样正确串行 |
| 真实 DSH 客户端验收 | **未执行**（按要求不重载 Host） |
| 40 种模式组合 | 通过，三轴提示词仍独立 |
| 打包解压 | 17 个文件哈希与源码一致；packaged `apply` 成功 |
| v0.2.6 实际安装 | **未执行** |

## 3. 修复项与验证

### 3.1 重复申请前台

- 新增按根会话保存的 `taskDenials`：
  - “继续后台尝试” → `background`；
  - “跳过该部分” → `skip`。
- 后续任何前台/未知风险请求在**分类前**直接拒绝，不再采样、不再弹窗。
- 子 Agent 通过父链解析到同一根会话，不能绕过。
- 任务 `turn/end` 或用户切换执行方式清除。
- 测试：
  - 同一会话换工具、换参数仍拒绝且问题数不增加；
  - 子 Agent 拒绝且不弹窗；
  - `turn/end` 后新任务可以重新申请。

### 3.2 智能模式场景优先

| 条件 | 决策 |
| --- | --- |
| 受保护场景 | 默认静默拒绝并建议后台；`smartProtectedPolicy:'ask'` 才询问；Autopilot 始终静默 |
| 工具风险 unknown | 拒绝并提示核实通道/后台替代，不弹窗 |
| 检测失败 | 拒绝并提示跳过非关键操作，不弹窗 |
| 系统空闲 | 直接允许（无人值守） |
| 普通办公/编程/浏览/聊天 | 允许，持续输入不弹窗 |
| 普通活跃 + `smartNormalPolicy:'protect'` | 静默保护（或 ask） |
| 其他会话占用前台 | 有限等待后拒绝并建议后台 |

- 测试覆盖：空闲直接执行、轻/持续活动不弹窗（policy）、窗口化游戏、媒体播放、摄像头会议静默保护、检测失败/未知风险不重复询问。

### 3.3 Windows 场景检测

`scripts/activity.ps1` 新增：

- `coverRatio`、`monitorCount`；
- `media`（Windows 媒体会话播放状态与应用）与 `mediaSupported`；
- `micInUse`/`camInUse` 及短应用名列表（CapabilityAccessManager 注册表）；
- 媒体/设备查询 5s/3s 缓存，失败明确标记。

判定规则：

- 游戏：已知游戏进程 + 全屏或窗口覆盖 ≥55%，或全屏 + 游戏标题；Steam 单独不算。
- 视频：媒体会话 Playing + 浏览器/播放器在前台或全屏/视频标题；后台放音乐不算。
- 会议：会议应用 + 摄像头/麦克风/会议标题/全屏；Teams 单独不算。
- 共享：会议应用 + 共享标题。
- 演示：演示程序 + 全屏/幻灯片窗口类。
- 自定义保护应用：进程命中即保护。
- 仅全屏、无法归类：标记 `fullscreen`，不当作保护场景，也不谎称识别成功。

真实探针测试断言了字段范围与并发采样，未断言具体当前窗口内容。

### 3.4 Agent 输入识别

- `createInputTracker()` 改为按会话保存 burst；`effectiveIdle()` 返回 `os` / `agent-masked` / `agent-other-masked` / `os-user`。
- 其他会话的模拟输入不会被当作当前用户活跃；真实用户输入会重置 burst。
- 在 `tools/execute` 开始时标记、结束时 `endAgentInput`，不再只在授予许可时标记。
- 测试：当前会话/其他会话/真实用户输入三种来源；burst 过期与 reset。

### 3.5 许可与资源互斥

- 授权（lease）与占用（occupancy）分离；只有实际派发期间持有资源锁。
- 派发前 15 秒预约；未派发自动释放并记录 `allowed-not-dispatched`。
- 等待用户回答不持有全局决策互斥锁；其他会话占用时在锁外有限等待。
- 许可到期时若动作正在执行则续期，不再中止。
- 派发前重新检查任务拒绝、modeRevision、占用和最新场景。
- 测试：未派发预约在 turn/end 释放、同会话串行、跨会话互斥、模式切换中止在途调用、取消/异常清理。

### 3.6 前台申请原因与诊断

- 弹窗包含任务、原因、工具、确定/风险、后台替代、无法后台原因、当前前台/场景/依据、许可范围。
- `request_foreground` 新增 `operation`、`background_alternative`、`background_blocked_reason`；缺少具体原因时返回 `missing-reason`，不弹窗。
- 诊断日志关联 callId：风险/证据、活动/场景、许可/拒绝/派发阻断、执行结果；不记录窗口标题。
- 测试：弹窗文本包含原因/替代/范围；诊断可按 callId 找到 allow 与 call-completed，且日志不含样本标题。

## 4. 未验证与限制

- **未在真实运行中的 Host 上加载 v0.2.6**：所有 Host 行为是模拟 ctx + 真实工具生命周期钩子；Windows 探针是真实运行。
- 真实 DSH 客户端中的弹窗排版、诊断界面和设置页未实机验收。
- 摄像头/麦克风占用来自注册表最近使用时间，可能滞后；媒体会话依赖 Windows 10 1809+，失败时标记不支持。
- 屏幕共享主要靠会议应用 + 标题证据，不能保证识别所有共享方式。
- 不响应 `AbortSignal` 的工具仍无法强制终止；插件只能中止信号、停止后续派发并释放许可。
- 多显示器仅使用前台窗口所在显示器的覆盖比例与显示器数量，不做跨屏内容分析。

## 5. 敏感信息

诊断日志只记录：会话短 ID、callId、工具名、证据标签、活动等级/场景、决策。**不记录**窗口标题、命令全文、键入内容、网页内容、摄像头/麦克风内容或凭据。
