/**
 * dsh-execution-mode — Host half (v0.3.0).
 *
 * Per-session execution mode, a five-level activity model with a 10-second
 * input-frequency window, four-way parameter-based tool-risk classification,
 * single-call explicit approval, live parent-mode propagation, a
 * foreground mutex, and a local Host RPC for the composer selector and the
 * settings page.
 *
 * Deliberately dependency free: only Node builtins and this package's own
 * modules are imported, so a locally linked bundle loads without resolving
 * `@deepseek-ai/*` from the workspace.
 */

import { createHash } from 'node:crypto'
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
  isProtectedScene,
  normalizeAutonomy,
  reportingSummary,
  samplesActivity,
} from './lib/policy.js'
import { createStore } from './lib/store.js'
import { createWincuProbe } from './lib/wincu.js'
import {
  createActivityHistory,
  createActivityProbe,
  createInputTracker,
  effectiveIdle,
  endAgentInput,
  markAgentInput,
} from './lib/activity.js'
import { createToolRegistry } from './lib/registry.js'
import { coordinateNativeGuidance, guidanceDiagnostics } from './lib/guidance.js'
import { FOREGROUND_COORDINATION, browserLaneAdapter, copyleeAdapter, wcuAdapter } from './lib/adapters.js'
import { createBroker } from './lib/broker.js'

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
  const wincu = createWincuProbe()
  const broker = createBroker({ leaseMs: store.settings.leaseMs })
  let toolRegistry = createToolRegistry()
  const tracker = createInputTracker()
  const history = createActivityHistory({
    windowMs: (store.settings.activityWindowSec ?? 10) * 1000,
    maxSamples: 24,
  })

  /** sessionId -> { expiresAt, mode, kind, reason, monitor, expiry } */
  const leases = new Map()
  /** A global decision/dispatch mutex so two sessions never enter a foreground decision together. */
  let mutexHolder = null
  /** Sessions with an in-flight foreground call. */
  const busySessions = new Set()
  /** callId -> { sessionId, mode, kind, abortable, risk, evidence } */
  const pendingCalls = new Map()
  /** rootSessionId -> { decision:'background'|'skip', reason, at } for the current task. */
  const taskDenials = new Map()
  /** callId -> { sessionId, rootId, tool, at, timer } — permission about to dispatch. */
  const foregroundReservations = new Map()
  /** sessionId -> { callId, since } — real foreground resource in use right now. */
  const foregroundOccupancy = new Map()
  /** How long a granted call may wait before dispatch; an unused grant is explained, not leaked. */
  const RESERVATION_TTL_MS = 15000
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
  /* Task denial, foreground reservation and occupancy                  */
  /* ---------------------------------------------------------------- */

  /** Follow delegation parents so a subagent shares the root task's denial. */
  function rootSessionId(sessionId, depth = 0) {
    if (typeof sessionId !== 'string' || sessionId.length === 0 || depth > 8) return sessionId
    const session = sessionsService()?.get(sessionId)
    if (!session || !isSubagentSession(session)) return sessionId
    const parentId = session?.header?.parentSession
    if (typeof parentId !== 'string' || parentId.length === 0) return sessionId
    return rootSessionId(parentId, depth + 1)
  }

  function taskDenialFor(sessionId) {
    return taskDenials.get(rootSessionId(sessionId)) ?? null
  }

  function setTaskDenial(sessionId, decision, reason) {
    const rootId = rootSessionId(sessionId)
    if (typeof rootId !== 'string' || rootId.length === 0) return
    taskDenials.set(rootId, { decision, reason, at: Date.now() })
    store.log({ decision: `task-denial:${decision}`, session: shortId(sessionId), reason })
  }

  function clearTaskDenial(sessionId) {
    const rootId = rootSessionId(sessionId)
    if (taskDenials.delete(rootId)) {
      store.log({ decision: 'task-denial-cleared', session: shortId(sessionId), reason: 'new-task-or-mode-switch' })
    }
  }

  function releaseReservation(callId, reason, detail = '') {
    const reservation = foregroundReservations.get(callId)
    if (!reservation) return
    foregroundReservations.delete(callId)
    if (reservation.timer !== null) clearTimeout(reservation.timer)
    if (reason === 'not-dispatched') {
      store.log({
        decision: 'allowed-not-dispatched', session: shortId(reservation.sessionId),
        tool: reservation.tool, call: callId, reason: detail || 'reservation-expired',
      })
    }
  }

  function releaseReservationsForSession(sessionId, reason) {
    for (const [callId, reservation] of [...foregroundReservations]) {
      if (reservation.sessionId === sessionId) releaseReservation(callId, 'not-dispatched', reason)
    }
  }

  /** A reservation or an actual dispatch from another session blocks the foreground. */
  function occupiedByOther(sessionId) {
    if (!settings().singleForegroundLease) return null
    for (const [id, occupancy] of foregroundOccupancy) {
      if (id !== sessionId) return occupancy
    }
    for (const [, reservation] of foregroundReservations) {
      if (reservation.sessionId !== sessionId) return reservation
    }
    return null
  }

  async function waitForForegroundFree(sessionId, timeoutMs) {
    const deadline = Date.now() + Math.max(0, timeoutMs)
    while (occupiedByOther(sessionId)) {
      if (Date.now() > deadline) return false
      await sleep(80)
    }
    return true
  }

  function reserveForeground(exec, sessionId, rootId, cls, mode) {
    releaseReservation(exec.callId, 'replace')
    const timer = setTimeout(() => releaseReservation(exec.callId, 'not-dispatched'), RESERVATION_TTL_MS)
    if (typeof timer.unref === 'function') timer.unref()
    foregroundReservations.set(exec.callId, {
      sessionId, rootId, tool: exec.name, mode, risk: cls?.risk ?? 'foreground',
      at: Date.now(), timer,
    })
  }

  function beginOccupancy(exec, pending) {
    // Clear the reservation timer before taking the real resource lock; an
    // un-cleared timer would log a false allowed-not-dispatched later.
    releaseReservation(exec.callId, 'dispatched')
    foregroundOccupancy.set(pending.sessionId, { callId: exec.callId, since: Date.now() })
  }

  function endOccupancy(sessionId, callId) {
    const current = foregroundOccupancy.get(sessionId)
    if (current && current.callId === callId) foregroundOccupancy.delete(sessionId)
  }

  function clearOccupancy(sessionId) {
    foregroundOccupancy.delete(sessionId)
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
    broker.revokeRoot(rootSessionId(sessionId), reason)
    abortPendingAsks(sessionId)
    clearTaskDenial(sessionId)
    releaseReservationsForSession(sessionId, reason)
    clearOccupancy(sessionId)
    forEachLiveSession((session) => {
      if (session.id === sessionId) return
      if (!isDescendantOf(session, sessionId)) return
      abortForeground(session.id, reason)
      revokeLease(session.id, reason)
      abortPendingAsks(session.id)
      clearTaskDenial(session.id)
      releaseReservationsForSession(session.id, reason)
      clearOccupancy(session.id)
      noteSmartSession(session.id, modeOfSession(session))
    })
  }

  /* ---------------------------------------------------------------- */
  /* Activity                                                          */
  /* ---------------------------------------------------------------- */

  async function activityNow({ fresh = false, sessionId = null } = {}) {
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
    const idle = effectiveIdle(sample, tracker, Date.now(), sessionId ?? 'global')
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
    if (activity.protected === true) value.protected = true
    if (activity.sceneConfidence) value.sceneConfidence = activity.sceneConfidence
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

  function hasReservation(sessionId) {
    for (const [, reservation] of foregroundReservations) {
      if (reservation.sessionId === sessionId) return true
    }
    return false
  }

  function activeLease(sessionId) {
    const lease = leases.get(sessionId)
    if (!lease) return null
    if (lease.expiresAt <= Date.now()) {
      // Never cancel a foreground action that is already executing because its
      // authorization window elapsed; extend it until the action completes.
      if (foregroundOccupancy.has(sessionId) || hasReservation(sessionId)) {
        lease.expiresAt = Date.now() + settings().leaseMs
        scheduleLeaseExpiry(sessionId, lease)
        store.log({ decision: 'lease-extended-running', session: shortId(sessionId), reason: 'occupied' })
      } else {
        revokeLease(sessionId, 'expired')
        return null
      }
    }
    if (lease.revision !== revisionForSessionId(sessionId)) {
      revokeLease(sessionId, 'mode-changed')
      return null
    }
    return lease
  }

  /** True only while another session actually holds the foreground resource. */
  function leaseHeldByOther(sessionId) {
    return occupiedByOther(sessionId) !== null
  }

  function scheduleLeaseExpiry(sessionId, lease) {
    if (lease.expiry !== null) clearTimeout(lease.expiry)
    const delay = Math.max(0, lease.expiresAt - Date.now())
    lease.expiry = setTimeout(() => {
      if (leases.get(sessionId) === lease) activeLease(sessionId)
    }, delay)
    if (typeof lease.expiry.unref === 'function') lease.expiry.unref()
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
      rootId: rootSessionId(sessionId),
      monitor: null,
      expiry: null,
    }
    leases.set(sessionId, lease)
    scheduleLeaseExpiry(sessionId, lease)
    if (kind === 'auto' && mode === 'smart') startActivityMonitor(sessionId)
  }

  function revokeLease(sessionId, reason) {
    const lease = leases.get(sessionId)
    if (!lease) return
    if (reason === 'expired' && (foregroundOccupancy.has(sessionId) || hasReservation(sessionId))) {
      lease.expiresAt = Date.now() + settings().leaseMs
      scheduleLeaseExpiry(sessionId, lease)
      return
    }
    leases.delete(sessionId)
    if (lease.monitor !== null) clearInterval(lease.monitor)
    if (lease.expiry !== null) clearTimeout(lease.expiry)
    abortForeground(sessionId, reason ?? 'lease-revoked')
    if (reason && reason !== 'regrant' && reason !== 'expired') {
      store.log({ decision: 'revoke', session: shortId(sessionId), reason })
    }
  }

  function startActivityMonitor(sessionId) {
    const interval = Math.max(500, settings().monitorIntervalMs)
    const lease = leases.get(sessionId)
    if (!lease) return
    const timer = setInterval(async () => {
      const current = leases.get(sessionId)
      if (!current || current.kind !== 'auto') return
      let activity
      try {
        activity = (await activityNow({ fresh: true, sessionId })).activity
      } catch {
        return
      }
      if (activity.level === 'unknown') {
        store.log({ decision: 'activity-unknown', session: shortId(sessionId), reason: 'monitor' })
        return
      }
      if (activity.protected) {
        store.log({
          decision: 'auto-lease-revoked', session: shortId(sessionId),
          activity: activity.level, scene: activity.scene ?? '', reason: 'protected-scene',
        })
        abortForeground(sessionId, `protected-scene:${activity.scene}`)
        revokeLease(sessionId, 'protected-scene')
        return
      }
      if (settings().smartNormalPolicy === 'protect' && (activity.level === 'active' || activity.level === 'high')) {
        store.log({
          decision: 'auto-lease-revoked', session: shortId(sessionId),
          activity: activity.level, reason: 'normal-activity-protect',
        })
        abortForeground(sessionId, 'normal-activity-protect')
        revokeLease(sessionId, 'normal-activity-protect')
      }
      // Normal light/active input no longer revokes: the scene decides.
    }, interval)
    if (typeof timer.unref === 'function') timer.unref()
    lease.monitor = timer
  }

  async function ensureNotBusy(sessionId, timeoutMs) {
    const deadline = Date.now() + timeoutMs
    while (foregroundOccupancy.has(sessionId) || hasReservation(sessionId) || busySessions.has(sessionId)) {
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

  const SCENE_LABELS = { game: '游戏', video: '视频', meeting: '会议/通话', presentation: '演示', share: '屏幕共享', custom: '自定义保护应用', fullscreen: '全屏应用' }

  function sceneLabelOf(activity) {
    if (!activity || !activity.scene) return '无'
    return SCENE_LABELS[activity.scene] ?? activity.scene
  }

  function askForeground(exec, options) {
    const { mode, activity, risk, evidence, expectedRevision, channel, fallback, wincuMode } = options
    const sessionId = exec.agent?.session?.id
    const questions = ctx.get('userQuestions')
    if (typeof questions?.ask !== 'function') {
      return Promise.resolve({
        allowed: false,
        reason: 'unavailable',
        message: '当前没有可用的用户问答界面，按保守策略拒绝前台操作。',
      })
    }
    return serializeAsk(sessionId, async () => {
      const token = typeof expectedRevision === 'string' ? expectedRevision : revisionForSessionId(sessionId)
      const staleAnswer = () => ({
        allowed: false,
        stale: true,
        cancelled: true,
        reason: 'mode-changed',
        message: '执行模式已切换，本次前台确认已失效；请按最新模式重新评估，不要复用旧确认。',
      })
      const cancellationAnswer = () => {
        if (revisionForSessionId(sessionId) !== token) return staleAnswer()
        if (!controller.signal.aborted) return null
        const raw = controller.signal.reason?.message
        const reason = typeof raw === 'string' && /^[a-z0-9:_-]{1,80}$/iu.test(raw) ? raw : 'caller-cancelled'
        return { allowed: false, cancelled: true, reason, message: '本次前台确认已取消；没有派发该工具调用。' }
      }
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
      try {
        const beforeAskCancel = cancellationAnswer()
        if (beforeAskCancel) return beforeAskCancel
        const lines = [
          '会话：' + shortId(sessionId),
          '工具：' + describeToolCall(exec.name, exec.arguments),
          '判断：已确认该调用会占用真实前台',
          '分类依据：' + (evidence || 'explicit-foreground-route'),
          '执行通道：' + (channel || 'desktop') + '；前台回退：' + (fallback === 'possible' ? '可能自动回退前台' : '明确不会自动回退') + '；Yu-tao-Li 工作方式：' + (wincuMode || 'unknown'),
          '确认来源：Execution Mode（网页/API 授权与本机前台占用仍独立生效）',
          '后台替代：未提供；拒绝时将改用严格后台方案或跳过。',
          '当前前台：' + (activity?.process || '未知') + '；场景：' + sceneLabelOf(activity) + '；依据：' + (activity?.evidence || '无'),
          '许可范围：可授权本任务有限前台许可（限当前模式版本、相关工具与合理时限），或仅授权当前这一次调用；不会扩散到其他任务。',
        ]
        let answer
        try {
          answer = await questions.ask({
            questions: [{
              id: 'execution-mode-foreground',
              header: '前台操作确认',
              question: '执行模式「' + MODES[mode].zh + '」的这一次工具调用会占用真实前台。\n' + lines.join('\n') + '\n是否允许当前这一次调用？',
              options: [
                { label: '允许本任务使用前台', description: '限本任务、当前模式版本与相关工具；到期、任务结束或切换模式即失效。' },
                { label: '仅允许此次操作', description: '只覆盖当前这一次工具调用；后续调用须独立判断。' },
                { label: '继续后台尝试', description: '记录本任务的拒绝；后续前台调用不再弹窗，改用后台方案。' },
                { label: '跳过该部分操作', description: '记录跳过决定；不重复尝试相同操作，并在最终交付时说明。' },
              ],
              multiSelect: false,
            }],
            ...exec.agent !== undefined ? { agent: exec.agent } : {},
            signal: controller.signal,
          })
        } catch (error) {
          const caughtCancel = cancellationAnswer()
          if (caughtCancel) return caughtCancel
          return {
            allowed: false,
            reason: 'error',
            message: '前台确认失败：' + (error instanceof Error ? error.message : String(error)) + '；按保守策略拒绝。',
          }
        }
        const afterAskCancel = cancellationAnswer()
        if (afterAskCancel) return afterAskCancel
        const selected = answer?.answers?.[0]?.selected ?? []
        const choice = typeof selected[0] === 'string' ? selected[0] : ''
        if (choice.startsWith('允许本任务')) return { allowed: true, task: true, choice }
        if (choice.startsWith('仅允许')) return { allowed: true, choice }
        if (choice.startsWith('继续')) return { allowed: false, choice, decision: 'background', message: '用户要求继续后台尝试；本任务内不再申请前台。' }
        if (choice.startsWith('跳过')) return { allowed: false, choice, decision: 'skip', message: '用户要求跳过该部分操作；本任务内不再尝试相同操作。' }
        return { allowed: false, choice, decision: 'background', message: '用户未选择允许；按保守策略拒绝前台操作。' }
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

  function taskDenialMessage(denial) {
    if (denial?.decision === 'skip') {
      return '用户已要求本任务跳过该部分操作；不要重复尝试相同操作，也不要换工具、参数或子 Agent 绕过。请继续其他可推进的工作，并在最终交付说明跳过原因。'
    }
    return '用户已要求本任务继续后台尝试；不要再次申请前台。请使用后台替代方案；无法后台完成的部分跳过并说明。'
  }

  function denyDecision(mode, cls, activity, decision) {
    const reason = decision.reason ?? 'denied'
    let message
    if (reason.startsWith('protected-scene:')) {
      message = '检测到受保护场景（' + sceneLabelOf(activity) + '）：智能模式默认静默保护，不弹窗打扰。请改用后台方案；无法后台完成的部分跳过并说明。'
    } else if (reason === 'unknown-risk-verify') {
      message = '无法确认该工具是否占用前台（' + (cls?.evidence ?? 'unknown') + '）。请先核实执行通道并寻找后台替代；确认需要前台后再申请，不要重复询问用户。'
    } else if (reason === 'detection-unavailable') {
      message = '无法读取当前用户活动或场景（检测失败）。请先尝试后台替代；无法确认时跳过非关键操作，不要默认弹窗阻塞任务。'
    } else if (reason === 'normal-activity-protect') {
      message = '普通软件持续活跃且设置为保护；请优先使用后台方案，避免打断用户。'
    } else if (reason === 'lease-busy') {
      message = '另一个受管会话正在使用真实前台；请稍后重试或改用后台方案。'
    } else {
      message = '前台操作被拒绝（' + reason + '）。请改用后台方案或跳过并说明。'
    }
    return denyResult(mode, cls, activity, message, reason)
  }

  async function evaluateForeground(exec, mode, cls, purpose, context = {}) {
    const sessionId = exec.agent?.session?.id
    const rootId = rootSessionId(sessionId)
    if (mode === 'force-background') {
      store.log({ decision: 'denied', session: shortId(sessionId), tool: exec.name, call: exec.callId, risk: cls.risk, evidence: cls.evidence, channel: cls.channel ?? '', fallback: cls.fallback ?? '', wincu: wincu.info().workMode, reason: 'force-background', purpose, source: 'execution-mode' })
      const why = cls.risk === 'unknown'
        ? '无法确认 ' + exec.name + ' 是否占用前台（' + cls.evidence + '）'
        : '拒绝可能占用前台的 ' + exec.name + '（' + cls.evidence + '）'
      return denyResult(mode, cls, null, '执行模式=强制后台：' + why + '。请改用后台替代方案；若无法后台完成，跳过这一步并在最终交付中说明。', 'force-background')
    }
    const denial = taskDenials.get(rootId)
    if (denial) {
      store.log({ decision: 'denied', session: shortId(sessionId), tool: exec.name, call: exec.callId, risk: cls.risk, evidence: cls.evidence, channel: cls.channel ?? '', fallback: cls.fallback ?? '', wincu: wincu.info().workMode, reason: 'task-denied', purpose, source: 'execution-mode' })
      return denyResult(mode, cls, null, taskDenialMessage(denial), 'task-denied')
    }

    const initialRevision = revisionForSessionId(sessionId)
    let activity = null
    if (samplesActivity(mode)) activity = (await activityNow({ fresh: true, sessionId })).activity
    const level = activity?.level ?? 'unknown'
    const scene = activity?.scene ?? null
    const protectedNow = activity?.protected === true
    if (!protectedNow && broker.hasTaskGrant({ rootId, tool: exec.name, mode, revision: initialRevision })) {
      store.log({ decision: 'allow', session: shortId(sessionId), tool: exec.name, risk: cls.risk, evidence: cls.evidence, grant: 'task', reason: 'task-grant', purpose, source: 'execution-mode' })
      return allowResult(exec, mode, cls, activity, 'task', purpose, 'task-grant')
    }

    const staleDeny = () => ({
      ...denyResult(mode, cls, activity, '执行模式已切换，本次排队的前台操作已取消；请按最新模式重新评估，旧确认不会重新授予权限。', 'mode-changed'),
      cancelled: true,
    })

    const lease = activeLease(sessionId)

    // Wait for another session outside the decision mutex; never hold the mutex
    // while a foreground action or a user answer is pending.
    if (occupiedByOther(sessionId)) {
      const free = await waitForForegroundFree(sessionId, settings().mutexWaitMs)
      if (!free) {
        return denyResult(mode, cls, activity, '另一个受管会话正在使用真实前台；请稍后重试或改用后台方案。', 'lease-busy')
      }
    }

    const first = await withDecisionMutex(sessionId, async () => {
      if (revisionForSessionId(sessionId) !== initialRevision) return { action: 'stale' }
      const currentDenial = taskDenials.get(rootId)
      if (currentDenial) return { action: 'deny', reason: 'task-denied', denial: currentDenial }
      if (occupiedByOther(sessionId)) return { action: 'deny', reason: 'lease-busy' }
      if (!(await ensureNotBusy(sessionId, 0))) return { action: 'deny', reason: 'busy-same-session' }
      const current = activeLease(sessionId)
      return decideForeground({
        mode,
        level,
        risk: cls.risk,
        scene,
        grant: current?.kind ?? null,
        autonomy: autonomyOfAgent(exec.agent),
        settings: settings(),
        denied: false,
        leaseBlocked: false,
      })
    })
    if (!first) {
      return denyResult(mode, cls, activity, '另一个受管会话正在进入前台执行，请稍后重试或改用后台方案。', 'busy')
    }
    if (first.action === 'stale') return staleDeny()
    if (first.action === 'deny') {
      if (first.reason === 'task-denied') return denyResult(mode, cls, activity, taskDenialMessage(first.denial), 'task-denied')
      if (first.reason === 'busy-same-session') return denyResult(mode, cls, activity, '当前会话已有前台动作正在执行；请等待它结束后再试。', 'busy-same-session')
      store.log({ decision: 'denied', session: shortId(sessionId), tool: exec.name, call: exec.callId, risk: cls.risk, evidence: cls.evidence, channel: cls.channel ?? '', fallback: cls.fallback ?? '', wincu: wincu.info().workMode, reason: first.reason, activity: level, scene: scene ?? '', purpose, source: 'execution-mode' })
      return denyDecision(mode, cls, activity, first)
    }
    if (first.action === 'allow') {
      const applied = await withDecisionMutex(sessionId, async () => {
        if (revisionForSessionId(sessionId) !== initialRevision) return { stale: true }
        if (occupiedByOther(sessionId)) return { busy: true }
        if (first.grant === 'auto' && activeLease(sessionId) === null) {
          grantLease(sessionId, mode, 'auto', first.reason)
        }
        return {
          result: allowResult(exec, mode, cls, activity, first.grant ?? activeLease(sessionId)?.kind ?? null, purpose, first.reason),
        }
      })
      if (!applied) return denyResult(mode, cls, activity, '另一个受管会话正在进入前台执行，请稍后重试或改用后台方案。', 'busy')
      if (applied.stale) return staleDeny()
      if (applied.busy) return denyResult(mode, cls, activity, '另一个受管会话正在使用真实前台；请稍后重试或改用后台方案。', 'lease-busy')
      return applied.result
    }

    const answer = await askForeground(exec, {
      mode,
      activity,
      risk: cls.risk,
      evidence: cls.evidence,
      expectedRevision: initialRevision,
      channel: cls.channel,
      fallback: cls.fallback,
      wincuMode: wincu.info().workMode,
    })
    if (answer.stale) {
      store.log({ decision: 'stale-confirmation', session: shortId(sessionId), tool: exec.name, risk: cls.risk, reason: answer.reason ?? 'mode-changed', purpose })
      return staleDeny()
    }
    if (answer.cancelled) {
      store.log({ decision: 'confirmation-cancelled', session: shortId(sessionId), tool: exec.name, risk: cls.risk, reason: answer.reason ?? 'caller-cancelled', purpose })
      return { ...denyResult(mode, cls, activity, answer.message ?? '本次前台确认已取消；没有派发该工具调用。', answer.reason ?? 'caller-cancelled'), cancelled: true }
    }
    if (answer.missingReason) {
      store.log({ decision: 'missing-reason', session: shortId(sessionId), tool: exec.name, purpose })
      return denyResult(mode, cls, activity, answer.message, 'missing-reason')
    }
    if (answer.allowed) {
      const applied = await withDecisionMutex(sessionId, async () => {
        if (revisionForSessionId(sessionId) !== initialRevision) return { stale: true }
        if (occupiedByOther(sessionId)) return { busy: true }
        if (answer.task) {
          const taskId = `${rootId}:${initialRevision}`
          broker.grantTask({ taskId, rootId, mode, tools: [exec.name], revision: initialRevision })
        }
        return {
          result: allowResult(
            exec, mode, cls, activity,
            answer.task ? 'task' : 'explicit-once', purpose, first.reason,
            answer.task ? 'user-task-grant' : 'user-allowed',
          ),
        }
      })
      if (!applied) return denyResult(mode, cls, activity, '另一个受管会话正在进入前台执行，请稍后重试或改用后台方案。', 'busy')
      if (applied.stale) return staleDeny()
      if (applied.busy) return denyResult(mode, cls, activity, '另一个受管会话正在使用真实前台；请稍后重试或改用后台方案。', 'lease-busy')
      return applied.result
    }

    const decision = answer.decision === 'skip' ? 'skip' : 'background'
    setTaskDenial(sessionId, decision, answer.choice || answer.reason || 'declined')
    store.log({
      decision: 'user-denied', session: shortId(sessionId), tool: exec.name,
      risk: cls.risk, activity: level, scene: scene ?? '', reason: answer.choice || answer.reason || 'declined', purpose,
    })
    return denyResult(mode, cls, activity, taskDenialMessage({ decision }), 'task-denied')
  }

  function allowResult(exec, mode, cls, activity, grant, purpose, reason, decision = 'allow') {
    const sessionId = exec.agent?.session?.id
    const rootId = rootSessionId(sessionId)
    pendingCalls.set(exec.callId, {
      sessionId,
      rootId,
      mode,
      kind: grant,
      // Every foreground call gets a cooperative abort signal and a revision
      // tag; a later mode switch can cancel it and stale dispatch is aborted.
      abortable: true,
      revision: revisionForSessionId(sessionId),
      risk: cls.risk,
      evidence: cls.evidence,
      channel: cls.channel ?? '',
      fallback: cls.fallback ?? '',
      wincuMode: wincu.info().workMode,
      scene: activity?.scene ?? null,
      level: activity?.level ?? null,
      purpose,
      dispatchStarted: false,
      abortReason: null,
    })
    if (typeof sessionId === 'string') reserveForeground(exec, sessionId, rootId, cls, mode)
    store.log({
      decision, session: shortId(sessionId), tool: exec.name, call: exec.callId,
      risk: cls.risk, evidence: cls.evidence, channel: cls.channel ?? '', fallback: cls.fallback ?? '',
      wincu: wincu.info().workMode, grant: grant ?? '',
      activity: activity?.level ?? null, scene: activity?.scene ?? '',
      reason, purpose,
    })
    return { allow: true, mode, cls, activity }
  }

  function denyResult(mode, cls, activity, message, detail = 'denied') {
    return {
      allow: false,
      mode,
      cls,
      activity,
      denial: {
        reason: message,
        info: { name: 'ExecutionModeBlocked', code: DENY_CODE, reason: detail },
      },
    }
  }

  function adapterFor(name, args, info) {
    const n = String(name ?? '')
    if (n.startsWith('mcp__wincu__') || n.startsWith('wincu__')) return wcuAdapter(n.replace(/^(?:mcp__wincu__|wincu__)/u, ''), args, { wincu: info })
    if (/^(?:computer|computer_batch|app_|open_application|windows$|ui_elements$|clipboard$|request_access$)/u.test(n)) {
      return copyleeAdapter(n, args, { copylee: { workMode: 'quiet' } })
    }
    const lane = browserLaneAdapter(n)
    return lane.lane === 'unknown' ? null : { plugin: lane.lane, channel: lane.lane, foreground: lane.foreground, automaticFallback: false, evidence: lane.evidence }
  }

  async function gate(exec, purpose = 'dispatch') {
    const mode = modeOfAgent(exec.agent)
    if (mode === 'casual') return { allow: true, mode, cls: null, activity: null }
    const info = wincu.info()
    const adapter = adapterFor(exec.name, exec.arguments, info)
    const cls = classifyToolCall(exec.name, exec.arguments, { wincu: info })
    if (cls.risk === 'background') {
      // Keep the ring useful: log GUI-family background reads, not every read.
      if (cls.evidence !== 'not-gui' && cls.evidence !== 'mcp:api-no-desktop-params') {
        store.log({ decision: 'background', session: shortId(exec.agent?.session?.id), tool: exec.name, risk: cls.risk, evidence: cls.evidence, channel: cls.channel ?? '', fallback: cls.fallback ?? '', adapter: adapter?.plugin ?? '', adapterChannel: adapter?.channel ?? '', wincu: info.workMode, purpose, source: 'execution-mode' })
      }
      return { allow: true, mode, cls, activity: null }
    }
    if (cls.risk === 'conditional' || cls.risk === 'unknown') {
      const detail = cls.risk === 'conditional' ? 'conditional-risk-blocked' : 'unknown-risk-verify'
      const message = cls.risk === 'conditional'
        ? `该工具调用可能自动回退到前台（${cls.evidence}），已在派发前阻止且不会弹出前台授权窗。请改用严格后台参数或核实调用 schema。`
        : `无法确认该工具的目标 schema 或执行通道（${cls.evidence}），已在派发前阻止且不会弹出前台授权窗。请先核实 schema 或改用明确的后台通道。`
      store.log({ decision: 'risk-blocked', session: shortId(exec.agent?.session?.id), tool: exec.name, call: exec.callId, risk: cls.risk, evidence: cls.evidence, channel: cls.channel ?? '', fallback: cls.fallback ?? '', adapter: adapter?.plugin ?? '', adapterChannel: adapter?.channel ?? '', automaticFallback: adapter?.automaticFallback === true, wincu: info.workMode, reason: detail, purpose, source: 'execution-mode' })
      return denyResult(mode, cls, null, message, detail)
    }
    if (cls.risk !== 'foreground') {
      store.log({ decision: 'risk-blocked', session: shortId(exec.agent?.session?.id), tool: exec.name, call: exec.callId, risk: 'unknown', evidence: cls.evidence, reason: 'unrecognized-risk-class', purpose, source: 'execution-mode' })
      return denyResult(mode, cls, null, '无法确认该工具风险分类，按保守策略拒绝且不弹出授权窗。', 'unknown-risk-verify')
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
    text: (context) => buildPrompt(modeOfSession(assembleSession(context)), {
      guidanceMode: settings().guidanceMode,
      catalogue: toolRegistry.summary(),
    }),
  })

  // 1b. Official scoped waterfall: keep native sections intact, coordinate only
  // one verified global-preference sentence for installed WCU 0.6.x. Reversible
  // by strategy and by plugin unload; never touches tool declarations.
  ctx.on('system-prompt/assemble', async (assembly, context, next) => {
    const result = typeof next === 'function' ? await next() : assembly
    if (settings().guidanceMode === 'native' || !result || !Array.isArray(result.sections)) return result
    const nextAssembly = coordinateNativeGuidance(result, { mode: settings().guidanceMode, wincu: wincu.info() })
    if (nextAssembly.coordinated.length > 0) {
      store.log({ decision: 'guidance-coordinated', mode: settings().guidanceMode, sections: nextAssembly.coordinated.map((entry) => entry.section).join(','), version: wincu.info().version ?? '' })
    }
    return nextAssembly.assembly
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
      if (result.cancelled) return { kind: 'cancel' }
      return { kind: 'deny', reason: result.denial.reason, info: result.denial.info }
    } catch (error) {
      if (exec.signal?.aborted) return { kind: 'cancel' }
      const mode = modeOfAgent(exec.agent)
      store.log({ decision: 'gate-error', mode, session: shortId(exec.agent?.session?.id), tool: exec.name, reason: safeError(error) })
      if (mode === 'force-background') {
        return {
          kind: 'deny',
          reason: '执行模式=强制后台：风险评估失败，按保守策略拒绝该调用。请改用明确的非 GUI 方案。',
          info: { name: 'ExecutionModeBlocked', code: DENY_CODE },
        }
      }
      if (mode === 'smart') {
        return {
          kind: 'deny',
          reason: '智能模式：无法确认该调用的前台风险（分类失败）。已在派发前阻止且不会弹窗；请核实工具 schema 并寻找后台替代。',
          info: { name: 'ExecutionModeBlocked', code: DENY_CODE, reason: 'risk-classification-failed' },
        }
      }
      return {
        kind: 'deny',
        reason: '无法确认该调用的前台风险（分类失败）。已在派发前阻止且不会弹窗；请核实工具 schema 并改用明确后台通道。',
        info: { name: 'ExecutionModeBlocked', code: DENY_CODE, reason: 'risk-classification-failed' },
      }
    }
  })

  // 3. Synchronous guard. It fails closed in force-background.
  ctx.tools.guard((exec) => {
    const mode = modeOfAgent(exec.agent)
    if (mode !== 'force-background') return undefined
    let cls
    try {
      cls = classifyToolCall(exec.name, exec.arguments, { wincu: wincu.info() })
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

  // 4. Around dispatch: revalidate the one-call permit, restore the caller's
  // signal, and let tools/result observe the final normalized Host outcome.
  ctx.on('tools/execute', async (exec, next) => {
    const pending = pendingCalls.get(exec.callId)
    if (!pending) return next()
    if (pending.sessionId) busySessions.add(pending.sessionId)
    let controller = null
    let original = null
    let onAbort = null
    let onControllerAbort = null
    let dispatched = false
    try {
      if (pending.abortable) {
        controller = new AbortController()
        original = exec.signal
        onAbort = () => {
          pending.abortReason ??= 'caller-cancelled'
          if (!controller.signal.aborted) controller.abort(new Error('caller-cancelled'))
        }
        onControllerAbort = () => {
          const reason = controller.signal.reason?.message
          pending.abortReason ??= typeof reason === 'string' && /^[a-z0-9:_-]{1,80}$/iu.test(reason) ? reason : 'aborted'
        }
        controller.signal.addEventListener('abort', onControllerAbort, { once: true })
        if (original?.aborted) onAbort()
        else original?.addEventListener?.('abort', onAbort, { once: true })
        // Install the cancellable signal before rechecks; caller cancellation,
        // mode changes, and task end can stop dispatch while validation runs.
        exec.signal = controller.signal
        const set = foregroundControllers.get(pending.sessionId) ?? new Set()
        set.add(controller)
        foregroundControllers.set(pending.sessionId, set)
        const abortWith = (reason) => {
          pending.abortReason ??= reason
          if (!controller.signal.aborted) controller.abort(new Error(reason))
          store.log({ decision: 'dispatch-blocked', session: shortId(pending.sessionId), tool: exec.name, call: exec.callId, reason, purpose: pending.purpose })
        }
        if (taskDenialFor(pending.sessionId)) abortWith('task-denied')
        if (pending.revision !== revisionForSessionId(pending.sessionId)) abortWith('mode-changed')
        if (occupiedByOther(pending.sessionId)) abortWith('lease-busy')
        if (pending.mode === 'smart' && pending.kind === 'auto' && !controller.signal.aborted) {
          try {
            const fresh = (await activityNow({ fresh: true, sessionId: pending.sessionId })).activity
            if (fresh.protected) abortWith('protected-scene:' + (fresh.scene ?? 'unknown'))
            else if (fresh.level === 'unknown') abortWith('detection-unavailable')
            else if (settings().smartNormalPolicy === 'protect' && (fresh.level === 'active' || fresh.level === 'high')) abortWith('normal-activity-protect')
          } catch {
            // Initial risk and activity checks have already passed; do not claim
            // that the action was dispatched based on an unavailable recheck.
          }
        }
        if (!controller.signal.aborted) {
          if (taskDenialFor(pending.sessionId)) abortWith('task-denied')
          else if (pending.revision !== revisionForSessionId(pending.sessionId)) abortWith('mode-changed')
          else if (occupiedByOther(pending.sessionId)) abortWith('lease-busy')
        }
        if (!controller.signal.aborted) markAgentInput(tracker, cachedActivity?.sample, Date.now(), pending.sessionId)
      }

      if (controller?.signal.aborted) {
        pending.dispatchStarted = false
        store.log({ decision: 'allowed-not-dispatched', session: shortId(pending.sessionId), tool: exec.name, call: exec.callId, reason: pending.abortReason ?? 'cancelled-before-dispatch' })
        return cancelledToolResult(pending.abortReason ?? 'cancelled-before-dispatch')
      }
      if (pending.sessionId) beginOccupancy(exec, pending)
      pending.dispatchStarted = true
      dispatched = true
      store.log({ decision: 'dispatch-started', session: shortId(pending.sessionId), tool: exec.name, call: exec.callId, risk: pending.risk, evidence: pending.evidence, channel: pending.channel ?? '', fallback: pending.fallback ?? '', purpose: pending.purpose })
      return await next()
    } finally {
      endOccupancy(pending.sessionId, exec.callId)
      if (dispatched) releaseReservation(exec.callId, 'dispatched')
      else releaseReservation(exec.callId, 'not-dispatched', pending.abortReason ?? 'cancelled-before-dispatch')
      if (controller !== null) {
        const set = foregroundControllers.get(pending.sessionId)
        if (set) {
          set.delete(controller)
          if (set.size === 0) foregroundControllers.delete(pending.sessionId)
        }
        if (original && onAbort) original.removeEventListener?.('abort', onAbort)
        controller.signal.removeEventListener('abort', onControllerAbort)
        exec.signal = original
        endAgentInput(tracker, pending.sessionId)
      }
      if (pending.sessionId) busySessions.delete(pending.sessionId)
    }
  })

  ctx.on('tools/result', (exec, result) => {
    const pending = pendingCalls.get(exec.callId)
    if (!pending) return
    releaseReservation(exec.callId, 'result')
    endOccupancy(pending.sessionId, exec.callId)
    const resultStatus = result && typeof result.isError === 'boolean' ? (result.isError ? 'error' : 'success') : 'unknown'
    const resultCode = safeResultCode(result)
    const aborted = !pending.dispatchStarted || (resultStatus === 'error' && Boolean(pending.abortReason))
    const decision = aborted ? 'call-aborted' : resultStatus === 'error' ? 'call-failed' : resultStatus === 'success' ? 'call-completed' : 'call-result-unknown'
    store.log({
      decision, session: shortId(pending.sessionId), tool: exec.name, call: exec.callId,
      risk: pending.risk, evidence: pending.evidence, channel: pending.channel ?? '',
      actualChannel: reportedActualChannel(result), fallback: pending.fallback ?? '', wincu: pending.wincuMode ?? '',
      grant: pending.kind ?? '', scene: pending.scene ?? '', activity: pending.level ?? null,
      dispatchStarted: pending.dispatchStarted === true, resultStatus,
      ...(resultCode ? { resultCode } : {}), ...(pending.abortReason ? { abortReason: pending.abortReason } : {}),
      purpose: pending.purpose,
    })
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
      abortForeground(session?.id, 'turn-end')
      revokeLease(session?.id, 'turn-end')
      broker.revokeRoot(rootSessionId(session?.id), 'turn-end')
      abortPendingAsks(session?.id)
      if (session?.id === rootSessionId(session?.id)) clearTaskDenial(session?.id)
      releaseReservationsForSession(session?.id, 'turn-end')
      clearOccupancy(session?.id)
    }
  })

  ctx.on('session/disposed', (session) => {
    abortForeground(session?.id, 'session-disposed')
    revokeLease(session?.id, 'session-disposed')
    broker.revokeRoot(rootSessionId(session?.id), 'session-disposed')
    abortPendingAsks(session?.id)
    clearTaskDenial(session?.id)
    releaseReservationsForSession(session?.id, 'session-disposed')
    clearOccupancy(session?.id)
    askChains.delete(session?.id)
    foregroundControllers.delete(session?.id)
    smartSessions.delete(session?.id)
    revisions.delete(session?.id)
    syncHistorySampler()
  })

  ctx.on('agent/error', ({ agent }) => {
    abortForeground(agent?.session?.id, 'agent-error')
    revokeLease(agent?.session?.id, 'agent-error')
    broker.revokeRoot(rootSessionId(agent?.session?.id), 'agent-error')
    abortPendingAsks(agent?.session?.id)
    clearTaskDenial(agent?.session?.id)
    releaseReservationsForSession(agent?.session?.id, 'agent-error')
    clearOccupancy(agent?.session?.id)
  })

  // 6. The light model-facing status/confirmation tool.
  registerTool()

  // 7. Local RPC for the composer selector and the settings page.
  ctx.inject(['webServer'], (routeCtx) => mountRpc(routeCtx))

  ctx.effect(() => () => {
    for (const id of [...leases.keys()]) revokeLease(id, 'unload')
    for (const callId of [...foregroundReservations.keys()]) releaseReservation(callId, 'unload')
    taskDenials.clear()
    foregroundOccupancy.clear()
    if (historySampler !== null) clearInterval(historySampler)
    historySampler = null
    smartSessions.clear()
    probe.dispose()
    wincu.dispose()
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
            state: { type: 'string', enum: ['granted', 'not-needed'] },
            kind: { type: 'string', enum: ['auto'] },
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
        'Inspect the current session execution mode. action=status returns the mode, the five-level Windows activity (idle/light/active/high/unknown), the 10-second input count and any automatic mode state. '
        + 'Foreground calls are checked at dispatch; approval is single-call or a bounded task grant. Conditional fallback and unknown-schema calls are blocked without a foreground permission prompt. '
        + 'This status tool cannot pre-authorize future work; app/page authorization and DSH safety approvals remain independent.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['status'], description: 'status' },
        },
        required: ['action'],
      },
      output: {
        schema: outputSchema,
        render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }],
      },
      async execute(args, exec) {
        const mode = modeOfAgent(exec.agent)
        const autonomy = autonomyOfAgent(exec.agent)
        const reporting = reportingOfAgent(exec.agent)
        const modeLabel = `${MODES[mode].zh} / ${MODES[mode].en}`
        const autonomyLabel = `${AUTONOMY_MODES[autonomy].zh} / ${AUTONOMY_MODES[autonomy].en}`
        const reportingLabel = `${REPORT_MODES[reporting].zh} / ${REPORT_MODES[reporting].en}`
        const sessionId = exec.agent?.session?.id

        if (args?.action !== 'status') {
          return {
            ok: false, mode, modeLabel, autonomy, autonomyLabel, reporting, reportingLabel,
            permission: { state: 'not-needed' },
            advice: 'Execution Mode 不提供预先申请或复用前台许可。明确前台工具调用会在派发时自动检查；conditional 与 unknown 调用直接阻止且不弹窗。',
          }
        }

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
        const activity = samplesActivity(mode) ? publicActivity((await activityNow({ sessionId })).activity) : null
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
          guidanceMode: settings().guidanceMode,
          sessionId,
          revision: revisionForSessionId(sessionId),
          pending,
          inherited: session ? isSubagentSession(session) : false,
          activity,
          denial: taskDenialFor(sessionId),
          protected: activity?.protected === true,
          wincu: wincu.info(),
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
        // A user mode choice starts a fresh permission context: clear the task's
        // background/skip denial even when the mode id is unchanged.
        clearTaskDenial(sessionId)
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
        history.setWindowMs((settings().activityWindowSec ?? 10) * 1000)
        cachedActivity = null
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
        refreshToolRegistry()
        const limit = Number.isFinite(request.limit) ? Math.max(1, Math.min(200, Math.round(request.limit))) : 30
        return okResult({
          log: store.getLog(limit),
          probe: { running: probe.running, lastSampleAt: cachedActivity?.at ?? null, history: history.stats() },
          wincu: wincu.info(),
          guidance: guidanceDiagnostics({ mode: settings().guidanceMode, registry: toolRegistry, coordination: FOREGROUND_COORDINATION }),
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
      guidanceMode: value.guidanceMode,
      defaultMode: value.defaultMode,
      defaultAutonomy: value.defaultAutonomy,
      defaultReporting: value.defaultReporting,
      idleThresholdSec: value.idleThresholdSec,
      activityWindowSec: value.activityWindowSec,
      protectGames: value.protectGames,
      protectVideo: value.protectVideo,
      protectMeetings: value.protectMeetings,
      protectPresentations: value.protectPresentations,
      protectScreenShare: value.protectScreenShare,
      smartNormalPolicy: value.smartNormalPolicy,
      smartProtectedPolicy: value.smartProtectedPolicy,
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
    if (mode === 'foreground') return '前台模式：明确需要前台的调用可直接执行；conditional 与 unknown 调用仍会被阻止。'
    if (mode === 'background-first') return '后台优先：只有明确前台调用会在派发前询问；可选单次或有限任务许可（绑定模式版本、工具与时限）。'
    if (hasGrant) return '当前模式有自动前台许可；这不代表用户明确许可可复用。conditional 与 unknown 调用仍会被阻止。'
    if (level === 'idle' || level === 'light') return '用户空闲或轻度活动；明确前台调用按受保护场景和策略设置处理，conditional 与 unknown 仍会被阻止。'
    if (level === 'active' || level === 'high') return '用户正在持续使用电脑；明确前台调用按普通活动/受保护场景设置与自主模式处理，必要时先评估后台替代。'
    return '无法确定用户状态；先评估后台替代。conditional 与 unknown 直接阻止且不弹窗。'
  }

  function refreshToolRegistry() {
    try {
      const names = (ctx.tools?.definitions?.() ?? []).map((tool) => tool?.name).filter((name) => typeof name === 'string')
      if (names.length > 0) toolRegistry = createToolRegistry({ toolNames: names })
    } catch {
      // Tool discovery is diagnostic only; keep the static capability catalogue.
    }
  }

  function warmUp() {
    refreshToolRegistry()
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
  return typeof id === 'string' ? createHash('sha256').update(id).digest('hex').slice(0, 12) : ''
}

/** Truncate unexpected error text before it reaches the diagnostics ring. */
function safeError(error) {
  return String(error?.message ?? error).replace(/\s+/gu, ' ').slice(0, 160)
}

function safeResultCode(result) {
  const code = result?.error?.info?.code ?? result?.error?.code
  return typeof code === 'string' && /^[A-Z0-9_.-]{1,64}$/u.test(code) ? code : ''
}

function reportedActualChannel(result) {
  const value = result?.executionMode?.actualChannel
    ?? result?.metadata?.executionMode?.actualChannel
    ?? result?.meta?.executionMode?.actualChannel
  const allowed = new Set(['desktop', 'browser', 'vm', 'hidden', 'app-api', 'app-cli', 'api', 'uia', 'process', 'metadata', 'workflow', 'orchestration'])
  return typeof value === 'string' && allowed.has(value) ? value : 'unreported'
}

function cancelledToolResult(reason) {
  const detail = typeof reason === 'string' && /^[a-z0-9:_-]{1,80}$/iu.test(reason) ? reason : 'cancelled-before-dispatch'
  const message = `Execution Mode cancelled this call before downstream dispatch (${detail}); no tool action was sent.`
  return {
    isError: true,
    error: { message, info: { name: 'ExecutionModeBlocked', code: DENY_CODE, reason: detail } },
    content: [{ type: 'text', text: message }],
  }
}
