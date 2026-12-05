/**
 * dsh-execution-mode — Host half (v0.1.3).
 *
 * Per-session execution mode, a five-level activity model with a 10-second
 * input-frequency window, parameter-based tool-risk classification, an
 * explicit-vs-automatic foreground grant, live parent-mode propagation, a
 * foreground mutex, and a local Host RPC for the composer selector and the
 * settings page.
 *
 * Deliberately dependency free: only Node builtins and this package's own
 * modules are imported, so a locally linked bundle loads without resolving
 * `@deepseek-ai/*` from the workspace.
 */

import {
  ACTIVITY_LEVELS,
  AUTONOMY_IDS,
  AUTONOMY_MODES,
  MODE_IDS,
  MODES,
  REPORT_IDS,
  REPORT_MODES,
  autonomySummary,
  buildReportingPrompt,
  buildAutonomyPrompt,
  buildPrompt,
  classifyActivity,
  classifyToolCall,
  decideForeground,
  describeToolCall,
  normalizeAutonomy,
  reportingSummary,
  samplesActivity,
} from './lib/policy.js'
import { createStore } from './lib/store.js'
import {
  createActivityHistory,
  createActivityProbe,
  createInputTracker,
  effectiveIdle,
  markAgentInput,
} from './lib/activity.js'

export const name = 'dsh-execution-mode'

/** Hard dependencies; optional services are fetched with `ctx.get()`. */
export const inject = ['tools', 'systemPrompt']

const RPC_CHANNEL = '/dsh-execution-mode'
const MAX_REQUEST_BYTES = 64 * 1024
const TOOL_NAME = 'execution_mode'
const SECTION_NAME = 'dsh-execution-mode'
const AUTONOMY_SECTION_NAME = 'dsh-execution-mode-autonomy'
const REPORTING_SECTION_NAME = 'dsh-execution-mode-reporting'
const DENY_CODE = 'EXECUTION_MODE_FOREGROUND_BLOCKED'

