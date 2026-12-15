/**
 * dsh-execution-mode v0.4.0 — pure policy helpers.
 *
 * Scope: autonomy, reporting, decisions, recovery and delivery. This plugin no
 * longer classifies tools, watches Windows activity, or mediates foreground.
 */

/** The four autonomy modes, in menu order. Stable IDs are preserved from v0.3.0. */
export const AUTONOMY_IDS = ['native', 'collaborative', 'your-call', 'autopilot']

/** The two reporting modes, in toggle order. */
export const REPORT_IDS = ['quiet', 'talkative']

export const REPORT_MODES = {
  quiet: {
    zh: '寡言',
    en: 'Quiet',
    summaryZh: '专注执行，普通决策与修复统一记录，任务结束时集中汇报。',
    summaryEn: 'Focus on the work; record ordinary decisions and report at the end.',
  },
  talkative: {
    zh: '话痨',
    en: 'Talkative',
    summaryZh: '开始说明方向，重要阶段、决策与验收时简短汇报，然后继续。',
    summaryEn: 'Brief updates at milestones and decisions, then continue working.',
  },
}

export const AUTONOMY_MODES = {
  native: {
    zh: '原生',
    en: 'Native',
    summaryZh: '完全保留 DSH 原有提问、审批和决策方式。',
    summaryEn: 'Leave DSH question, approval and decision behavior untouched.',
  },
  collaborative: {
    zh: '商量着来',
    en: 'Collaborative',
    summaryZh: '重要取舍可以讨论；普通实现与排错自主完成。',
    summaryEn: 'Discuss meaningful tradeoffs; handle ordinary work autonomously.',
  },
  'your-call': {
    zh: '你看着办',
    en: 'Your Call',
    summaryZh: '普通决策自主完成，必要时才询问。',
    summaryEn: 'Decide ordinary matters; ask only when genuinely necessary.',
  },
  autopilot: {
    zh: '我是智障',
    en: 'Autopilot',
    summaryZh: '面向无人值守：自主决策、记录账本、纠错绕行、最终交付。',
    summaryEn: 'Unattended: decide, record, recover, bypass blockers and deliver.',
  },
}

/** v0.1.6 execution-mode history still used when migrating old sessions. */
export const AUTONOMY_FROM_MODE = {
  casual: 'native',
  smart: 'your-call',
  foreground: 'collaborative',
  'background-first': 'your-call',
  'force-background': 'autopilot',
}

export const DECISION_STATES = ['decided', 'implemented', 'verified', 'unverified', 'superseded', 'revoked']
export const DECISION_SOURCES = ['agent', 'user', 'native-tool']
export const BLOCKER_STATES = ['open', 'resolved', 'deferred']

export const DEFAULT_SETTINGS = {
  settingsVersion: 7,
  defaultAutonomy: 'your-call',
  defaultReporting: 'quiet',
  autoOrdinaryDecisions: true,
  recordImportantDecisions: true,
  assumeForNonCritical: true,
  continueAfterBlocker: true,
  activeErrorRecovery: true,
  noProgressRetryLimit: 3,
  ledgerLimit: 200,
  ledgerRetentionDays: 30,
}

export function normalizeAutonomy(value, fallback = 'your-call') {
  return AUTONOMY_IDS.includes(value) ? value : fallback
}

export function normalizeReporting(value, fallback = 'quiet') {
  return REPORT_IDS.includes(value) ? value : fallback
}

export function normalizeDecisionState(value, fallback = 'decided') {
  return DECISION_STATES.includes(value) ? value : fallback
}

export function normalizeDecisionSource(value, fallback = 'agent') {
  return DECISION_SOURCES.includes(value) ? value : fallback
}

function boolOr(value, fallback) {
  return typeof value === 'boolean' ? value : fallback
}

/** v0.3.0 settings version 6 -> v0.4.0 version 7; old keys are dropped. */
export function migrateSettings(raw) {
  const source = raw && typeof raw === 'object' ? { ...raw } : {}
  const version = Number.isFinite(source.settingsVersion) ? source.settingsVersion : 1
  if (version < 5 && source.defaultReporting === undefined) source.defaultReporting = 'quiet'
  if (version < 7) {
    // Older settings may still carry an execution-mode default. It never
    // overrides an explicit autonomy setting; v0.1.6 history maps by old mode.
    if (source.defaultAutonomy === undefined) {
      source.defaultAutonomy = AUTONOMY_FROM_MODE[source.defaultMode] ?? 'your-call'
    }
    source.settingsVersion = 7
  }
  return source
}

export function normalizeSettings(raw) {
  const source = migrateSettings(raw)
  const settings = { ...DEFAULT_SETTINGS }
  settings.defaultAutonomy = normalizeAutonomy(source.defaultAutonomy, DEFAULT_SETTINGS.defaultAutonomy)
  settings.defaultReporting = normalizeReporting(source.defaultReporting, DEFAULT_SETTINGS.defaultReporting)
  for (const key of ['autoOrdinaryDecisions', 'recordImportantDecisions', 'assumeForNonCritical', 'continueAfterBlocker', 'activeErrorRecovery']) {
    settings[key] = boolOr(source[key], DEFAULT_SETTINGS[key])
  }
  if (Number.isFinite(source.noProgressRetryLimit)) {
    settings.noProgressRetryLimit = Math.min(10, Math.max(1, Math.round(source.noProgressRetryLimit)))
  }
  if (Number.isFinite(source.ledgerLimit)) settings.ledgerLimit = Math.min(500, Math.max(20, Math.round(source.ledgerLimit)))
  if (Number.isFinite(source.ledgerRetentionDays)) settings.ledgerRetentionDays = Math.min(365, Math.max(1, Math.round(source.ledgerRetentionDays)))
  return settings
}

