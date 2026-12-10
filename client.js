/**
 * dsh-execution-mode — browser half.
 *
 * Registers a compact execution-mode selector in the composer tool row
 * (`conversation.input.left`) and the plugin's settings page
 * (`settings.section`). All data comes from the Host RPC channel mounted by
 * `index.js`; this module only renders and never touches another plugin's DOM.
 */

window.__ModuleLoader__.load({
  id: 'dsh-execution-mode',
  factory(require) {
    'use strict'

    const React = require('react')
    const ReactDOM = require('react-dom')
    const h = React.createElement
    const { useEffect, useRef, useState, useCallback } = React

    const NS = 'dsh-execution-mode'
    const CHANNEL = '/dsh-execution-mode'
    const MODE_IDS = ['casual', 'smart', 'foreground', 'background-first', 'force-background']
    const AUTONOMY_IDS = ['native', 'collaborative', 'your-call', 'autopilot']
    const REPORT_IDS = ['quiet', 'talkative']

    const ZH = {
      'mode.casual': '随意',
      'mode.smart': '智能',
      'mode.foreground': '前台',
      'mode.background-first': '后台优先',
      'mode.force-background': '强制后台',
      'desc.casual': '完全保持 DSH 原生行为，不注入提示词、不限制工具。',
      'desc.smart': '能后台就后台；确需前台且你空闲时直接执行，否则先评估后台再询问。',
      'desc.foreground': '确需前台时直接执行，不额外询问；不需要时仍用后台。',
      'desc.background-first': '尽可能后台；确需前台时，无论是否空闲都先询问。',
      'desc.force-background': '禁止抢占前台、焦点与真实键鼠；无法后台完成的部分跳过并说明。',
      'menu.title': '执行模式',
      'menu.hint': '本会话生效，子 Agent 继承；切换后本次前台许可失效。',
      'menu.noRpc': 'Host 通道未连接，暂时只能显示状态。',
      'menu.loading': '正在读取活动状态…',
      'menu.syncFailed': '模式未保存，已回退到上一次状态。',
      'menu.inherited': '子 Agent 实时继承父会话模式，不能单独切换。',
      'autonomy.native': '原生',
      'autonomy.collaborative': '商量着来',
      'autonomy.your-call': '你看着办',
      'autonomy.autopilot': '我是智障',
      'adesc.native': '不干预 DSH 原有的提问策略。',
      'adesc.collaborative': '允许有价值的需求讨论和重要设计决策；禁止无意义的流程性审批。',
      'adesc.your-call': '普通技术决策自主处理，仅真正必要时询问。',
      'adesc.autopilot': '面向无人值守：最大程度自主推进，非关键阻塞跳过并继续其他工作。',
      'amenu.title': '自主模式',
      'amenu.hint': '独立于执行方式：只影响提问与推进方式，不改变前台许可。',
      'amenu.inherited': '子 Agent 实时继承父会话自主模式，不能单独切换。',
      'amenu.syncFailed': '自主模式未保存，已回退到上一次状态。',
      'reporting.quiet': '寡言',
      'reporting.talkative': '话痨',
      'rdesc.quiet': '减少非必要文字汇报，专注完成任务。',
      'rdesc.talkative': '边工作边简洁汇报进度，重要阶段主动说明。',
      'reporting.switchToQuiet': '汇报模式：话痨 · 点击切换为寡言',
      'reporting.switchToTalkative': '汇报模式：寡言 · 点击切换为话痨',
      'reporting.inherited': '子 Agent 继承父会话汇报模式',
      'reporting.failed': '汇报模式未保存，已回退',
      'settings.defaultReporting': '新会话默认汇报模式',
      'settings.smartNormal': '普通软件活跃时',
      'settings.smartNormalHint': '默认允许必要的前台操作；选择“持续活跃时保护”后，普通软件里持续输入也会优先后台。',
      'settings.smartNormalAllow': '允许必要前台（默认）',
      'settings.smartNormalProtect': '持续活跃时也保护',
      'settings.smartProtected': '受保护场景',
      'settings.smartProtectedHint': '游戏、影音、会议、演示、屏幕共享或自定义应用；默认静默转后台，不弹窗。',
      'settings.smartProtectedSilent': '静默继续后台（默认）',
      'settings.smartProtectedAsk': '确实需要时询问',
      'settings.protectScreenShare': '屏幕共享',
      'settings.activityWindow': '输入频率窗口（秒）',
      'settings.activityWindowHint': '用于判断“持续活跃”的采样窗口；会实际影响频率统计。',
      'settings.reportingHint': '寡言减少过程文字，话痨在重要阶段简洁汇报；两者都不影响安全审批与最终交付。',
      'settings.defaultAutonomy': '新会话默认自主模式',
      'settings.autonomyHint': '执行方式决定“在哪干”，自主模式决定“多主动”。随意 + 原生 = 完全恢复插件无干预。',
      'switch.effective': '已生效',
      'switch.pending': '等待当前动作结束…',
      'switch.failed': '切换失败',
      'activity.idle': '用户空闲',
      'activity.light': '轻度活动',
      'activity.active': '用户活跃',
      'activity.high': '高干扰风险',
      'activity.unknown': '状态未知',
      'activity.seconds': '最近输入 {n} 秒前',
      'activity.category': '场景：{c}',
      'activity.events': '10 秒内输入 {n} 次',
      'activity.off': '随意模式不做活动检测',
      'perm.granted': '本次任务已有前台许可，剩余 {n} 秒',
      'settings.nav': '执行模式',
      'settings.title': '执行模式',
      'settings.desc': '控制 Agent 何时可以使用前台窗口、焦点与真实鼠标键盘。模式按会话保存；此处设置只影响新会话与检测阈值。',
      'settings.defaultMode': '新会话默认模式',
      'settings.idleThreshold': '智能模式空闲阈值（秒）',
      'settings.idleHint': '最近 10 秒内的输入次数与最近一次输入共同判断：15 秒内只有偶尔一次输入算轻度活动，可直接使用前台；持续输入才算活跃。未知状态按保守处理。',
      'settings.protect': '高干扰场景保护',
      'settings.protectGames': '全屏游戏',
      'settings.protectVideo': '影音播放',
      'settings.protectMeetings': '视频会议',
      'settings.protectPresentations': '全屏演示',
      'settings.protectedApps': '自定义保护应用',
      'settings.protectedAppsHint': '每行一个进程名（可省略 .exe），例如 code、photoshop。检测到它们位于前台时按高干扰风险处理。',
      'settings.lease': '单次前台许可时长（秒）',
      'settings.leaseHint': '任务结束、取消或切换模式后立即失效。',
      'settings.singleLease': '同一时间只允许一个会话使用真实前台',
      'settings.save': '保存设置',
      'settings.saved': '已保存',
      'settings.saving': '保存中…',
      'settings.diagnostics': '路由诊断日志',
      'settings.wincu': 'Yu-tao-Li 兼容',
      'settings.wincuInfo': '版本 {version} · 工作方式 {mode} · 目标 {target}',
      'settings.guidanceTitle': '工具引导策略',
      'settings.guidance': '全局工具选择引导',
      'settings.guidanceHint': '原生保留各插件引导；统一提供简短能力目录与选择原则；精简进一步减少重复说明但保留必要规则。可随时切回原生。',
      'settings.guidanceNative': '原生引导',
      'settings.guidanceUnified': '统一引导（默认）',
      'settings.guidanceConcise': '精简引导',
      'settings.guidanceState': '当前引导策略：{mode}；仅协调已验证的原生段落，不修改其他插件源码或全局配置。',
      'settings.toolEntry': '{id}：{status}（{count} 个工具，引导 {guidance}）',
      'settings.wincu': 'Yu-tao-Li compatibility',
      'settings.wincuInfo': 'Version {version} · work mode {mode} · target {target}',
      'settings.diagnosticsHint': '只记录模式、工具、风险与决策，不记录窗口标题、输入内容或网页内容。',
      'settings.refresh': '刷新',
      'settings.clear': '清空',
      'settings.empty': '暂无记录',
      'settings.probe': '检测进程：{state}',
      'settings.probeOn': '运行中',
      'settings.probeOff': '未启动',
      'settings.loading': '加载中…',
      'settings.retry': '重试',
      'settings.failed': 'Host 通道不可用',
      'common.unknown': '未知',
    }

    const EN = {
      'mode.casual': 'Casual',
      'mode.smart': 'Smart',
      'mode.foreground': 'Foreground',
      'mode.background-first': 'Background first',
      'mode.force-background': 'Force background',
      'desc.casual': 'Native DSH behaviour: no injected prompt, no tool limits.',
      'desc.smart': 'Prefer background; use the foreground while you are idle, otherwise re-evaluate and ask.',
      'desc.foreground': 'Use the foreground when needed without asking; stay in the background otherwise.',
      'desc.background-first': 'Background where possible; always ask before a needed foreground step.',
      'desc.force-background': 'Never take the foreground, focus, or real input; skip and report what cannot run in the background.',
      'menu.title': 'Execution mode',
      'menu.hint': 'Applies to this session; subagents inherit it. Switching modes clears the current foreground permit.',
      'menu.noRpc': 'Host channel unavailable; status only.',
      'menu.loading': 'Reading activity…',
      'menu.syncFailed': 'Mode not saved; reverted to the previous state.',
      'menu.inherited': 'Subagents inherit the parent session mode live and cannot switch it.',
      'autonomy.native': 'Native',
      'autonomy.collaborative': 'Collaborative',
      'autonomy.your-call': 'Your Call',
      'autonomy.autopilot': 'Autopilot',
      'adesc.native': 'Leave DSH question policy untouched.',
      'adesc.collaborative': 'Allow valuable requirement discussion and important design decisions; forbid process approvals.',
      'adesc.your-call': 'Decide ordinary technical questions autonomously; ask only when truly necessary.',
      'adesc.autopilot': 'Unattended: push forward autonomously; skip non-critical blockers and continue.',
      'amenu.title': 'Autonomy',
      'amenu.hint': 'Independent of the execution mode: changes how the agent asks and proceeds, never the foreground permit.',
      'amenu.inherited': 'Subagents inherit the parent autonomy live and cannot switch it.',
      'amenu.syncFailed': 'Autonomy not saved; reverted to the previous state.',
      'reporting.quiet': 'Quiet',
      'reporting.talkative': 'Talkative',
      'rdesc.quiet': 'Fewer progress messages; focus on the work.',
      'rdesc.talkative': 'Brief progress updates at milestones while continuing.',
      'reporting.switchToQuiet': 'Reporting: Talkative · click to switch to Quiet',
      'reporting.switchToTalkative': 'Reporting: Quiet · click to switch to Talkative',
      'reporting.inherited': 'Subagents inherit the parent reporting mode',
      'reporting.failed': 'Reporting not saved; reverted',
      'settings.defaultReporting': 'Default reporting for new sessions',
      'settings.smartNormal': 'While normal apps are active',
      'settings.smartNormalHint': 'Allow necessary foreground work by default; choose protect to prefer background on sustained activity in ordinary apps.',
      'settings.smartNormalAllow': 'Allow necessary foreground (default)',
      'settings.smartNormalProtect': 'Protect on sustained activity',
      'settings.smartProtected': 'Protected scenes',
      'settings.smartProtectedHint': 'Games, video, meetings, presentations, screen sharing or custom apps; silently use background by default.',
      'settings.smartProtectedSilent': 'Silently use background (default)',
      'settings.smartProtectedAsk': 'Ask when really needed',
      'settings.protectScreenShare': 'Screen sharing',
      'settings.activityWindow': 'Input frequency window (seconds)',
      'settings.activityWindowHint': 'The sampling window used to judge sustained activity; it really affects frequency stats.',
      'settings.reportingHint': 'Quiet reduces narration; Talkative adds brief milestone updates. Neither changes safety approvals or final delivery.',
      'settings.defaultAutonomy': 'Default autonomy for new sessions',
      'settings.autonomyHint': 'Execution decides where to work; autonomy decides how proactive to be. Casual + Native restores the untouched plugin state.',
      'switch.effective': 'Applied',
      'switch.pending': 'Waiting for the current action to finish…',
      'switch.failed': 'Switch failed',
      'activity.idle': 'User idle',
      'activity.light': 'Lightly active',
      'activity.active': 'User active',
      'activity.high': 'High distraction risk',
      'activity.unknown': 'Activity unknown',
      'activity.seconds': 'Last input {n}s ago',
      'activity.category': 'Scene: {c}',
      'activity.events': '{n} inputs in 10s',
      'activity.off': 'Casual mode does not sample activity',
      'perm.granted': 'Foreground permit active, {n}s left',
      'settings.nav': 'Execution mode',
      'settings.title': 'Execution mode',
      'settings.desc': 'Controls when the agent may use foreground windows, focus, and real input. Modes are per session; these settings affect new sessions and detection thresholds.',
      'settings.defaultMode': 'Default mode for new sessions',
      'settings.idleThreshold': 'Smart-mode idle threshold (seconds)',
      'settings.idleHint': 'The last ten seconds of input plus the time since the last input decide the level: one occasional input inside 15s is light activity and does not block the foreground; sustained input is active. Unknown state is handled conservatively.',
      'settings.protect': 'High-distraction protection',
      'settings.protectGames': 'Full-screen games',
      'settings.protectVideo': 'Video playback',
      'settings.protectMeetings': 'Video meetings',
      'settings.protectPresentations': 'Full-screen presentations',
      'settings.protectedApps': 'Custom protected applications',
      'settings.protectedAppsHint': 'One process name per line (with or without .exe), e.g. code, photoshop. A matching foreground window counts as high risk.',
      'settings.lease': 'Foreground permit length (seconds)',
      'settings.leaseHint': 'Always cleared when the task ends, is cancelled, or the mode changes.',
      'settings.singleLease': 'Allow only one session to use the real foreground at a time',
      'settings.save': 'Save settings',
      'settings.saved': 'Saved',
      'settings.saving': 'Saving…',
      'settings.diagnostics': 'Routing diagnostics',
      'settings.diagnosticsHint': 'Records mode, tool, risk, and decision only — never window titles, keystrokes, or page content.',
      'settings.refresh': 'Refresh',
      'settings.clear': 'Clear',
      'settings.empty': 'No entries yet',
      'settings.probe': 'Probe process: {state}',
      'settings.probeOn': 'running',
      'settings.guidanceTitle': 'Tool guidance strategy',
      'settings.guidance': 'Global tool-selection guidance',
      'settings.guidanceHint': 'Native keeps each plugin guide; Unified adds a short capability catalogue and balanced rules; Concise reduces repetition while keeping required rules. Switching back to Native is reversible.',
      'settings.guidanceNative': 'Native guidance',
      'settings.guidanceUnified': 'Unified (default)',
      'settings.guidanceConcise': 'Concise guidance',
      'settings.guidanceState': 'Guidance: {mode}; only verified native fragments are coordinated, without editing other plugins or global config.',
      'settings.toolEntry': '{id}: {status} ({count} tools, guidance {guidance})',
      'settings.probeOff': 'stopped',
      'settings.loading': 'Loading…',
      'settings.retry': 'Retry',
      'settings.failed': 'Host channel unavailable',
      'common.unknown': 'unknown',
    }

    const CSS = `
.dem-trigger{display:inline-flex;align-items:center;gap:5px;height:26px;padding:0 8px;border:1px solid transparent;border-radius:8px;background:transparent;color:var(--dsw-alias-label-secondary);font:inherit;font-size:12px;line-height:1;cursor:pointer;user-select:none;white-space:nowrap}
.dem-trigger:hover{background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-primary)}
.dem-trigger[data-active="true"]{color:var(--dsw-alias-label-primary)}
.dem-trigger:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dem-glyph{display:inline-flex;align-items:center;justify-content:center;width:14px;height:14px;flex:none;color:var(--dem-accent,currentColor)}
.dem-label{font-size:12px;letter-spacing:.01em;color:var(--dem-accent,currentColor)}
.dem-caret{font-size:9px;opacity:.55;transform:translateY(1px)}
.dem-dot{width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-label-tertiary);flex:none}
.dem-dot[data-level="idle"]{background:var(--dsw-static-green-500)}
.dem-dot[data-level="light"]{background:var(--dsw-static-blue-400)}
.dem-dot[data-level="active"]{background:var(--dsw-static-amber-500)}
.dem-dot[data-level="high"]{background:var(--dsw-static-red-500)}
.dem-dot[data-level="unknown"]{background:var(--dsw-alias-label-tertiary)}
.dem-trigger[data-mode="casual"],.dem-item[data-mode="casual"]{--dem-accent:var(--dsw-static-neutral-500)}
.dem-trigger[data-mode="smart"],.dem-item[data-mode="smart"]{--dem-accent:var(--dsw-alias-brand-primary)}
.dem-trigger[data-mode="foreground"],.dem-item[data-mode="foreground"]{--dem-accent:var(--dsw-static-amber-500)}
.dem-trigger[data-mode="background-first"],.dem-item[data-mode="background-first"]{--dem-accent:var(--dsw-static-green-500)}
.dem-trigger[data-mode="force-background"],.dem-item[data-mode="force-background"]{--dem-accent:var(--dsw-static-red-500)}
.dem-trigger[data-autonomy="native"],.dem-item[data-autonomy="native"]{--dem-accent:var(--dsw-static-neutral-500)}
.dem-trigger[data-autonomy="collaborative"],.dem-item[data-autonomy="collaborative"]{--dem-accent:var(--dsw-static-blue-400)}
.dem-trigger[data-autonomy="your-call"],.dem-item[data-autonomy="your-call"]{--dem-accent:var(--dsw-static-green-500)}
.dem-trigger[data-autonomy="autopilot"],.dem-item[data-autonomy="autopilot"]{--dem-accent:var(--dsw-static-amber-500)}
.dem-trigger[data-reporting="quiet"]{--dem-accent:var(--dsw-static-neutral-500)}
.dem-trigger[data-reporting="talkative"]{--dem-accent:var(--dsw-static-blue-400)}
.dem-report{width:26px;padding:0 6px;justify-content:center}
.dem-autonomy-hint{margin:0 6px 4px;padding:4px 10px 2px;font-size:11px;line-height:1.45;color:var(--dsw-alias-label-tertiary)}
.dem-menu{position:fixed;z-index:2147483000;box-sizing:border-box;background:var(--dsw-alias-bg-overlay);border:1px solid var(--dsw-alias-border-l1);border-radius:12px;padding:6px;box-shadow:0 12px 32px var(--dsw-alias-bg-mask-2)}
.dem-menu-head{padding:6px 10px 4px;font-size:11px;font-weight:600;letter-spacing:.04em;text-transform:uppercase;color:var(--dsw-alias-label-tertiary)}
.dem-item{display:grid;grid-template-columns:18px 1fr;gap:8px;align-items:start;width:100%;box-sizing:border-box;padding:8px 10px;border:0;border-radius:8px;background:transparent;color:var(--dsw-alias-label-primary);text-align:left;font:inherit;cursor:pointer}
.dem-item:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dem-item[data-selected="true"]{background:var(--dsw-alias-interactive-bg-active)}
.dem-item:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:-2px}
.dem-item-icon{display:flex;align-items:center;justify-content:center;width:18px;height:18px;margin-top:1px;color:var(--dem-accent,currentColor)}
.dem-item-title{font-size:13px;font-weight:600;line-height:1.3;color:var(--dem-accent,var(--dsw-alias-label-primary))}
.dem-item-desc{margin-top:2px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-tertiary)}
.dem-live{margin:0 6px 4px;padding:4px 10px 2px;display:flex;align-items:center;gap:7px;font-size:11px;line-height:1.45;color:var(--dsw-alias-label-secondary)}
.dem-live[data-level="high"]{color:var(--dsw-alias-label-primary)}
.dem-live-text{flex:1;min-width:0}
.dem-error{color:var(--dsw-static-red-500)}
.dem-switch-badge{font-size:10px;line-height:1;margin-left:1px;opacity:.95}
.dem-switch-badge[data-state="pending"]{color:var(--dsw-static-amber-500)}
.dem-switch-badge[data-state="effective"]{color:var(--dsw-static-green-500)}
.dem-switch-badge[data-state="failed"]{color:var(--dsw-static-red-500)}
.dem-switch-row{margin:0 6px 6px;padding:4px 10px;font-size:11px;line-height:1.45;border-radius:8px;color:var(--dsw-alias-label-secondary)}
.dem-switch-row.dem-switch-pending{color:var(--dsw-static-amber-500)}
.dem-switch-row.dem-switch-effective{color:var(--dsw-static-green-500)}
.dem-switch-row.dem-switch-failed{color:var(--dsw-static-red-500)}
.dem-set{display:flex;flex-direction:column;gap:14px;padding:2px}
.dem-set-desc{font-size:13px;line-height:1.5;color:var(--dsw-alias-label-secondary);margin:0}
.dem-card{border:1px solid var(--dsw-alias-settings-card-stroke);background:var(--dsw-alias-settings-card-fill);border-radius:12px;padding:14px 16px;display:flex;flex-direction:column;gap:12px}
.dem-card-title{font-size:13px;font-weight:600;color:var(--dsw-alias-label-primary);margin:0}
.dem-row{display:flex;align-items:center;justify-content:space-between;gap:16px;flex-wrap:wrap}
.dem-row-label{font-size:13px;color:var(--dsw-alias-label-primary)}
.dem-row-hint{font-size:11px;line-height:1.45;color:var(--dsw-alias-label-tertiary);margin-top:3px;max-width:520px}
.dem-control{background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;padding:6px 8px;min-width:110px}
.dem-control:focus-visible{outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px}
.dem-checks{display:flex;flex-wrap:wrap;gap:8px 18px}
.dem-check{display:inline-flex;align-items:center;gap:7px;font-size:13px;color:var(--dsw-alias-label-primary);cursor:pointer}
.dem-check input{accent-color:var(--dsw-alias-brand-primary);width:15px;height:15px}
.dem-textarea{width:100%;box-sizing:border-box;min-height:74px;resize:vertical;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px;color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;line-height:1.5;padding:8px 10px}
.dem-actions{display:flex;align-items:center;gap:12px}
.dem-btn{display:inline-flex;align-items:center;justify-content:center;height:30px;padding:0 14px;border-radius:8px;border:1px solid var(--dsw-alias-border-l1);background:var(--dsw-alias-button-tool-bar-fill);color:var(--dsw-alias-label-primary);font:inherit;font-size:13px;cursor:pointer}
.dem-btn:hover{background:var(--dsw-alias-interactive-bg-hover)}
.dem-btn[data-primary="true"]{background:var(--dsw-alias-button-primary-fill);border-color:transparent;color:var(--dsw-alias-label-primary-inverted)}
.dem-btn[data-primary="true"]:hover{background:var(--dsw-alias-button-primary-hover)}
.dem-flash{font-size:12px;color:var(--dsw-static-green-500)}
.dem-log{display:flex;flex-direction:column;gap:2px;max-height:280px;overflow:auto;border:1px solid var(--dsw-alias-border-l1);border-radius:8px;background:var(--dsw-alias-bg-layer-1)}
.dem-log-row{display:grid;grid-template-columns:66px 92px minmax(90px,1.4fr) 78px 72px;gap:8px;padding:6px 10px;font-size:11px;line-height:1.4;color:var(--dsw-alias-label-secondary);border-bottom:1px solid var(--dsw-alias-border-l1)}
.dem-log-row:last-child{border-bottom:0}
.dem-log-row[data-decision="deny"],.dem-log-row[data-decision="guard-deny"],.dem-log-row[data-decision="user-denied"]{color:var(--dsw-alias-label-primary)}
.dem-log-cell{overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.dem-log-empty{padding:14px;text-align:center;font-size:12px;color:var(--dsw-alias-label-tertiary)}
@media (max-width:520px){.dem-log-row{grid-template-columns:58px 1fr 70px 60px}.dem-log-row .dem-log-mode{display:none}}
`

    const ICON_PATHS = {
      casual: 'M4 2.5l8.5 6.2-3.7.8-1.1 3.6L4 2.5z',
      smart: 'M8 1.8l1.35 3.05L12.5 6.2 9.35 7.55 8 10.6 6.65 7.55 3.5 6.2l3.15-1.35L8 1.8z M12.4 10.2l.7 1.5 1.5.7-1.5.7-.7 1.5-.7-1.5-1.5-.7 1.5-.7.7-1.5z',
      foreground: 'M2 3.2h12v7.4H8.9v1.7h2.2v1.5H4.9v-1.5h2.2v-1.7H2V3.2zm1.5 1.5v4.4h9V4.7h-9z',
      'background-first': 'M8 1.6l1 2.4 2.4 1-2.4 1-.4 1-.6-1-2.4-1 2.4-1L8 1.6z M4.2 6.8h7.6a1 1 0 011 1v4.4a1 1 0 01-1 1H4.2a1 1 0 01-1-1V7.8a1 1 0 011-1zm0 1.4v3.6h7.6V8.2H4.2z',
      'force-background': 'M8 1.6l5 1.8v4.1c0 3-2.1 5.3-5 6.3-2.9-1-5-3.3-5-6.3V3.4l5-1.8zm0 1.6L4.5 4.3v3.2c0 2.2 1.5 3.9 3.5 4.8 2-.9 3.5-2.6 3.5-4.8V4.3L8 3.2z M5.6 5.6h4.8v1.2H5.6V5.6z',
      native: 'M8 2.2a5.8 5.8 0 100 11.6A5.8 5.8 0 008 2.2zm0 1.7a4.1 4.1 0 110 8.2 4.1 4.1 0 010-8.2zm0 2.4a1.7 1.7 0 100 3.4 1.7 1.7 0 000-3.4z',
      collaborative: 'M2.2 2.8h7.4a.9.9 0 01.9.9v4a.9.9 0 01-.9.9H5.4L3.2 10.8V8.6h-1a.9.9 0 01-.9-.9v-4a.9.9 0 01.9-.9zm8.6 2.4h2.1a.9.9 0 01.9.9v3.6a.9.9 0 01-.9.9h-.7v1.9l-2-1.9H7.2a.9.9 0 01-.9-.9v-.9h4.5V5.2z',
      'your-call': 'M2.2 13.4l1.1-3.4 6-6 2.3 2.3-6 6-3.4 1.1zm8.1-9.8l1.4-1.4 2.3 2.3-1.4 1.4-2.3-2.3z',
      autopilot: 'M8 1.6c2.1 1.3 3.4 3.6 3.4 6.1l-1.7 1.7H6.3L4.6 7.7c0-2.5 1.3-4.8 3.4-6.1zM6.3 10.6h3.4L8 13.4l-1.7-2.8zM3.2 8.2l1.3 1.3-1.9 1.9-.7-2.5 1.3-.7zm9.6 0l1.3.7-.7 2.5-1.9-1.9 1.3-1.3z',
      quiet: 'M2.4 2.8h11.2a.9.9 0 01.9.9v5.2a.9.9 0 01-.9.9H7.2l-2.8 2.3v-2.3H2.4a.9.9 0 01-.9-.9V3.7a.9.9 0 01.9-.9zm2.1 3.6a.9.9 0 100 1.8.9.9 0 000-1.8z',
      talkative: 'M2.4 2.8h11.2a.9.9 0 01.9.9v5.2a.9.9 0 01-.9.9H7.2l-2.8 2.3v-2.3H2.4a.9.9 0 01-.9-.9V3.7a.9.9 0 01.9-.9zm1.6 2.1v1.2h7.2V4.9H4zm0 2.2v1.2h5.4V7.1H4z',
    }

    function Icon({ name, size = 14 }) {
      const path = ICON_PATHS[name] ?? ICON_PATHS.casual
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', 'aria-hidden': 'true', focusable: 'false',
      }, h('path', { d: path, fill: 'currentColor' }))
    }

    function createClient(ctx) {
      const translate = (key, vars) => {
        let text
        try {
          text = ctx.locale.bind(NS)(key)
        } catch {
          text = key
        }
        if (typeof text !== 'string' || text === key) {
          const dict = String(navigator.language || '').toLowerCase().startsWith('zh') ? ZH : EN
          text = dict[key] ?? key
        }
        if (vars) {
          for (const [name, value] of Object.entries(vars)) text = text.replaceAll(`{${name}}`, String(value))
        }
        return text
      }

      let lastRpcError = ''
      const rpcCall = async (endpoint, payload) => {
        const raw = async () => {
          try {
            const rpcId = globalThis.crypto?.randomUUID?.()
              ?? `dem-${Date.now()}-${Math.random().toString(36).slice(2)}`
            const response = await fetch(`${CHANNEL.slice(1)}/${endpoint}`, {
              method: 'POST',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ type: 'client-request', rpcId, method: endpoint, payload }),
              credentials: 'same-origin',
            })
            if (!response.ok) {
              lastRpcError = `HTTP ${response.status}`
              return null
            }
            const envelope = await response.json()
            if (envelope?.type !== 'server-response' || envelope.rpcId !== rpcId) {
              lastRpcError = 'bad-envelope'
              return null
            }
            if (envelope.result?.ok !== true) {
              lastRpcError = envelope.result?.error?.message ?? 'rpc-error'
              return null
            }
            lastRpcError = ''
            return envelope.result.value
          } catch (error) {
            lastRpcError = error instanceof Error ? error.message : String(error)
            return null
          }
        }
        try {
          // `connection` is installed with ctx.provide(), so it is reachable both
          // as a context property and through get().
          const connection = ctx.connection ?? ctx.get('connection')
          const rpc = connection?.rpc
          if (!rpc || typeof rpc.call !== 'function') return await raw()
          const result = await rpc.call(CHANNEL, endpoint, payload)
          if (!result || result.ok !== true) {
            lastRpcError = result?.error?.message ?? 'rpc-failed'
            return await raw()
          }
          lastRpcError = ''
          return result.value
        } catch (error) {
          lastRpcError = error instanceof Error ? error.message : String(error)
          return await raw()
        }
      }

      /* ------------------------------------------------------------ */
      /* Composer selector                                            */
      /* ------------------------------------------------------------ */

      function useExecutionState(sessionId) {
        const [state, setState] = useState(null)
        const [confirmed, setConfirmed] = useState(null)
        const [failed, setFailed] = useState(false)
        const seqRef = useRef(0)
        const refresh = useCallback(() => {
          if (typeof sessionId !== 'string' || sessionId.length === 0) return
          // Only the newest state response may win: a slow reply from an older
          // request or a previous session must not overwrite fresher state.
          const seq = ++seqRef.current
          rpcCall('state', { sessionId }).then((value) => {
            if (seq !== seqRef.current) return
            if (value) {
              setState(value)
              setConfirmed(typeof value.mode === 'string' ? value.mode : null)
              setFailed(false)
            } else {
              setFailed(true)
            }
          })
        }, [sessionId])
        useEffect(() => {
          seqRef.current += 1
          setState(null)
          setConfirmed(null)
          setFailed(false)
          refresh()
        }, [refresh])
        const mode = state?.mode
        useEffect(() => {
          if (typeof sessionId !== 'string' || mode === undefined || mode === 'casual') return undefined
          const timer = setInterval(() => {
            if (typeof document !== 'undefined' && document.hidden) return
            refresh()
          }, 20000)
          return () => clearInterval(timer)
        }, [sessionId, mode, refresh])
        return [state, setState, failed, refresh, confirmed]
      }

      function ModeControl(props) {
        const t = typeof props.t === 'function' ? props.t : translate
        const sessionId = props.sessionId
        const [state, setState, rpcFailed, refresh, confirmed] = useExecutionState(sessionId)
        const [syncError, setSyncError] = useState('')
        const [switchState, setSwitchState] = useState('idle')
        const [switchNote, setSwitchNote] = useState('')
        const [open, setOpen] = useState(false)
        const [placement, setPlacement] = useState(null)
        const triggerRef = useRef(null)
        const menuRef = useRef(null)
        const mode = state?.mode ?? 'casual'
        const activity = state?.activity ?? null
        const inherited = state?.inherited === true
        const label = t(`mode.${mode}`)

        const place = useCallback(() => {
          const node = triggerRef.current
          if (!node) return
          const rect = node.getBoundingClientRect()
          const width = 330
          const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
          const bottom = Math.max(8, Math.min(window.innerHeight - rect.top + 6, window.innerHeight - 12))
          setPlacement({ left, bottom, width })
        }, [])

        useEffect(() => {
          if (!open) return undefined
          place()
          const onKey = (event) => {
            if (event.key === 'Escape') setOpen(false)
          }
          const onPointer = (event) => {
            if (menuRef.current?.contains(event.target)) return
            if (triggerRef.current?.contains(event.target)) return
            setOpen(false)
          }
          const onScroll = () => setOpen(false)
          document.addEventListener('keydown', onKey, true)
          document.addEventListener('mousedown', onPointer, true)
          window.addEventListener('resize', place)
          window.addEventListener('scroll', onScroll, true)
          return () => {
            document.removeEventListener('keydown', onKey, true)
            document.removeEventListener('mousedown', onPointer, true)
            window.removeEventListener('resize', place)
            window.removeEventListener('scroll', onScroll, true)
          }
        }, [open, place])

        // Refresh the live activity as the menu opens (samples are cached by
        // the Host for a few seconds, so opening repeatedly stays cheap).
        useEffect(() => {
          if (open) refresh()
        }, [open, refresh])

        useEffect(() => {
          setSwitchState('idle')
          setSwitchNote('')
        }, [sessionId])

        // While a switch is waiting for the in-flight foreground action to
        // finish, poll for the Host's pending flag and then report "applied".
        useEffect(() => {
          if (switchState !== 'pending' || typeof sessionId !== 'string') return undefined
          const timer = setInterval(() => {
            rpcCall('state', { sessionId }).then((value) => {
              if (!value) return
              setState(value)
              if (value.pending !== true) {
                setSwitchState('effective')
                setSwitchNote(t('switch.effective'))
              }
            })
          }, 1000)
          return () => clearInterval(timer)
        }, [switchState, sessionId])

        useEffect(() => {
          if (switchState !== 'effective') return undefined
          const timer = setTimeout(() => {
            setSwitchState('idle')
            setSwitchNote('')
          }, 1800)
          return () => clearTimeout(timer)
        }, [switchState])

        const choose = (id) => {
          setOpen(false)
          if (!sessionId) return
          if (inherited) {
            setSwitchState('failed')
            setSwitchNote(t('menu.inherited'))
            setSyncError(t('menu.inherited'))
            return
          }
          setSyncError('')
          setSwitchState('pending')
          setSwitchNote(t('switch.pending'))
          // Optimistic: the label follows the click while the Host confirms.
          setState((previous) => ({
            ...(previous ?? { modes: [], activity: null }),
            mode: id,
            permission: { state: 'none' },
          }))
          rpcCall('set-mode', { sessionId, mode: id }).then((value) => {
            if (value && value.mode === id) {
              if (value.pending === true) {
                setSwitchState('pending')
                setSwitchNote(t('switch.pending'))
              } else {
                setSwitchState('effective')
                setSwitchNote(t('switch.effective'))
              }
              refresh()
              return
            }
            // A failed write must not leave a label that the Host never stored.
            setState((previous) => (previous ? { ...previous, mode: confirmed ?? 'casual' } : previous))
            setSwitchState('failed')
            setSwitchNote(`${t('switch.failed')}${lastRpcError ? `: ${lastRpcError}` : ''}`)
            setSyncError(`${t('menu.syncFailed')}${lastRpcError ? ` (${lastRpcError})` : ''}`)
            refresh()
          })
        }

        const activityLabel = activity ? t(`activity.${activity.level}`) : ''
        const activityMeta = activity
          ? [
            Number.isFinite(activity.idleSeconds) ? t('activity.seconds', { n: activity.idleSeconds }) : '',
            Number.isFinite(activity.inputEvents) ? t('activity.events', { n: activity.inputEvents }) : '',
            activity.scene ? t('activity.category', { c: activity.scene }) : '',
          ].filter(Boolean).join(' · ')
          : ''
        const liveText = mode === 'casual'
          ? t('activity.off')
          : activity
            ? `${activityLabel}${activityMeta ? ` · ${activityMeta}` : ''}`
            : rpcFailed
              ? `${t('menu.noRpc')}${lastRpcError ? ` (${lastRpcError})` : ''}`
              : t('menu.loading')

        const menuBody = open && placement ? h('div', {
          ref: menuRef,
          className: 'dem-menu',
          role: 'menu',
          'aria-label': t('menu.title'),
          style: { left: placement.left, bottom: placement.bottom, width: placement.width },
          'data-dsh-execution-mode': 'menu',
        },
        h('div', { className: 'dem-menu-head' }, t('menu.title')),
        h('div', { className: 'dem-live', 'data-level': activity?.level ?? 'unknown' },
          h('span', { className: 'dem-dot', 'data-level': activity?.level ?? 'unknown' }),
          h('span', { className: 'dem-live-text' }, liveText),
        ),
        syncError
          ? h('div', { className: 'dem-live dem-error' },
            h('span', { className: 'dem-live-text' }, syncError))
          : null,
        inherited
          ? h('div', { className: 'dem-live' },
            h('span', { className: 'dem-live-text' }, t('menu.inherited')))
          : null,
        switchState !== 'idle' && switchNote
          ? h('div', { className: `dem-switch-row dem-switch-${switchState}` }, switchNote)
          : null,
        MODE_IDS.map((id) => h('button', {
          key: id,
          type: 'button',
          role: 'menuitemradio',
          'aria-checked': mode === id,
          'aria-disabled': inherited ? 'true' : undefined,
          disabled: inherited,
          className: 'dem-item',
          'data-mode': id,
          'data-selected': mode === id ? 'true' : 'false',
          onClick: () => choose(id),
        },
        h('span', { className: 'dem-item-icon' }, h(Icon, { name: id, size: 15 })),
        h('span', {},
          h('span', { className: 'dem-item-title' }, t(`mode.${id}`)),
          h('span', { className: 'dem-item-desc' }, t(`desc.${id}`)),
        ))),
        h('div', {
          className: 'dem-menu-head',
          style: { textTransform: 'none', fontWeight: 400, fontSize: '11px', paddingTop: 0 },
        }, t('menu.hint')),
        ) : null
        const menu = menuBody ? ReactDOM.createPortal(menuBody, document.body) : null

        const switchGlyph = switchState === 'pending' ? '…' : switchState === 'effective' ? '✓' : switchState === 'failed' ? '!' : ''

        return h(React.Fragment, {},
          h('button', {
            ref: triggerRef,
            type: 'button',
            className: 'dem-trigger',
            'data-active': mode === 'casual' ? 'false' : 'true',
            'data-mode': mode,
            'data-switch': switchState,
            'data-dsh-execution-mode': 'trigger',
            'aria-haspopup': 'menu',
            'aria-expanded': open ? 'true' : 'false',
            title: [syncError, switchNote].filter(Boolean).length > 0
              ? `${t('menu.title')}：${label} · ${[syncError, switchNote].filter(Boolean).join(' · ')}`
              : `${t('menu.title')}：${label}`,
            onClick: () => { if (!open) place(); setOpen((value) => !value) },
          },
          h('span', { className: 'dem-glyph' }, h(Icon, { name: mode })),
          h('span', { className: 'dem-label' }, label),
          switchGlyph
            ? h('span', {
              className: 'dem-switch-badge',
              'data-state': switchState,
              title: switchNote,
            }, switchGlyph)
            : null,
          mode === 'casual' ? null : h('span', { className: 'dem-dot', 'data-level': activity?.level ?? 'unknown' }),
          h('span', { className: 'dem-caret' }, '▾'),
          ),
          menu,
        )
      }

      /* ------------------------------------------------------------ */
      /* Autonomy selector                                            */
      /* ------------------------------------------------------------ */

      function AutonomyControl(props) {
        const t = typeof props.t === 'function' ? props.t : translate
        const sessionId = props.sessionId
        const [state, setState, rpcFailed, refresh] = useExecutionState(sessionId)
        const [syncError, setSyncError] = useState('')
        const [switchState, setSwitchState] = useState('idle')
        const [switchNote, setSwitchNote] = useState('')
        const [open, setOpen] = useState(false)
        const [placement, setPlacement] = useState(null)
        const triggerRef = useRef(null)
        const menuRef = useRef(null)
        const autonomy = state?.autonomy ?? 'your-call'
        const inherited = state?.inherited === true
        const label = t(`autonomy.${autonomy}`)

        const place = useCallback(() => {
          const node = triggerRef.current
          if (!node) return
          const rect = node.getBoundingClientRect()
          const width = 340
          const left = Math.max(8, Math.min(rect.left, window.innerWidth - width - 8))
          const bottom = Math.max(8, Math.min(window.innerHeight - rect.top + 6, window.innerHeight - 12))
          setPlacement({ left, bottom, width })
        }, [])

        useEffect(() => {
          if (!open) return undefined
          place()
          const onKey = (event) => {
            if (event.key === 'Escape') setOpen(false)
          }
          const onPointer = (event) => {
            if (menuRef.current?.contains(event.target)) return
            if (triggerRef.current?.contains(event.target)) return
            setOpen(false)
          }
          const onScroll = () => setOpen(false)
          document.addEventListener('keydown', onKey, true)
          document.addEventListener('mousedown', onPointer, true)
          window.addEventListener('resize', place)
          window.addEventListener('scroll', onScroll, true)
          return () => {
            document.removeEventListener('keydown', onKey, true)
            document.removeEventListener('mousedown', onPointer, true)
            window.removeEventListener('resize', place)
            window.removeEventListener('scroll', onScroll, true)
          }
        }, [open, place])

        useEffect(() => {
          if (open) refresh()
        }, [open, refresh])

        useEffect(() => {
          setSwitchState('idle')
          setSwitchNote('')
        }, [sessionId])

        useEffect(() => {
          if (switchState !== 'effective') return undefined
          const timer = setTimeout(() => {
            setSwitchState('idle')
            setSwitchNote('')
          }, 1800)
          return () => clearTimeout(timer)
        }, [switchState])

        const choose = (id) => {
          setOpen(false)
          if (!sessionId) return
          if (inherited) {
            setSwitchState('failed')
            setSwitchNote(t('amenu.inherited'))
            setSyncError(t('amenu.inherited'))
            return
          }
          const previous = autonomy
          setSyncError('')
          setSwitchState('pending')
          setSwitchNote(t('switch.pending'))
          setState((current) => (current ? { ...current, autonomy: id } : current))
          rpcCall('set-autonomy', { sessionId, autonomy: id }).then((value) => {
            if (value && value.autonomy === id) {
              setSwitchState('effective')
              setSwitchNote(t('switch.effective'))
              refresh()
              return
            }
            setState((current) => (current ? { ...current, autonomy: previous } : current))
            setSwitchState('failed')
            setSwitchNote(`${t('switch.failed')}${lastRpcError ? `: ${lastRpcError}` : ''}`)
            setSyncError(`${t('amenu.syncFailed')}${lastRpcError ? ` (${lastRpcError})` : ''}`)
            refresh()
          })
        }

        const menuBody = open && placement ? h('div', {
          ref: menuRef,
          className: 'dem-menu',
          role: 'menu',
          'aria-label': t('amenu.title'),
          style: { left: placement.left, bottom: placement.bottom, width: placement.width },
          'data-dsh-execution-mode': 'autonomy-menu',
        },
        h('div', { className: 'dem-menu-head' }, t('amenu.title')),
        h('div', { className: 'dem-autonomy-hint' }, t('amenu.hint')),
        syncError
          ? h('div', { className: 'dem-live dem-error' }, h('span', { className: 'dem-live-text' }, syncError))
          : null,
        inherited
          ? h('div', { className: 'dem-live' }, h('span', { className: 'dem-live-text' }, t('amenu.inherited')))
          : null,
        switchState !== 'idle' && switchNote
          ? h('div', { className: `dem-switch-row dem-switch-${switchState}` }, switchNote)
          : null,
        AUTONOMY_IDS.map((id) => h('button', {
          key: id,
          type: 'button',
          role: 'menuitemradio',
          'aria-checked': autonomy === id,
          'aria-disabled': inherited ? 'true' : undefined,
          disabled: inherited,
          className: 'dem-item',
          'data-autonomy': id,
          'data-selected': autonomy === id ? 'true' : 'false',
          onClick: () => choose(id),
        },
        h('span', { className: 'dem-item-icon' }, h(Icon, { name: id, size: 15 })),
        h('span', {},
          h('span', { className: 'dem-item-title' }, t(`autonomy.${id}`)),
          h('span', { className: 'dem-item-desc' }, t(`adesc.${id}`)),
        ))),
        ) : null
        const menu = menuBody ? ReactDOM.createPortal(menuBody, document.body) : null
        const switchGlyph = switchState === 'pending' ? '…' : switchState === 'effective' ? '✓' : switchState === 'failed' ? '!' : ''

        return h(React.Fragment, {},
          h('button', {
            ref: triggerRef,
            type: 'button',
            className: 'dem-trigger',
            'data-active': autonomy === 'native' ? 'false' : 'true',
            'data-autonomy': autonomy,
            'data-switch': switchState,
            'data-dsh-execution-mode': 'autonomy-trigger',
            'aria-haspopup': 'menu',
            'aria-expanded': open ? 'true' : 'false',
            title: [syncError, switchNote].filter(Boolean).length > 0
              ? `${t('amenu.title')}：${label} · ${[syncError, switchNote].filter(Boolean).join(' · ')}`
              : `${t('amenu.title')}：${label}`,
            onClick: () => { if (!open) place(); setOpen((value) => !value) },
          },
          h('span', { className: 'dem-glyph' }, h(Icon, { name: autonomy })),
          h('span', { className: 'dem-label' }, label),
          switchGlyph
            ? h('span', { className: 'dem-switch-badge', 'data-state': switchState, title: switchNote }, switchGlyph)
            : null,
          h('span', { className: 'dem-caret' }, '▾'),
          ),
          menu,
        )
      }

      /* ------------------------------------------------------------ */
      /* Reporting toggle (icon only)                                 */
      /* ------------------------------------------------------------ */

      function ReportingControl(props) {
        const t = typeof props.t === 'function' ? props.t : translate
        const sessionId = props.sessionId
        const [state, setState, , refresh] = useExecutionState(sessionId)
        const [syncError, setSyncError] = useState('')
        const [switchState, setSwitchState] = useState('idle')
        const reporting = state?.reporting ?? 'quiet'
        const inherited = state?.inherited === true
        const target = reporting === 'quiet' ? 'talkative' : 'quiet'
        const label = t(`reporting.${reporting}`)

        useEffect(() => {
          if (switchState !== 'effective' && switchState !== 'failed') return undefined
          const timer = setTimeout(() => {
            setSwitchState('idle')
            setSyncError('')
          }, 1500)
          return () => clearTimeout(timer)
        }, [switchState])

        const toggle = () => {
          if (!sessionId) return
          if (inherited) {
            setSyncError(t('reporting.inherited'))
            setSwitchState('failed')
            return
          }
          const previous = reporting
          setSyncError('')
          setSwitchState('pending')
          setState((current) => (current ? { ...current, reporting: target } : current))
          rpcCall('set-reporting', { sessionId, reporting: target }).then((value) => {
            if (value && value.reporting === target) {
              setSwitchState('effective')
              refresh()
              return
            }
            setState((current) => (current ? { ...current, reporting: previous } : current))
            setSwitchState('failed')
            setSyncError(t('reporting.failed'))
            refresh()
          })
        }

        const title = syncError
          ? `${t('reporting.' + reporting)} · ${syncError}`
          : inherited
            ? `${t('reporting.inherited')} · ${label}`
            : (target === 'quiet' ? t('reporting.switchToQuiet') : t('reporting.switchToTalkative'))
        const glyph = switchState === 'effective' ? '✓' : switchState === 'failed' ? '!' : ''

        return h('button', {
          type: 'button',
          className: 'dem-trigger dem-report',
          'data-reporting': reporting,
          'data-switch': switchState,
          'data-dsh-execution-mode': 'reporting-trigger',
          'aria-pressed': reporting === 'talkative' ? 'true' : 'false',
          'aria-label': title,
          title,
          onClick: toggle,
        },
        h('span', { className: 'dem-glyph' }, h(Icon, { name: reporting, size: 15 })),
        glyph
          ? h('span', { className: 'dem-switch-badge', 'data-state': switchState }, glyph)
          : null,
        )
      }

      /* ------------------------------------------------------------ */
      /* Settings page                                                */
      /* ------------------------------------------------------------ */

      function Toggle({ label, checked, onChange }) {
        return h('label', { className: 'dem-check' },
          h('input', { type: 'checkbox', checked: checked === true, onChange: (event) => onChange(event.target.checked) }),
          h('span', {}, label),
        )
      }

      function SettingsSection(props) {
        const t = typeof props.t === 'function' ? props.t : translate
        const [settings, setSettings] = useState(null)
        const [loadError, setLoadError] = useState(false)
        const [reloadKey, setReloadKey] = useState(0)
        const [saved, setSaved] = useState(false)
        const [saving, setSaving] = useState(false)
        const [diagnostics, setDiagnostics] = useState(null)

        const loadDiagnostics = useCallback(() => {
          rpcCall('diagnostics', { limit: 40 }).then((value) => { if (value) setDiagnostics(value) })
        }, [])

        // The settings section may mount before the Host RPC is ready; retry a
        // few times with backoff instead of showing "loading" forever.
        useEffect(() => {
          let alive = true
          let attempts = 0
          let timer
          const load = () => {
            rpcCall('settings').then((value) => {
              if (!alive) return
              if (value) {
                setSettings(value)
                setLoadError(false)
                return
              }
              attempts += 1
              if (attempts >= 10) {
                setLoadError(true)
                return
              }
              timer = setTimeout(load, Math.min(3000, 500 * attempts))
            })
          }
          load()
          loadDiagnostics()
          return () => {
            alive = false
            if (timer !== undefined) clearTimeout(timer)
          }
        }, [loadDiagnostics, reloadKey])

        // Retry when the user returns to the window while the page is still empty.
        useEffect(() => {
          if (settings !== null) return undefined
          const onFocus = () => setReloadKey((key) => key + 1)
          window.addEventListener('focus', onFocus)
          return () => window.removeEventListener('focus', onFocus)
        }, [settings])

        const patch = (value) => setSettings((previous) => (previous ? { ...previous, ...value } : previous))

        const save = () => {
          if (!settings) return
          setSaving(true)
          rpcCall('save-settings', {
            settings: {
              guidanceMode: settings.guidanceMode ?? 'unified',
              defaultMode: settings.defaultMode,
              defaultAutonomy: settings.defaultAutonomy,
              defaultReporting: settings.defaultReporting,
              idleThresholdSec: Number(settings.idleThresholdSec),
              protectGames: settings.protectGames,
              protectVideo: settings.protectVideo,
              protectMeetings: settings.protectMeetings,
              protectPresentations: settings.protectPresentations,
              protectScreenShare: settings.protectScreenShare,
              smartNormalPolicy: settings.smartNormalPolicy,
              smartProtectedPolicy: settings.smartProtectedPolicy,
              activityWindowSec: Number(settings.activityWindowSec),
              protectedApps: String(settings.protectedAppsText ?? '').split(/[\n,;]+/u).map((item) => item.trim()).filter(Boolean),
              leaseMs: Number(settings.leaseSec ?? Math.round((settings.leaseMs ?? 120000) / 1000)) * 1000,
              singleForegroundLease: settings.singleForegroundLease,
            },
          }).then((value) => {
            setSaving(false)
            if (value) {
              setSettings({ ...value, protectedAppsText: (value.protectedApps ?? []).join('\n'), leaseSec: Math.round((value.leaseMs ?? 120000) / 1000) })
              setSaved(true)
              setTimeout(() => setSaved(false), 1800)
            }
          })
        }

        if (!settings) {
          return h('div', { className: 'dem-set' },
            h('p', { className: 'dem-set-desc' }, loadError ? t('settings.failed') : t('settings.loading')),
            loadError
              ? h('div', { className: 'dem-actions' },
                h('button', {
                  type: 'button',
                  className: 'dem-btn',
                  'data-primary': 'true',
                  onClick: () => {
                    setLoadError(false)
                    setReloadKey((key) => key + 1)
                  },
                }, t('settings.retry')),
                lastRpcError
                  ? h('span', { className: 'dem-row-hint', style: { fontFamily: 'ui-monospace, monospace' } }, lastRpcError)
                  : null,
              )
              : null,
          )
        }

        const protectedText = settings.protectedAppsText ?? (settings.protectedApps ?? []).join('\n')
        const leaseSec = settings.leaseSec ?? Math.round((settings.leaseMs ?? 120000) / 1000)

        return h('div', { className: 'dem-set' },
          h('p', { className: 'dem-set-desc' }, t('settings.desc')),

          h('section', { className: 'dem-card' },
            h('h3', { className: 'dem-card-title' }, t('settings.guidanceTitle')),
            h('div', { className: 'dem-row' },
              h('div', {},
                h('div', { className: 'dem-row-label' }, t('settings.guidance')),
                h('div', { className: 'dem-row-hint' }, t('settings.guidanceHint')),
              ),
              h('select', {
                className: 'dem-control',
                value: settings.guidanceMode ?? 'unified',
                onChange: (event) => patch({ guidanceMode: event.target.value }),
              }, [
                h('option', { key: 'native', value: 'native' }, t('settings.guidanceNative')),
                h('option', { key: 'unified', value: 'unified' }, t('settings.guidanceUnified')),
                h('option', { key: 'concise', value: 'concise' }, t('settings.guidanceConcise')),
              ]),
            ),
          ),

          h('section', { className: 'dem-card' },
            h('h3', { className: 'dem-card-title' }, t('settings.defaultMode')),
            h('div', { className: 'dem-row' },
              h('select', {
                className: 'dem-control',
                value: settings.defaultMode,
                onChange: (event) => patch({ defaultMode: event.target.value }),
              }, MODE_IDS.map((id) => h('option', { key: id, value: id }, t(`mode.${id}`)))),
            ),
            h('div', { className: 'dem-row' },
              h('div', {},
                h('div', { className: 'dem-row-label' }, t('settings.defaultAutonomy')),
                h('div', { className: 'dem-row-hint' }, t('settings.autonomyHint')),
              ),
              h('select', {
                className: 'dem-control',
                value: settings.defaultAutonomy ?? 'your-call',
                onChange: (event) => patch({ defaultAutonomy: event.target.value }),
              }, AUTONOMY_IDS.map((id) => h('option', { key: id, value: id }, t(`autonomy.${id}`)))),
            ),
            h('div', { className: 'dem-row' },
              h('div', {},
                h('div', { className: 'dem-row-label' }, t('settings.defaultReporting')),
                h('div', { className: 'dem-row-hint' }, t('settings.reportingHint')),
              ),
              h('select', {
                className: 'dem-control',
                value: settings.defaultReporting ?? 'quiet',
                onChange: (event) => patch({ defaultReporting: event.target.value }),
              }, REPORT_IDS.map((id) => h('option', { key: id, value: id }, t(`reporting.${id}`)))),
            ),
            h('div', { className: 'dem-row' },
              h('div', {},
                h('div', { className: 'dem-row-label' }, t('settings.smartNormal')),
                h('div', { className: 'dem-row-hint' }, t('settings.smartNormalHint')),
              ),
              h('select', {
                className: 'dem-control',
                value: settings.smartNormalPolicy ?? 'allow',
                onChange: (event) => patch({ smartNormalPolicy: event.target.value }),
              }, [
                h('option', { key: 'allow', value: 'allow' }, t('settings.smartNormalAllow')),
                h('option', { key: 'protect', value: 'protect' }, t('settings.smartNormalProtect')),
              ]),
            ),
            h('div', { className: 'dem-row' },
              h('div', {},
                h('div', { className: 'dem-row-label' }, t('settings.smartProtected')),
                h('div', { className: 'dem-row-hint' }, t('settings.smartProtectedHint')),
              ),
              h('select', {
                className: 'dem-control',
                value: settings.smartProtectedPolicy ?? 'silent',
                onChange: (event) => patch({ smartProtectedPolicy: event.target.value }),
              }, [
                h('option', { key: 'silent', value: 'silent' }, t('settings.smartProtectedSilent')),
                h('option', { key: 'ask', value: 'ask' }, t('settings.smartProtectedAsk')),
              ]),
            ),
            h('div', { className: 'dem-row' },
              h('div', {},
                h('div', { className: 'dem-row-label' }, t('settings.activityWindow')),
                h('div', { className: 'dem-row-hint' }, t('settings.activityWindowHint')),
              ),
              h('input', {
                className: 'dem-control',
                type: 'number',
                min: 5,
                max: 30,
                value: settings.activityWindowSec,
                onChange: (event) => patch({ activityWindowSec: event.target.value }),
              }),
            ),
            h('div', { className: 'dem-row' },
              h('div', {},
                h('div', { className: 'dem-row-label' }, t('settings.idleThreshold')),
                h('div', { className: 'dem-row-hint' }, t('settings.idleHint')),
              ),
              h('input', {
                className: 'dem-control',
                type: 'number',
                min: 5,
                max: 3600,
                value: settings.idleThresholdSec,
                onChange: (event) => patch({ idleThresholdSec: event.target.value }),
              }),
            ),
            h('div', { className: 'dem-row' },
              h('div', {},
                h('div', { className: 'dem-row-label' }, t('settings.lease')),
                h('div', { className: 'dem-row-hint' }, t('settings.leaseHint')),
              ),
              h('input', {
                className: 'dem-control',
                type: 'number',
                min: 10,
                max: 3600,
                value: leaseSec,
                onChange: (event) => patch({ leaseSec: event.target.value }),
              }),
            ),
            h(Toggle, {
              label: t('settings.singleLease'),
              checked: settings.singleForegroundLease,
              onChange: (value) => patch({ singleForegroundLease: value }),
            }),
          ),

          h('section', { className: 'dem-card' },
            h('h3', { className: 'dem-card-title' }, t('settings.protect')),
            h('div', { className: 'dem-checks' },
              h(Toggle, { label: t('settings.protectGames'), checked: settings.protectGames, onChange: (value) => patch({ protectGames: value }) }),
              h(Toggle, { label: t('settings.protectVideo'), checked: settings.protectVideo, onChange: (value) => patch({ protectVideo: value }) }),
              h(Toggle, { label: t('settings.protectMeetings'), checked: settings.protectMeetings, onChange: (value) => patch({ protectMeetings: value }) }),
              h(Toggle, { label: t('settings.protectPresentations'), checked: settings.protectPresentations, onChange: (value) => patch({ protectPresentations: value }) }),
              h(Toggle, { label: t('settings.protectScreenShare'), checked: settings.protectScreenShare, onChange: (value) => patch({ protectScreenShare: value }) }),
            ),
            h('div', {},
              h('div', { className: 'dem-row-label' }, t('settings.protectedApps')),
              h('div', { className: 'dem-row-hint' }, t('settings.protectedAppsHint')),
              h('textarea', {
                className: 'dem-textarea',
                value: protectedText,
                spellCheck: false,
                placeholder: 'code\nphotoshop',
                onChange: (event) => patch({ protectedAppsText: event.target.value }),
              }),
            ),
          ),

          h('div', { className: 'dem-actions' },
            h('button', {
              type: 'button',
              className: 'dem-btn',
              'data-primary': 'true',
              disabled: saving,
              onClick: save,
            }, saving ? t('settings.saving') : t('settings.save')),
            saved ? h('span', { className: 'dem-flash' }, t('settings.saved')) : null,
          ),

          h('section', { className: 'dem-card' },
            h('div', { className: 'dem-row' },
              h('h3', { className: 'dem-card-title' }, t('settings.diagnostics')),
              h('div', { className: 'dem-actions' },
                h('button', { type: 'button', className: 'dem-btn', onClick: loadDiagnostics }, t('settings.refresh')),
                h('button', {
                  type: 'button',
                  className: 'dem-btn',
                  onClick: () => rpcCall('clear-log').then(loadDiagnostics),
                }, t('settings.clear')),
              ),
            ),
            h('div', { className: 'dem-row-hint' }, t('settings.diagnosticsHint')),
            diagnostics
              ? h('div', { className: 'dem-row-hint' },
                t('settings.probe', { state: diagnostics.probe?.running ? t('settings.probeOn') : t('settings.probeOff') }))
              : null,
            diagnostics?.wincu
              ? h('div', { className: 'dem-row-hint' },
                t('settings.wincuInfo', { version: diagnostics.wincu.version ?? 'n/a', mode: diagnostics.wincu.workMode ?? 'unknown', target: diagnostics.wincu.desktopTarget ?? 'unknown' }))
              : null,
            diagnostics?.guidance
              ? h('div', { className: 'dem-row-hint' }, t('settings.guidanceState', { mode: diagnostics.guidance.guidanceMode }))
              : null,
            diagnostics?.guidance?.tools?.length
              ? h('div', { className: 'dem-row-hint' }, diagnostics.guidance.tools.map((entry) => t('settings.toolEntry', {
                id: entry.id, status: entry.status, count: entry.toolCount, guidance: entry.guidance || '-',
              })).join(' · '))
              : null,
            diagnostics?.guidance?.sources?.length
              ? h('div', { className: 'dem-row-hint' }, diagnostics.guidance.sources.map((entry) => `${entry.plugin}: ${entry.status}`).join(' · '))
              : null,
            h('div', { className: 'dem-log' },
              diagnostics && diagnostics.log && diagnostics.log.length > 0
                ? diagnostics.log.map((entry, index) => h('div', {
                  key: `${entry.ts}-${index}`,
                  className: 'dem-log-row',
                  'data-decision': entry.decision ?? '',
                  title: [entry.channel, entry.fallback, entry.evidence, entry.scene, entry.call, entry.purpose, entry.wincu].filter(Boolean).join(' · '),
                },
                h('span', { className: 'dem-log-cell' }, new Date(entry.ts).toLocaleTimeString()),
                h('span', { className: 'dem-log-cell dem-log-mode' }, entry.mode ?? entry.reason ?? ''),
                h('span', { className: 'dem-log-cell' }, entry.tool ?? entry.decision ?? ''),
                h('span', { className: 'dem-log-cell' }, entry.decision ?? ''),
                h('span', { className: 'dem-log-cell' }, [entry.activity, entry.scene].filter(Boolean).join(' · ') || entry.risk || ''),
                ))
                : h('div', { className: 'dem-log-empty' }, t('settings.empty')),
            ),
          ),
        )
      }

      return { ModeControl, AutonomyControl, ReportingControl, SettingsSection, translate }
    }

    return {
      inject: ['slots', 'locale'],
      apply(ctx) {
        ctx.effect(() => ctx.locale.register(NS, { zh: ZH, en: EN }), 'execution-mode: dictionaries')
        ctx.effect(() => {
          const style = document.createElement('style')
          style.dataset.plugin = 'dsh-execution-mode'
          style.textContent = CSS
          document.head.appendChild(style)
          return () => style.remove()
        }, 'execution-mode: styles')

        const client = createClient(ctx)

        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'execution-mode',
          order: 40,
          locale: NS,
        }, client.ModeControl))

        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'execution-autonomy',
          order: 41,
          locale: NS,
        }, client.AutonomyControl))

        ctx.slots.inject('conversation.input.left', () => ctx.slots.register({
          name: 'conversation.input.left',
          id: 'execution-reporting',
          order: 42,
          locale: NS,
        }, client.ReportingControl))

        ctx.slots.inject('settings.section', () => ctx.slots.register({
          name: 'settings.section',
          id: 'execution-mode',
          order: 22,
          locale: NS,
          label: () => client.translate('settings.nav'),
        }, client.SettingsSection))
      },
    }
  },
})