export function apply(ctx, config = {}) {
  const store = createStore(config)
  const probe = createActivityProbe()
  const tracker = createInputTracker()
  const history = createActivityHistory({ windowMs: 10000, maxSamples: 24 })

  /** sessionId -> { expiresAt, mode, kind, reason, monitor, expiry } */
  const leases = new Map()
  /** A global decision/dispatch mutex so two sessions never enter a foreground decision together. */
  let mutexHolder = null
  /** Sessions with an in-flight foreground call. */
  const busySessions = new Set()
  /** callId -> { sessionId, mode, kind, abortable, risk, evidence } */
  const pendingCalls = new Map()
  /** sessionId -> Set<AbortController> for abortable in-flight foreground calls. */
  const foregroundControllers = new Map()
  /** sessionId -> serialized confirmation queue. */
  const askChains = new Map()
  let cachedActivity = null
  let lastRpcLog = { endpoint: '', at: 0 }
  /** Sessions currently in Smart mode; keeps the low-rate history sampler alive. */
  const smartSessions = new Set()
  let historySampler = null

  /** sessionId -> per-session mode revision; subagents compose their parent chain. */
  const revisions = new Map()
  /** sessionId -> Set<{controller}> for open confirmation dialogs. */
  const pendingAsks = new Map()

  const settings = () => store.settings
  const sessionsService = () => ctx.get('sessions')
  const sleep = (ms) => new Promise((resolve) => setTimeout(resolve, ms))

  /**
   * Resolve the Session an assembly belongs to across DSH versions.
   * 0.2.3 passes `session`; 0.2.2 passes `{ agent, scope: agent }` only, and the
   * Agent carries its Session.
   */
  function assembleSession(context) {
    if (!context || typeof context !== 'object') return undefined
    if (context.session) return context.session
    if (context.agent?.session) return context.agent.session
    if (context.scope?.session) return context.scope.session
    return undefined
  }

  /* ---------------------------------------------------------------- */
  /* Session mode (strict live inheritance for subagents)              */
  /* ---------------------------------------------------------------- */

  /**
   * A subagent carries a delegation depth > 0; a fork is a new top-level session.
   * DSH names the header field `delegationDepth` (0.2.2 and 0.2.3); `depth` is
   * accepted as a fallback for synthetic/test sessions.
   */
  function isSubagentSession(session) {
    const header = session?.header
    const depth = header?.delegationDepth ?? header?.depth
    return typeof depth === 'number' && Number.isFinite(depth) && depth > 0
  }

  function parentSessionOf(session) {
    const id = session?.header?.parentSession
    if (typeof id !== 'string' || id.length === 0) return undefined
    return sessionsService()?.get(id)
  }

  function modeOfSession(session, depth = 0) {
    if (!session || typeof session.id !== 'string' || depth > 8) return settings().defaultMode
    // Subagents always follow the parent live; their own stored value is only a
    // fallback for a disposed parent and can never relax the constraint.
    if (isSubagentSession(session)) {
      const parent = parentSessionOf(session)
      if (parent) return modeOfSession(parent, depth + 1)
      const fallback = store.sessionOverride(session.id)
      return fallback?.source === 'inherit' && fallback.mode ? fallback.mode : settings().defaultMode
    }
    const override = store.sessionOverride(session.id)
    if (override?.source === 'user') return override.mode
    return override?.mode ?? settings().defaultMode
  }

  const modeOfAgent = (agent) => modeOfSession(agent?.session)

  function effectiveModeForId(sessionId) {
    if (typeof sessionId === 'string') {
      const session = sessionsService()?.get(sessionId)
      if (session) return modeOfSession(session)
      const stored = store.sessionMode(sessionId)
      if (stored !== undefined) return stored
    }
    return settings().defaultMode
  }

  /* ---------------------------------------------------------------- */
  /* Session autonomy (independent axis, live subagent inheritance)    */
  /* ---------------------------------------------------------------- */

  function autonomyOfSession(session, depth = 0) {
    if (!session || typeof session.id !== 'string' || depth > 8) return settings().defaultAutonomy
    if (isSubagentSession(session)) {
      const parent = parentSessionOf(session)
      if (parent) return autonomyOfSession(parent, depth + 1)
      const fallback = store.sessionAutonomyOverride(session.id)
      return fallback?.source === 'inherit' && fallback.autonomy
        ? fallback.autonomy
        : settings().defaultAutonomy
    }
    const override = store.sessionAutonomyOverride(session.id)
    if (override?.source === 'user') return override.autonomy
    return override?.autonomy ?? settings().defaultAutonomy
  }

  const autonomyOfAgent = (agent) => autonomyOfSession(agent?.session)

  function effectiveAutonomyForId(sessionId) {
    if (typeof sessionId === 'string') {
      const session = sessionsService()?.get(sessionId)
      if (session) return autonomyOfSession(session)
      const stored = store.sessionAutonomy(sessionId)
      if (stored !== undefined) return stored
    }
    return settings().defaultAutonomy
  }

  /* ---------------------------------------------------------------- */
  /* Session reporting (third independent axis)                        */
  /* ---------------------------------------------------------------- */

  function reportingOfSession(session, depth = 0) {
    if (!session || typeof session.id !== 'string' || depth > 8) return settings().defaultReporting
    if (isSubagentSession(session)) {
      const parent = parentSessionOf(session)
      if (parent) return reportingOfSession(parent, depth + 1)
      const fallback = store.sessionReportingOverride(session.id)
      return fallback?.source === 'inherit' && fallback.reporting
        ? fallback.reporting
        : settings().defaultReporting
    }
    const override = store.sessionReportingOverride(session.id)
    if (override?.source === 'user') return override.reporting
    return override?.reporting ?? settings().defaultReporting
  }

  const reportingOfAgent = (agent) => reportingOfSession(agent?.session)

  function requireLiveSession(sessionId) {
    const sessions = sessionsService()
    if (!sessions || typeof sessions.get !== 'function') return true
    return sessions.get(sessionId) !== undefined
  }

  function effectiveReportingForId(sessionId) {
    if (typeof sessionId === 'string') {
      const session = sessionsService()?.get(sessionId)
      if (session) return reportingOfSession(session)
      const stored = store.sessionReporting(sessionId)
      if (stored !== undefined) return stored
    }
    return settings().defaultReporting
  }

  function revisionChain(session, depth = 0) {
    if (!session || depth > 8) return '0'
    const own = String(revisions.get(session.id) ?? 0)
    if (isSubagentSession(session)) {
      const parent = parentSessionOf(session)
      if (parent) return `${revisionChain(parent, depth + 1)}.${own}`
    }
    return own
  }

  /** Opaque token that changes whenever the session's effective mode may change. */
  function revisionForSessionId(sessionId) {
    const session = typeof sessionId === 'string' ? sessionsService()?.get(sessionId) : undefined
    if (session) return revisionChain(session)
    return String(revisions.get(sessionId) ?? 0)
  }

  function bumpRevision(sessionId) {
    if (typeof sessionId !== 'string') return
    revisions.set(sessionId, (revisions.get(sessionId) ?? 0) + 1)
  }

  function isDescendantOf(session, ancestorId, depth = 0) {
    if (!session || depth > 8) return false
    // Only delegation children follow the parent live; a fork is independent.
    if (!isSubagentSession(session)) return false
    const parentId = session?.header?.parentSession
    if (typeof parentId !== 'string' || parentId.length === 0) return false
    if (parentId === ancestorId) return true
    const parent = sessionsService()?.get(parentId)
    return parent ? isDescendantOf(parent, ancestorId, depth + 1) : false
  }

  function forEachLiveSession(fn) {
    const sessions = sessionsService()
    if (!sessions || typeof sessions.list !== 'function') return
    for (const session of sessions.list()) fn(session)
  }

  function abortPendingAsks(sessionId) {
    const set = pendingAsks.get(sessionId)
    if (!set) return
    pendingAsks.delete(sessionId)
    for (const entry of set) {
      try {
        entry.controller.abort(new Error('mode-changed'))
      } catch {
        // Already aborted.
      }
    }
  }

  /** Invalidate a session and every live subagent descendant. */
  function invalidateSessionTree(sessionId, reason) {
    abortForeground(sessionId, reason)
    revokeLease(sessionId, reason)
    abortPendingAsks(sessionId)
    forEachLiveSession((session) => {
      if (session.id === sessionId) return
      if (!isDescendantOf(session, sessionId)) return
      abortForeground(session.id, reason)
      revokeLease(session.id, reason)
      abortPendingAsks(session.id)
      noteSmartSession(session.id, modeOfSession(session))
    })
  }

  /* ---------------------------------------------------------------- */
  /* Activity                                                          */
  /* ---------------------------------------------------------------- */

  async function activityNow({ fresh = false } = {}) {
    const now = Date.now()
    if (!fresh && cachedActivity && now - cachedActivity.at < settings().sampleCacheMs) return cachedActivity
    let sample
    try {
      // Test hook: a function/object on globalThis replaces the OS probe.
      const override = globalThis.__dshExecutionModeSample
      sample = typeof override === 'function'
        ? await override()
        : override && typeof override === 'object'
          ? override
          : await probe.sample()
    } catch (error) {
      sample = { ok: false, error: error instanceof Error ? error.message : String(error) }
    }
    const idle = effectiveIdle(sample, tracker)
    const normalized = { ...sample, idleMs: idle.idleMs }
    history.record(normalized, now)
    const activity = classifyActivity(normalized, settings(), history.stats(Date.now()))
    activity.source = idle.source
    cachedActivity = { at: Date.now(), sample: normalized, activity }
    return cachedActivity
  }

  /** Expose only metadata; window titles are never returned or stored. */
  function publicActivity(activity) {
    if (!activity) return null
    const value = {
      level: activity.level,
      inputEvents: activity.inputEvents,
      confidence: activity.confidence,
      process: activity.process || '',
      reason: activity.reason,
      source: activity.source ?? 'os',
    }
    if (activity.idleMs !== null) value.idleSeconds = Math.round(activity.idleMs / 1000)
    if (activity.scene !== null && activity.scene !== undefined) value.scene = activity.scene
    if (activity.evidence) value.evidence = activity.evidence
    return value
  }

  function activityText(activity) {
    if (!activity) return '未做活动检测'
    const label = { idle: '空闲', light: '轻度活动', active: '持续活跃', high: '高干扰风险', unknown: '未知' }[activity.level] ?? activity.level
    const parts = [`用户状态：${label}`]
    if (Number.isFinite(activity.idleMs)) parts.push(`最近输入 ${Math.round(activity.idleMs / 1000)} 秒前`)
    if (activity.scene) parts.push(`场景：${activity.scene}`)
    if (Number.isFinite(activity.inputEvents)) parts.push(`10 秒内输入 ${activity.inputEvents} 次`)
    return parts.join('，')
  }

  /**
   * Keep a low-rate sample window while any session uses Smart mode, so the
   * first foreground decision already has frequency evidence instead of only
   * "time since last input". One sample every 2-2.5s is metadata-only.
   */
  function syncHistorySampler() {
    const wanted = smartSessions.size > 0 || settings().defaultMode === 'smart'
    if (wanted && historySampler === null) {
      const interval = Math.max(2000, settings().monitorIntervalMs)
      historySampler = setInterval(() => {
        activityNow({ fresh: true }).catch(() => {})
      }, interval)
      if (typeof historySampler.unref === 'function') historySampler.unref()
    } else if (!wanted && historySampler !== null) {
      clearInterval(historySampler)
      historySampler = null
    }
  }

  function noteSmartSession(sessionId, mode) {
    if (typeof sessionId !== 'string') return
    if (mode === 'smart') smartSessions.add(sessionId)
    else smartSessions.delete(sessionId)
    syncHistorySampler()
  }

  /* ---------------------------------------------------------------- */
  /* Foreground lease, mutex, abort                                    */
  /* ---------------------------------------------------------------- */

  function activeLease(sessionId) {
    const lease = leases.get(sessionId)
    if (!lease) return null
    if (lease.expiresAt <= Date.now()) {
      revokeLease(sessionId, 'expired')
      return null
    }
    if (lease.revision !== revisionForSessionId(sessionId)) {
      revokeLease(sessionId, 'mode-changed')
      return null
    }
    return lease
  }

  function leaseHeldByOther(sessionId) {
    if (!settings().singleForegroundLease) return false
    for (const [id] of leases) {
      if (id !== sessionId && activeLease(id) !== null) return true
    }
    return false
  }

  function abortForeground(sessionId, reason) {
    const controllers = foregroundControllers.get(sessionId)
    if (!controllers) return
    for (const controller of controllers) {
      try {
        controller.abort(new Error(reason))
      } catch {
        // Already aborted.
      }
    }
    foregroundControllers.delete(sessionId)
  }

  function grantLease(sessionId, mode, kind, reason) {
    if (typeof sessionId !== 'string' || sessionId.length === 0) return
    revokeLease(sessionId, 'regrant')
    const leaseMs = settings().leaseMs
    const lease = {
      expiresAt: Date.now() + leaseMs,
      mode,
      kind,
      reason,
      revision: revisionForSessionId(sessionId),
      monitor: null,
      expiry: null,
    }
    leases.set(sessionId, lease)
    lease.expiry = setTimeout(() => revokeLease(sessionId, 'expired'), leaseMs)
    if (typeof lease.expiry.unref === 'function') lease.expiry.unref()
    if (kind === 'auto' && mode === 'smart') startActivityMonitor(sessionId)
  }

  function revokeLease(sessionId, reason) {
    const lease = leases.get(sessionId)
    if (!lease) return
    leases.delete(sessionId)
    if (lease.monitor !== null) clearInterval(lease.monitor)
    if (lease.expiry !== null) clearTimeout(lease.expiry)
    abortForeground(sessionId, reason ?? 'lease-revoked')
    if (reason && reason !== 'regrant' && reason !== 'expired') {
      store.log({ decision: 'revoke', session: shortId(sessionId), reason })
    }
  }

  function startActivityMonitor(sessionId) {
    const interval = settings().monitorIntervalMs
    const lease = leases.get(sessionId)
    if (!lease) return
    const timer = setInterval(async () => {
      const current = leases.get(sessionId)
      if (!current || current.kind !== 'auto') return
      let activity
      try {
        activity = (await activityNow({ fresh: true })).activity
      } catch {
        return
      }
      // Only sustained/high activity revokes an automatic Smart grant; unknown
      // and light activity must not interrupt a foreground action.
      if (activity.level !== 'active' && activity.level !== 'high') return
      store.log({
        decision: 'auto-lease-revoked', session: shortId(sessionId),
        activity: activity.level, scene: activity.scene ?? '', reason: 'user-active',
      })
      abortForeground(sessionId, 'user-active')
      revokeLease(sessionId, 'user-active')
    }, interval)
    if (typeof timer.unref === 'function') timer.unref()
    lease.monitor = timer
  }

  async function ensureNotBusy(sessionId, timeoutMs) {
    const deadline = Date.now() + timeoutMs
    while (busySessions.has(sessionId)) {
      if (Date.now() > deadline) return false
      await sleep(80)
    }
    return true
  }

  async function withDecisionMutex(sessionId, work) {
    const deadline = Date.now() + settings().mutexWaitMs
    while (mutexHolder !== null && mutexHolder !== sessionId) {
      if (Date.now() > deadline) return null
      await sleep(80)
    }
    if (mutexHolder === sessionId) return work()
    mutexHolder = sessionId
    try {
      return await work()
    } finally {
      if (mutexHolder === sessionId) mutexHolder = null
    }
  }

  /* ---------------------------------------------------------------- */
  /* User confirmation                                                 */
  /* ---------------------------------------------------------------- */

  function serializeAsk(sessionId, work) {
    const key = typeof sessionId === 'string' ? sessionId : 'global'
    const previous = askChains.get(key) ?? Promise.resolve()
    const next = previous.then(work, work)
    askChains.set(key, next.catch(() => undefined))
    return next
  }

  function askForeground(exec, { mode, activity, risk, expectedRevision }) {
    const questions = ctx.get('userQuestions')
    if (typeof questions?.ask !== 'function') {
      return Promise.resolve({
        allowed: false,
        reason: 'unavailable',
        message: '当前没有可用的用户问答界面，按保守策略拒绝前台操作。',
      })
    }
    const sessionId = exec.agent?.session?.id
    return serializeAsk(sessionId, async () => {
      // The token is captured when the operation enters the queue, so a mode
      // switch invalidates a queued confirmation too, not only the open dialog.
      const token = typeof expectedRevision === 'string' ? expectedRevision : revisionForSessionId(sessionId)
      const staleAnswer = () => ({
        allowed: false,
        stale: true,
        reason: 'mode-changed',
        message: '执行模式已切换，本次前台确认已失效；请按最新模式重新评估，不要复用旧确认。',
      })
      const controller = new AbortController()
      const original = exec.signal
      const onAbort = () => controller.abort(original.reason)
      if (original?.aborted) controller.abort(original.reason)
      else original?.addEventListener?.('abort', onAbort, { once: true })
      const entry = { controller }
      if (typeof sessionId === 'string') {
        const set = pendingAsks.get(sessionId) ?? new Set()
        set.add(entry)
        pendingAsks.set(sessionId, set)
      }
      const stale = () => revisionForSessionId(sessionId) !== token || controller.signal.aborted
      try {
        let answer
        // A queued confirmation that became stale before reaching the UI must
        // not open an old dialog at all.
        if (stale()) return staleAnswer()
        try {
          answer = await questions.ask({
            questions: [{
              id: 'execution-mode-foreground',
              header: '前台操作确认',
              question: `执行模式「${MODES[mode].zh}」需要执行可能占用前台的操作：${describeToolCall(exec.name, exec.arguments)}。${activityText(activity)}。是否允许本次前台操作？`,
              options: [
                { label: '允许本次前台操作', description: '仅当前会话与当前任务内有效；任务结束、取消或切换模式后失效。' },
                { label: '继续后台尝试', description: '拒绝这次前台动作，让 Agent 改用后台方案。' },
                { label: '跳过该部分操作', description: '跳过这部分，并在最终交付时说明。' },
              ],
              multiSelect: false,
            }],
            ...exec.agent !== undefined ? { agent: exec.agent } : {},
            signal: controller.signal,
          })
        } catch (error) {
          if (stale()) return staleAnswer()
          return {
            allowed: false,
            reason: 'error',
            message: `前台确认失败：${error instanceof Error ? error.message : String(error)}；按保守策略拒绝。`,
          }
        }
        if (stale()) return staleAnswer()
        const selected = answer?.answers?.[0]?.selected ?? []
        const choice = typeof selected[0] === 'string' ? selected[0] : ''
        if (choice.startsWith('允许')) return { allowed: true, choice }
        if (choice.startsWith('继续')) return { allowed: false, choice, message: '用户要求继续后台尝试。' }
        if (choice.startsWith('跳过')) return { allowed: false, choice, message: '用户要求跳过该部分操作。' }
        return { allowed: false, choice, message: '用户未选择允许；按保守策略拒绝前台操作。' }
      } finally {
        if (typeof sessionId === 'string') {
          const set = pendingAsks.get(sessionId)
          if (set) {
            set.delete(entry)
            if (set.size === 0) pendingAsks.delete(sessionId)
          }
        }
        original?.removeEventListener?.('abort', onAbort)
      }
    })
  }

  /* ---------------------------------------------------------------- */
  /* Gate                                                              */
  /* ---------------------------------------------------------------- */

  async function evaluateForeground(exec, mode, cls, purpose) {
    const sessionId = exec.agent?.session?.id
    if (mode === 'force-background') {
      const why = cls.risk === 'unknown'
        ? `无法确认 ${exec.name} 是否占用前台（${cls.evidence}）`
        : `拒绝可能占用前台的 ${exec.name}（${cls.evidence}）`
      return denyResult(mode, cls, null, `执行模式=强制后台：${why}。请改用后台替代方案；若无法后台完成，跳过这一步并在最终交付中说明。`)
    }
    const initialRevision = revisionForSessionId(sessionId)

    let activity = null
    if (samplesActivity(mode)) activity = (await activityNow({ fresh: true })).activity
    const level = activity?.level ?? 'unknown'
    let lease = activeLease(sessionId)

    // An explicit grant survives user activity; only the automatic Smart grant
    // is re-evaluated. Same-session serialization still applies.
    if (lease?.kind === 'explicit') {
      if (!(await ensureNotBusy(sessionId, settings().mutexWaitMs))) {
        return denyResult(mode, cls, activity, '当前会话已有前台动作正在执行；为避免真实输入交错，请等待它结束后再试。')
      }
      if (revisionForSessionId(sessionId) !== initialRevision) {
        return denyResult(mode, cls, activity, '执行模式已切换，本次前台许可已失效；请按最新模式重新评估。')
      }
      return allowResult(exec, mode, cls, activity, 'explicit', purpose, 'user-grant')
    }
    if (lease?.kind === 'auto' && mode === 'smart' && level !== 'idle' && level !== 'light') {
      revokeLease(sessionId, 'user-became-active')
      lease = null
      store.log({
        decision: 'auto-lease-revoked', session: shortId(sessionId), tool: exec.name,
        risk: cls.risk, activity: level, reason: 'user-became-active',
      })
    }

    const staleDeny = () => denyResult(
      mode, cls, activity,
      '执行模式已切换，本次排队的前台操作已失效；请按最新模式重新评估，旧确认不会重新授予权限。',
    )

    const result = await withDecisionMutex(sessionId, async () => {
      if (revisionForSessionId(sessionId) !== initialRevision) return staleDeny()
      if (leaseHeldByOther(sessionId)) {
        return denyResult(mode, cls, activity, '另一个受管会话正在使用真实前台。为避免争抢鼠标键盘，请稍后重试或改用后台方案。')
      }
      if (!(await ensureNotBusy(sessionId, settings().mutexWaitMs))) {
        return denyResult(mode, cls, activity, '当前会话已有前台动作正在执行；为避免真实输入交错，请等待它结束后再试。')
      }
      if (revisionForSessionId(sessionId) !== initialRevision) return staleDeny()
      const current = activeLease(sessionId)
      const decision = decideForeground({
        mode,
        level,
        risk: cls.risk,
        grant: current?.kind ?? null,
        leaseBlocked: false,
      })
      if (decision.action === 'allow') {
        if (revisionForSessionId(sessionId) !== initialRevision) return staleDeny()
        if (decision.grant === 'auto' && !current) {
          grantLease(sessionId, mode, 'auto', decision.reason)
          markAgentInput(tracker, cachedActivity?.sample)
        }
        return allowResult(exec, mode, cls, activity, decision.grant ?? current?.kind ?? null, purpose, decision.reason)
      }
      if (decision.action === 'deny') {
        const message = decision.reason === 'lease-busy'
          ? '另一个受管会话正在使用真实前台，请稍后重试或改用后台方案。'
          : '前台操作被拒绝。'
        return denyResult(mode, cls, activity, message)
      }
      const answer = await askForeground(exec, { mode, activity, risk: cls.risk, expectedRevision: initialRevision })
      if (answer.stale) {
        store.log({
          decision: 'stale-confirmation', session: shortId(sessionId), tool: exec.name,
          risk: cls.risk, reason: answer.reason ?? 'mode-changed', purpose,
        })
        return staleDeny()
      }
      if (answer.allowed) {
        if (revisionForSessionId(sessionId) !== initialRevision) return staleDeny()
        grantLease(sessionId, mode, 'explicit', `user-approved:${decision.reason}`)
        markAgentInput(tracker, cachedActivity?.sample)
        return allowResult(exec, mode, cls, activity, 'explicit', purpose, decision.reason, 'user-allowed')
      }
      store.log({
        decision: 'user-denied', session: shortId(sessionId), tool: exec.name,
        risk: cls.risk, activity: level, reason: answer.choice || answer.reason || 'declined', purpose,
      })
      return denyResult(mode, cls, activity, answer.message ?? '前台操作被拒绝，请改用后台方案。')
    })
    if (result === null) {
      return denyResult(mode, cls, activity, '另一个受管会话正在进入前台执行，请稍后重试或改用后台方案。')
    }
    return result
  }

  function allowResult(exec, mode, cls, activity, grant, purpose, reason, decision = 'allow') {
    const sessionId = exec.agent?.session?.id
    pendingCalls.set(exec.callId, {
      sessionId,
      mode,
      kind: grant,
      // Every foreground call gets a cooperative abort signal and a revision
      // tag; a later mode switch can cancel it and stale dispatch is aborted.
      abortable: true,
      revision: revisionForSessionId(sessionId),
      risk: cls.risk,
      evidence: cls.evidence,
    })
    store.log({
      decision, session: shortId(exec.agent?.session?.id), tool: exec.name,
      risk: cls.risk, evidence: cls.evidence, grant: grant ?? '',
      activity: activity?.level ?? null, reason, purpose,
    })
    return { allow: true, mode, cls, activity }
  }

  function denyResult(mode, cls, activity, message) {
    return {
      allow: false,
      mode,
      cls,
      activity,
      denial: { reason: message, info: { name: 'ExecutionModeBlocked', code: DENY_CODE } },
    }
  }

  async function gate(exec, purpose = 'dispatch') {
    const mode = modeOfAgent(exec.agent)
    if (mode === 'casual') return { allow: true, mode, cls: null, activity: null }
    const cls = classifyToolCall(exec.name, exec.arguments)
    if (cls.risk === 'background') {
      // Keep the ring useful: log GUI-family background reads, not every read.
      if (cls.evidence !== 'not-gui' && cls.evidence !== 'mcp:api-no-desktop-params') {
        store.log({ decision: 'background', session: shortId(exec.agent?.session?.id), tool: exec.name, evidence: cls.evidence, purpose })
      }
      return { allow: true, mode, cls, activity: null }
    }
    return evaluateForeground(exec, mode, cls, purpose)
  }

  /* ---------------------------------------------------------------- */
  /* Registrations                                                     */
  /* ---------------------------------------------------------------- */

  // 1. Dynamic system prompt. Casual returns '' so DSH behaviour is untouched.
  ctx.systemPrompt.section({
    name: SECTION_NAME,
    order: 2990,
    interpolate: false,
    // `replacement`/`retirement` are 0.2.3 prompt-admission fields; older
    // runtimes ignore them and simply append the new section.
    replacement: '执行模式设置已更新：以下约束取代先前同名的执行模式说明。',
    retirement: '执行模式约束已停用，恢复 DSH 原生行为。',
    text: (context) => buildPrompt(modeOfSession(assembleSession(context))),
  })

  // 2. Independent autonomy prompt. Native returns '' so DSH question policy
  //    is untouched; the two axes never share state or revisions.
  ctx.systemPrompt.section({
    name: AUTONOMY_SECTION_NAME,
    order: 2991,
    interpolate: false,
    replacement: '自主模式设置已更新：以下约束取代先前同名的自主执行说明。',
    retirement: '自主模式约束已停用，恢复 DSH 原生提问策略。',
    text: (context) => buildAutonomyPrompt(autonomyOfSession(assembleSession(context))),
  })

  // 3. Independent reporting prompt. Quiet reduces narration; Talkative adds
  //    milestone updates. Never touches the other two axes.
  ctx.systemPrompt.section({
    name: REPORTING_SECTION_NAME,
    order: 2992,
    interpolate: false,
    replacement: '汇报模式设置已更新：以下约束取代先前同名的汇报说明。',
    retirement: '汇报模式约束已停用，恢复默认汇报行为。',
    text: (context) => buildReportingPrompt(reportingOfSession(assembleSession(context))),
  })

  // 4. Waterfall gate before dispatch.
  ctx.on('tools/pre-execute', async (exec, next) => {
    try {
      const result = await gate(exec)
      if (result.allow) return next()
      return { kind: 'deny', reason: result.denial.reason, info: result.denial.info }
    } catch (error) {
      const mode = modeOfAgent(exec.agent)
      store.log({ decision: 'gate-error', mode, session: shortId(exec.agent?.session?.id), tool: exec.name, reason: safeError(error) })
      if (mode === 'force-background') {
        return {
          kind: 'deny',
          reason: '执行模式=强制后台：风险评估失败，按保守策略拒绝该调用。请改用明确的非 GUI 方案。',
          info: { name: 'ExecutionModeBlocked', code: DENY_CODE },
        }
      }
      return next()
    }
  })

  // 3. Synchronous guard. It fails closed in force-background.
  ctx.tools.guard((exec) => {
    const mode = modeOfAgent(exec.agent)
    if (mode !== 'force-background') return undefined
    let cls
    try {
      cls = classifyToolCall(exec.name, exec.arguments)
    } catch (error) {
      store.log({ decision: 'guard-error', session: shortId(exec.agent?.session?.id), tool: exec.name, reason: safeError(error) })
      return {
        reason: '执行模式=强制后台：风险评估失败，按保守策略拒绝该调用。',
        info: { name: 'ExecutionModeBlocked', code: DENY_CODE },
      }
    }
    if (cls.risk === 'background') return undefined
    const why = cls.risk === 'unknown'
      ? `无法确认 ${exec.name} 是否占用前台（${cls.evidence}）`
      : `可能占用前台（${cls.evidence}）`
    store.log({ decision: 'guard-deny', session: shortId(exec.agent?.session?.id), tool: exec.name, risk: cls.risk, evidence: cls.evidence })
    return {
      reason: `执行模式=强制后台：${why}，已拒绝 ${exec.name}。请改用后台替代方案；无法后台完成的部分直接跳过，并在最终交付中说明。`,
      info: { name: 'ExecutionModeBlocked', code: DENY_CODE },
    }
  })

  // 4. Around dispatch: serialize same-session foreground work and expose a
  // cooperatively-cancellable signal for automatic Smart grants.
  ctx.on('tools/execute', async (exec, next) => {
    const pending = pendingCalls.get(exec.callId)
    if (!pending) return next()
    if (pending.sessionId) busySessions.add(pending.sessionId)
    let controller = null
    let original = null
    let onAbort = null
    try {
      if (pending.abortable) {
        controller = new AbortController()
        original = exec.signal
        onAbort = () => controller.abort(original.reason)
        if (original?.aborted) controller.abort(original.reason)
        else original?.addEventListener?.('abort', onAbort, { once: true })
        // A mode switch may have happened between pre-execute and dispatch.
        if (pending.revision !== revisionForSessionId(pending.sessionId)) {
          store.log({
            decision: 'stale-dispatch', session: shortId(pending.sessionId),
            tool: exec.name, reason: 'mode-changed',
          })
          controller.abort(new Error('mode-changed'))
        }
        exec.signal = controller.signal
        const set = foregroundControllers.get(pending.sessionId) ?? new Set()
        set.add(controller)
        foregroundControllers.set(pending.sessionId, set)
      }
      return await next()
    } finally {
      if (controller !== null) {
        const set = foregroundControllers.get(pending.sessionId)
        if (set) {
          set.delete(controller)
          if (set.size === 0) foregroundControllers.delete(pending.sessionId)
        }
        if (original && onAbort) original.removeEventListener?.('abort', onAbort)
      }
      if (pending.sessionId) busySessions.delete(pending.sessionId)
      pendingCalls.delete(exec.callId)
    }
  })

  ctx.on('tools/result', (exec) => {
    pendingCalls.delete(exec.callId)
  })

  // 5. Per-session lifecycle.
  ctx.on('agent/created', ({ agent }) => {
    try {
      const session = agent?.session
      if (!session) return
      if (isSubagentSession(session)) {
        const parent = parentSessionOf(session)
        const inherited = parent ? modeOfSession(parent) : settings().defaultMode
        const inheritedAutonomy = parent ? autonomyOfSession(parent) : settings().defaultAutonomy
        const inheritedReporting = parent ? reportingOfSession(parent) : settings().defaultReporting
        store.setSessionMode(session.id, inherited, 'inherit')
        store.setSessionAutonomy(session.id, inheritedAutonomy, 'inherit')
        store.setSessionReporting(session.id, inheritedReporting, 'inherit')
        store.log({ decision: 'inherit', session: shortId(session.id), reason: `subagent:${shortId(session.header?.parentSession)}->${inherited}/${inheritedAutonomy}/${inheritedReporting}` })
        noteSmartSession(session.id, modeOfSession(session))
        return
      }
      const override = store.sessionOverride(session.id)
      if (override?.source === 'user') {
        // Existing v0.1.x sessions keep their migrated autonomy; only sessions
        // without any stored autonomy pick up the current default.
        if (store.sessionAutonomy(session.id) === undefined) {
          store.setSessionAutonomy(session.id, settings().defaultAutonomy, 'user')
        }
        if (store.sessionReporting(session.id) === undefined) {
          store.setSessionReporting(session.id, settings().defaultReporting, 'user')
        }
        noteSmartSession(session.id, override.mode)
        return
      }
      const parentId = session.header?.parentSession
      if (typeof parentId === 'string' && parentId.length > 0) {
        // Fork (depth 0): snapshot the parent's current mode as an independent
        // top-level session, unlike a subagent which follows live.
        const parent = sessionsService()?.get(parentId)
        const inherited = parent ? modeOfSession(parent) : (store.sessionMode(parentId) ?? settings().defaultMode)
        const inheritedAutonomy = parent ? autonomyOfSession(parent) : settings().defaultAutonomy
        const inheritedReporting = parent ? reportingOfSession(parent) : settings().defaultReporting
        store.setSessionMode(session.id, inherited, 'user')
        store.setSessionAutonomy(session.id, inheritedAutonomy, 'user')
        store.setSessionReporting(session.id, inheritedReporting, 'user')
        store.log({ decision: 'fork', session: shortId(session.id), reason: `parent:${shortId(parentId)}->${inherited}/${inheritedAutonomy}/${inheritedReporting}` })
      } else if (!override) {
        store.setSessionMode(session.id, settings().defaultMode, 'user')
        store.setSessionAutonomy(session.id, settings().defaultAutonomy, 'user')
        store.setSessionReporting(session.id, settings().defaultReporting, 'user')
        store.log({ decision: 'default', session: shortId(session.id), reason: `${settings().defaultMode}/${settings().defaultAutonomy}/${settings().defaultReporting}` })
      }
      noteSmartSession(session.id, modeOfSession(session))
    } catch {
      // Inheritance is best effort; the lazy parent lookup still applies.
    }
  })

  ctx.on('session/event', (session, event) => {
    if (event?.type === 'turn/end') {
      revokeLease(session?.id, 'turn-end')
      abortPendingAsks(session?.id)
    }
  })

  ctx.on('session/disposed', (session) => {
    revokeLease(session?.id, 'session-disposed')
    abortPendingAsks(session?.id)
    askChains.delete(session?.id)
    foregroundControllers.delete(session?.id)
    smartSessions.delete(session?.id)
    revisions.delete(session?.id)
    syncHistorySampler()
  })

  ctx.on('agent/error', ({ agent }) => {
    revokeLease(agent?.session?.id, 'agent-error')
    abortPendingAsks(agent?.session?.id)
  })

  // 6. The light model-facing status/confirmation tool.
  registerTool()

  // 7. Local RPC for the composer selector and the settings page.
  ctx.inject(['webServer'], (routeCtx) => mountRpc(routeCtx))

  ctx.effect(() => () => {
    for (const id of [...leases.keys()]) revokeLease(id, 'unload')
    if (historySampler !== null) clearInterval(historySampler)
    historySampler = null
    smartSessions.clear()
    probe.dispose()
    store.dispose()
    pendingCalls.clear()
    foregroundControllers.clear()
    busySessions.clear()
    askChains.clear()
    cachedActivity = null
    mutexHolder = null
  }, 'execution-mode: lifecycle')

  syncHistorySampler()
  warmUp()

  /* ---------------------------------------------------------------- */
  /* Tool                                                              */
  /* ---------------------------------------------------------------- */

  function registerTool() {
    const activitySchema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        level: { type: 'string', enum: [...ACTIVITY_LEVELS] },
        idleSeconds: { type: 'integer' },
        inputEvents: { type: 'integer' },
        confidence: { type: 'string', enum: ['high', 'low'] },
        scene: { type: 'string' },
        evidence: { type: 'string' },
        process: { type: 'string' },
        reason: { type: 'string' },
        source: { type: 'string' },
      },
      required: ['level'],
    }
    const outputSchema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        mode: { type: 'string' },
        modeLabel: { type: 'string' },
        activity: activitySchema,
        permission: {
          type: 'object',
          additionalProperties: false,
          properties: {
            state: { type: 'string', enum: ['granted', 'denied', 'not-needed'] },
            kind: { type: 'string', enum: ['auto', 'explicit'] },
            reason: { type: 'string' },
            expiresInSeconds: { type: 'integer' },
          },
          required: ['state'],
        },
        advice: { type: 'string' },
        autonomy: { type: 'string', enum: [...AUTONOMY_IDS] },
        autonomyLabel: { type: 'string' },
        reporting: { type: 'string', enum: [...REPORT_IDS] },
        reportingLabel: { type: 'string' },
      },
      required: ['ok', 'mode', 'modeLabel', 'advice'],
    }

    ctx.tools.register({
      name: TOOL_NAME,
      description:
        'Inspect the current session execution mode or request a temporary foreground permit before desktop work. '
        + 'action=status returns the mode, the five-level Windows activity (idle/light/active/high/unknown), the 10-second input count and the remaining permission. '
        + 'action=request_foreground asks when the mode requires it and returns granted or denied with guidance. '
        + 'Single foreground tool calls are checked automatically; call this before a multi-step desktop workflow.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['status', 'request_foreground'], description: 'status or request_foreground' },
          reason: { type: 'string', description: 'Why the foreground is needed; mentioned in the confirmation.' },
        },
        required: ['action'],
      },
      output: {
        schema: outputSchema,
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(args, exec) {
        const action = args?.action === 'request_foreground' ? 'request_foreground' : 'status'
        const mode = modeOfAgent(exec.agent)
        const autonomy = autonomyOfAgent(exec.agent)
        const reporting = reportingOfAgent(exec.agent)
        const modeLabel = `${MODES[mode].zh} / ${MODES[mode].en}`
        const autonomyLabel = `${AUTONOMY_MODES[autonomy].zh} / ${AUTONOMY_MODES[autonomy].en}`
        const reportingLabel = `${REPORT_MODES[reporting].zh} / ${REPORT_MODES[reporting].en}`
        const sessionId = exec.agent?.session?.id

        if (action === 'status') {
          const activity = samplesActivity(mode) ? publicActivity((await activityNow({ fresh: true })).activity) : null
          const lease = activeLease(sessionId)
          return {
            ok: true,
            mode,
            modeLabel,
            autonomy,
            autonomyLabel,
            reporting,
            reportingLabel,
            ...activity !== null ? { activity } : {},
            permission: {
              state: lease ? 'granted' : 'not-needed',
              ...lease ? { kind: lease.kind, expiresInSeconds: Math.max(0, Math.round((lease.expiresAt - Date.now()) / 1000)) } : {},
            },
            advice: adviceFor(mode, activity?.level ?? null, lease !== null),
          }
        }

        const result = await evaluateForeground(
          exec,
          mode,
          { risk: 'foreground', evidence: 'explicit-request' },
          'request',
        )
        if (result.allow) {
          const lease = activeLease(sessionId)
          return {
            ok: true,
            mode,
            modeLabel,
            autonomy,
            autonomyLabel,
            reporting,
            reportingLabel,
            ...result.activity ? { activity: publicActivity(result.activity) } : {},
            permission: {
              state: 'granted',
              ...lease ? { kind: lease.kind, expiresInSeconds: Math.max(0, Math.round((lease.expiresAt - Date.now()) / 1000)) } : {},
              reason: 'foreground-granted',
            },
            advice: '本次任务可使用前台。任务结束、取消或切换模式后许可自动失效；不要把它用于不必要的前台操作。',
          }
        }
        return {
          ok: false,
          mode,
          modeLabel,
          autonomy,
          autonomyLabel,
          reporting,
          reportingLabel,
          ...result.activity ? { activity: publicActivity(result.activity) } : {},
          permission: { state: 'denied', reason: result.denial?.reason ?? 'denied' },
          advice: `${result.denial?.reason ?? '前台不允许。'} 请改用后台方案；无法后台完成的部分跳过并在最终交付中说明。`,
        }
      },
    }, {
      // Casual must not even declare the tool to the model.
      when: ({ agent }) => modeOfAgent(agent) !== 'casual',
    })
  }

  /* ---------------------------------------------------------------- */
  /* Web RPC                                                           */
  /* ---------------------------------------------------------------- */

  function mountRpc(routeCtx) {
    const webServer = routeCtx.get('webServer')
    if (!webServer) return

    routeCtx.effect(() => webServer.register({
      kind: 'prefix',
      path: RPC_CHANNEL,
      // Local UI channel: loopback only, no secrets. Anonymous avoids depending
      // on Cookie handling differences between the desktop shell and a browser.
      auth: 'anonymous',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request) || !isTrustedOrigin(request)) {
          response.writeHead(403)
          response.end('forbidden')
          return
        }
        const endpoint = endpointOf(request.url)
        if (request.method !== 'POST' || endpoint === undefined) {
          response.writeHead(404)
          response.end('not found')
          return
        }
        const mediaType = String(request.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase()
        if (mediaType !== 'application/json') {
          response.writeHead(415)
          response.end('content type must be application/json')
          return
        }
        let body
        try {
          body = await readJsonBody(request)
        } catch {
          response.writeHead(400)
          response.end('body is not JSON')
          return
        }
        const message = parseEnvelope(body)
        if (message === undefined || message.method !== endpoint) {
          response.writeHead(400)
          response.end('invalid client-request message')
          return
        }
        response.writeHead(200, { 'content-type': 'application/json' })
        try {
          response.end(envelopeOf(message.rpcId, await answerRpc(endpoint, message.payload)))
        } catch (error) {
          response.end(envelopeOf(message.rpcId, failResult(
            'channel-failed',
            `channel failed: ${error instanceof Error ? error.message : String(error)}`,
          )))
        }
      },
    }), 'execution-mode: rpc channel')
  }

  async function answerRpc(endpoint, payload) {
    const request = payload && typeof payload === 'object' ? payload : {}
    const now = Date.now()
    if (endpoint !== 'diagnostics' && (endpoint !== lastRpcLog.endpoint || now - lastRpcLog.at > 10000)) {
      lastRpcLog = { endpoint, at: now }
      store.log({ decision: 'rpc', session: shortId(request.sessionId), tool: endpoint })
    }
    switch (endpoint) {
      case 'state': {
        const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
        const session = typeof sessionId === 'string' ? sessionsService()?.get(sessionId) : undefined
        const mode = effectiveModeForId(sessionId)
        const autonomy = effectiveAutonomyForId(sessionId)
        const reporting = effectiveReportingForId(sessionId)
        const activity = samplesActivity(mode) ? publicActivity((await activityNow()).activity) : null
        const lease = activeLease(sessionId)
        let pending = busySessions.has(sessionId)
        if (!pending) {
          for (const entry of pendingCalls.values()) {
            if (entry.sessionId === sessionId) { pending = true; break }
          }
        }
        return okResult({
          mode,
          autonomy,
          reporting,
          sessionId,
          revision: revisionForSessionId(sessionId),
          pending,
          inherited: session ? isSubagentSession(session) : false,
          activity,
          permission: lease
            ? { state: 'granted', kind: lease.kind, expiresInSeconds: Math.max(0, Math.round((lease.expiresAt - Date.now()) / 1000)) }
            : { state: 'none' },
          modes: MODE_IDS.map((id) => ({ id, zh: MODES[id].zh, en: MODES[id].en, summary: MODES[id].summaryZh })),
          autonomies: AUTONOMY_IDS.map((id) => ({ id, zh: AUTONOMY_MODES[id].zh, en: AUTONOMY_MODES[id].en, summary: AUTONOMY_MODES[id].summaryZh })),
          reportings: REPORT_IDS.map((id) => ({ id, zh: REPORT_MODES[id].zh, en: REPORT_MODES[id].en, summary: REPORT_MODES[id].summaryZh })),
          defaults: { mode: settings().defaultMode, autonomy: settings().defaultAutonomy, reporting: settings().defaultReporting, idleThresholdSec: settings().idleThresholdSec },
        })
      }
      case 'set-mode': {
        const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
        if (sessionId.length === 0 || sessionId.length > 200) return failResult('invalid-request', 'sessionId is invalid')
        if (!requireLiveSession(sessionId)) return failResult('unknown-session', 'session is not live')
        if (typeof request.mode !== 'string' || !MODE_IDS.includes(request.mode)) {
          return failResult('invalid-request', 'unknown mode')
        }
        const session = sessionsService()?.get(sessionId)
        if (session && isSubagentSession(session)) {
          return failResult('subagent-inherits', '子 Agent 实时继承父会话模式，不能单独切换。')
        }
        const before = effectiveModeForId(sessionId)
        store.setSessionMode(sessionId, request.mode, 'user')
        const changed = before !== request.mode
        if (changed) {
          bumpRevision(sessionId)
          invalidateSessionTree(sessionId, 'mode-changed')
        }
        noteSmartSession(sessionId, request.mode)
        store.log({ decision: 'set-mode', session: shortId(sessionId), reason: request.mode, changed })
        if (samplesActivity(request.mode) && process.env.DSH_EXECUTION_MODE_NO_WARM !== '1') probe.warm()
        let pending = busySessions.has(sessionId)
        if (!pending) {
          for (const entry of pendingCalls.values()) {
            if (entry.sessionId === sessionId) { pending = true; break }
          }
        }
        return okResult({
          mode: request.mode,
          revision: revisionForSessionId(sessionId),
          pending,
        })
      }
      case 'set-autonomy': {
        const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
        if (sessionId.length === 0 || sessionId.length > 200) return failResult('invalid-request', 'sessionId is invalid')
        if (!requireLiveSession(sessionId)) return failResult('unknown-session', 'session is not live')
        if (typeof request.autonomy !== 'string' || !AUTONOMY_IDS.includes(request.autonomy)) {
          return failResult('invalid-request', 'unknown autonomy')
        }
        const session = sessionsService()?.get(sessionId)
        if (session && isSubagentSession(session)) {
          return failResult('subagent-inherits', '子 Agent 实时继承父会话自主模式，不能单独切换。')
        }
        const before = effectiveAutonomyForId(sessionId)
        store.setSessionAutonomy(sessionId, request.autonomy, 'user')
        const changed = before !== request.autonomy
        // Autonomy is prompt-only: it never revokes a foreground lease, aborts a
        // running tool, or bumps the execution-mode revision.
        store.log({ decision: 'set-autonomy', session: shortId(sessionId), reason: request.autonomy, changed })
        return okResult({
          autonomy: request.autonomy,
          revision: revisionForSessionId(sessionId),
          pending: busySessions.has(sessionId),
        })
      }
      case 'set-reporting': {
        const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
        if (sessionId.length === 0 || sessionId.length > 200) return failResult('invalid-request', 'sessionId is invalid')
        if (!requireLiveSession(sessionId)) return failResult('unknown-session', 'session is not live')
        if (typeof request.reporting !== 'string' || !REPORT_IDS.includes(request.reporting)) {
          return failResult('invalid-request', 'unknown reporting mode')
        }
        const session = sessionsService()?.get(sessionId)
        if (session && isSubagentSession(session)) {
          return failResult('subagent-inherits', '子 Agent 实时继承父会话汇报模式，不能单独切换。')
        }
        const before = effectiveReportingForId(sessionId)
        store.setSessionReporting(sessionId, request.reporting, 'user')
        // Reporting is prompt-only: never revokes a lease, aborts a tool or bumps
        // the execution-mode revision.
        store.log({ decision: 'set-reporting', session: shortId(sessionId), reason: request.reporting, changed: before !== request.reporting })
        return okResult({
          reporting: request.reporting,
          revision: revisionForSessionId(sessionId),
          pending: busySessions.has(sessionId),
        })
      }
      case 'settings':
        return okResult(settingsPayload())
      case 'save-settings': {
        const patch = request.settings && typeof request.settings === 'object' ? request.settings : {}
        const beforeDefault = settings().defaultMode
        const beforeAutonomy = settings().defaultAutonomy
        const beforeReporting = settings().defaultReporting
        const beforeModes = new Map()
        forEachLiveSession((session) => beforeModes.set(session.id, modeOfSession(session)))
        store.setSettings(patch)
        if (settings().defaultMode !== beforeDefault) {
          forEachLiveSession((session) => {
            const after = modeOfSession(session)
            if (beforeModes.get(session.id) === after) return
            bumpRevision(session.id)
            invalidateSessionTree(session.id, 'default-mode-changed')
          })
          store.log({ decision: 'default-mode-changed', reason: settings().defaultMode })
        }
        // A default autonomy change is prompt-only: it must not revoke leases or
        // cancel running tools, so no revision/invalidation happens here.
        if (settings().defaultAutonomy !== beforeAutonomy) {
          store.log({ decision: 'default-autonomy-changed', reason: settings().defaultAutonomy })
        }
        if (settings().defaultReporting !== beforeReporting) {
          store.log({ decision: 'default-reporting-changed', reason: settings().defaultReporting })
        }
        syncHistorySampler()
        store.log({ decision: 'save-settings', reason: 'updated' })
        return okResult(settingsPayload())
      }
      case 'diagnostics': {
        const limit = Number.isFinite(request.limit) ? Math.max(1, Math.min(200, Math.round(request.limit))) : 30
        return okResult({
          log: store.getLog(limit),
          probe: { running: probe.running, lastSampleAt: cachedActivity?.at ?? null, history: history.stats() },
          state: store.stats(),
        })
      }
      case 'clear-log':
        store.clearLog()
        return okResult({ cleared: true })
      default:
        return failResult('not-found', `unknown endpoint ${JSON.stringify(endpoint)}`)
    }
  }

  function settingsPayload() {
    const value = settings()
    return {
      defaultMode: value.defaultMode,
      defaultAutonomy: value.defaultAutonomy,
      defaultReporting: value.defaultReporting,
      idleThresholdSec: value.idleThresholdSec,
      activityWindowSec: value.activityWindowSec,
      protectGames: value.protectGames,
      protectVideo: value.protectVideo,
      protectMeetings: value.protectMeetings,
      protectPresentations: value.protectPresentations,
      protectedApps: value.protectedApps,
      leaseMs: value.leaseMs,
      singleForegroundLease: value.singleForegroundLease,
      settingsVersion: value.settingsVersion,
      modes: MODE_IDS.map((id) => ({ id, zh: MODES[id].zh, en: MODES[id].en, summary: MODES[id].summaryZh })),
      autonomies: AUTONOMY_IDS.map((id) => ({ id, zh: AUTONOMY_MODES[id].zh, en: AUTONOMY_MODES[id].en, summary: AUTONOMY_MODES[id].summaryZh })),
      reportings: REPORT_IDS.map((id) => ({ id, zh: REPORT_MODES[id].zh, en: REPORT_MODES[id].en, summary: REPORT_MODES[id].summaryZh })),
    }
  }

  function endpointOf(url) {
    if (typeof url !== 'string') return undefined
    const pathname = url.split('?')[0] ?? ''
    const prefix = `${RPC_CHANNEL}/`
    if (!pathname.startsWith(prefix)) return undefined
    const endpoint = pathname.slice(prefix.length)
    return /^[A-Za-z0-9_$.-]+$/u.test(endpoint) ? endpoint : undefined
  }

  /* ---------------------------------------------------------------- */
  /* Helpers                                                           */
  /* ---------------------------------------------------------------- */

  function adviceFor(mode, level, hasGrant) {
    if (mode === 'casual') return '随意模式：保持 DSH 原生行为，不额外限制工具。'
    if (mode === 'force-background') return '强制后台：不要发起前台操作；无法后台完成的部分跳过并在交付时说明。'
    if (mode === 'foreground') return '前台模式：需要时可使用前台，不需要时仍用后台。'
    if (mode === 'background-first') return '后台优先：确需前台时必须先取得本次许可。'
    if (hasGrant) return '本次任务已获前台许可；自动许可会随持续活动撤销，用户明确许可在任务内保持。'
    if (level === 'idle') return '用户空闲，可以直接使用前台。'
    if (level === 'light') return '用户只有轻度活动（偶尔移动鼠标、查看 DSH 输出），可以直接使用前台。'
    if (level === 'active' || level === 'high') return '用户正在持续使用电脑，先重新评估后台替代方案；确实无法替代时工具会自动询问用户。'
    return '无法确定用户状态，按保守方式处理；先评估后台替代方案，必要时工具会询问用户。'
  }

  function warmUp() {
    if (typeof process === 'undefined' || process.platform !== 'win32') return
    if (process.env.DSH_EXECUTION_MODE_NO_WARM === '1') return
    if (!samplesActivity(settings().defaultMode)) return
    try {
      probe.warm()
    } catch {
      // Warming is an optimization only.
    }
  }
}