const AUTONOMY_SHARED = [
  '- 简单任务直接执行；复杂任务才拆解与规划，规划必须服务于实际交付。',
  '- 完成标准是用户要求的实际成果，不是计划、过程描述或“已完成”声明。',
  '- 验证强度与任务风险匹配；不因自主而省略必要测试，也不为展示工作量扩大测试范围。',
  '- 不伪造用户批准、用户回复或权限；需要本人操作的步骤必须保留。',
  '- 用户明确要求等待确认时，无论当前自主模式如何都必须遵守。',
].join('\n')

const AUTONOMY_MODE_RULES = {
  native: '原生模式：不自动回答问题，不添加自主执行限制，不拦截普通用户交互。DSH 原生审批、提问与安全问题保持原样；汇报模式仍可独立生效。',
  collaborative: '商量着来：允许有价值的需求讨论、重要体验取舍和设计决策；普通技术选择、简单实现、日常排错和常规验证自行完成。不做无意义的设计/计划/阶段批准。',
  'your-call': '你看着办：普通技术决策、实现方案、依赖选择、任务拆解和修复策略自主完成；对非关键不确定性做合理假设并在交付时说明；仅在影响核心需求且无法推断时询问；不因局部错误停止整个任务。',
  autopilot: [
    '最高自主模式：普通问题自主决定；合理假设自动推进；有可靠推荐项且符合任务边界时优先采用。',
    '不能仅凭“推荐/继续/允许”字样自动选择；模型声明的推荐不是用户授权。',
    '重要决策写入决策账本，区分已决定、已实施、已验证与未验证。',
    '主动获取真实错误、判断部分副作用、尝试修复、使用成熟替代方案并重新验证。',
    '同一问题无新证据时连续重试不超过设置上限；达到上限记录阻塞并推进其他独立工作，不无限开启新轮次。',
    'DSH 原生安全审批、登录/验证码、费用与超额权限不得自动处理；无安全替代时暂停该步骤并如实交付其余成果。',
  ].join('\n'),
}

/** The standalone autonomy prompt section. Native returns '' for DSH defaults. */
export function buildAutonomyPrompt(autonomy, settings = {}) {
  const normalized = normalizeAutonomy(autonomy)
  if (normalized === 'native') return ''
  const meta = AUTONOMY_MODES[normalized]
  const parts = [
    `## 自主模式：${meta.zh}（${meta.en}）`,
    meta.summaryZh,
    AUTONOMY_SHARED,
    AUTONOMY_MODE_RULES[normalized],
  ]
  if (normalized === 'autopilot') {
    parts.push('决策记录工具 decision_ledger 只记录会改变成果的决定、假设、修复和阻塞；不要为普通操作刷屏。')
    if (settings.recordImportantDecisions !== false) parts.push('重要自主决策必须记录来源为 Agent 自主决策，不得伪装成用户批准。')
    parts.push(settings.autoOrdinaryDecisions === false
      ? '当前设置关闭自动处理普通决策：普通选择应保留给用户判断，不要自行拍板。'
      : '当前设置允许自动处理普通决策：按简单可靠、易回退、低副作用原则自行选择。')
    parts.push(settings.assumeForNonCritical === false
      ? '当前设置关闭非关键假设：信息不足时先标记待确认，不要自行推断。'
      : '当前设置允许对非关键不确定性采用合理假设，并在交付时说明。')
    parts.push(settings.continueAfterBlocker === false
      ? '当前设置关闭局部阻塞绕行：遇到阻塞先停下并汇报，不要自行切换工作。'
      : '当前设置允许局部阻塞后继续其他独立工作。')
    parts.push(settings.activeErrorRecovery === false
      ? '当前设置关闭主动错误恢复：记录错误后停止重复尝试，等待指示。'
      : '当前设置允许主动分析错误、尝试修复并重新验证。')
  }
  return parts.join('\n')
}

const REPORTING_RULES = {
  quiet: '寡言：不逐条汇报工具调用，不反复描述下一步，不为汇报等待用户；普通决策、假设与修复写入账本，任务结束时集中汇报。重要风险、真正阻塞和必须用户介入的情况不能被隐藏。',
  talkative: '话痨：开始说明目标与方向；重要阶段、关键自主决策、发现问题、切换方案、修复与验收时简短汇报，汇报后直接继续。不机械播报每次工具调用，不把汇报变成审批流程。',
}

export function buildReportingPrompt(reporting) {
  const normalized = normalizeReporting(reporting)
  if (!REPORTING_RULES[normalized]) return ''
  return [
    `## 汇报模式：${REPORT_MODES[normalized].zh}（${REPORT_MODES[normalized].en}）`,
    REPORTING_RULES[normalized],
    '汇报模式不改变自主模式、用户权限或工具执行结果；用户要求等待确认时仍须遵守。',
  ].join('\n')
}

export function autonomySummary(autonomy) {
  const meta = AUTONOMY_MODES[normalizeAutonomy(autonomy)]
  return `${meta.zh} / ${meta.en}`
}

export function reportingSummary(reporting) {
  const meta = REPORT_MODES[normalizeReporting(reporting)]
  return `${meta.zh} / ${meta.en}`
}

export const IDLE_NOTICE = 'v0.4.0 起本插件不再提供智能前台、后台优先或强制后台保护；这些能力请使用各电脑操控插件自身设置。'