/* ------------------------------------------------------------------ */
/* Envelope / HTTP helpers                                             */
/* ------------------------------------------------------------------ */

function isLoopbackRequest(request) {
  const address = request?.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

/**
 * Reject cross-site browser requests. A request without Origin is a non-browser
 * client (curl, tests) and stays allowed on loopback; a browser request must be
 * same-origin with the Host header so another local page cannot change another
 * session's modes.
 */
function isTrustedOrigin(request) {
  const origin = request?.headers?.origin
  if (typeof origin !== 'string' || origin.length === 0) return true
  const host = request?.headers?.host
  if (typeof host !== 'string' || host.length === 0) return false
  try {
    return new URL(origin).host === host
  } catch {
    return false
  }
}

function okResult(value) {
  return { ok: true, value }
}

function failResult(code, message) {
  return { ok: false, error: { code, message, details: {} } }
}

function parseEnvelope(value) {
  if (!isRecord(value) || value.type !== 'client-request') return undefined
  if (typeof value.rpcId !== 'string' || value.rpcId.length === 0) return undefined
  if (typeof value.method !== 'string' || value.method.length === 0) return undefined
  return { rpcId: value.rpcId, method: value.method, payload: value.payload }
}

function envelopeOf(rpcId, result) {
  return JSON.stringify({ type: 'server-response', rpcId, result })
}

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    const decoder = new TextDecoder()
    let bytes = 0
    request.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > MAX_REQUEST_BYTES) {
        reject(new Error('body too large'))
        return
      }
      chunks.push(decoder.decode(chunk, { stream: true }))
    })
    request.on('end', () => {
      try {
        chunks.push(decoder.decode())
        resolve(JSON.parse(chunks.join('')))
      } catch (error) {
        reject(error instanceof Error ? error : new Error('body is not JSON'))
      }
    })
    request.on('error', (error) => {
      reject(error instanceof Error ? error : new Error('request stream failed'))
    })
  })
}

function shortId(id) {
  return typeof id === 'string' ? id.slice(0, 8) : ''
}

/** Truncate unexpected error text before it reaches the diagnostics ring. */
function safeError(error) {
  return String(error?.message ?? error).replace(/\s+/gu, ' ').slice(0, 160)
}
