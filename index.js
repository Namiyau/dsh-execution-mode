/**
 * dsh-execution-mode v0.4.0 — Host half.
 *
 * Scope: autonomy, reporting, decisions, blockers and delivery. This plugin
 * deliberately does not gate tools, watch desktop activity, or coordinate
 * foreground; other plugins keep their native behavior and permissions.
 */

import { createHash } from 'node:crypto'
import {
  AUTONOMY_IDS,
  AUTONOMY_MODES,
  REPORT_IDS,
  REPORT_MODES,
  IDLE_NOTICE,
  autonomySummary,
  buildAutonomyPrompt,
  buildReportingPrompt,
  normalizeAutonomy,
  normalizeReporting,
  reportingSummary,
} from './lib/policy.js'
import { createStore } from './lib/store.js'
import { chooseOption, classifyError, classifyQuestion, createTrackerRegistry, failureSignature } from './lib/decision.js'
import { createDecisionLedger } from './lib/ledger.js'
import { buildDeliveryReport } from './lib/delivery.js'

export const name = 'dsh-execution-mode'
export const inject = ['tools', 'systemPrompt']

const RPC_CHANNEL = '/dsh-execution-mode'
const MAX_REQUEST_BYTES = 64 * 1024
const LEDGER_TOOL = 'decision_ledger'
const AUTONOMY_SECTION = 'dsh-execution-mode-autonomy'
const REPORTING_SECTION = 'dsh-execution-mode-reporting'
const RETIRED_SECTION = 'dsh-execution-mode'

export function apply(ctx, config = {}) {
  const store = createStore(config)
  const ledger = createDecisionLedger({
    limit: store.settings.ledgerLimit,
    retentionDays: store.settings.ledgerRetentionDays,
    persist: () => store.setLedger(ledger.snapshot()),
  })
  ledger.load(store.ledger)
  const trackers = createTrackerRegistry(() => settings().noProgressRetryLimit)
  /** rootSessionId -> current task id; a turn defines one task. */
  const activeTasks = new Map()
  const evidence = {
    hostLoadedAt: Date.now(),
    clientSeenAt: 0,
    rpcCalls: 0,
    toolRegistered: false,
    toolsResultSeen: 0,
    promptSectionsSeen: {},
    timedQuestionsAvailable: false,
  }
  /** sessionId -> autonomy revision string; subagents compose parent revisions. */
  const revisions = new Map()
  let lastRpcLog = { endpoint: '', at: 0 }

  const settings = () => store.settings
  const sessionsService = () => ctx.get('sessions')

  function assembleSession(context) {
    if (!context || typeof context !== 'object') return undefined
    if (context.session) return context.session
    if (context.agent?.session) return context.agent.session
    if (context.scope?.session) return context.scope.session
    return undefined
  }

  function parentSessionOf(session) {
    const id = typeof session?.header?.parentSession === 'string' ? session.header.parentSession : ''
    return id && id !== session?.id ? sessionsService()?.get(id) : undefined
  }

  function isSubagentSession(session) {
    return typeof session?.header?.parentSession === 'string' && session.header.parentSession !== session.id
  }

  function resolveSession(value) {
    return typeof value === 'string' ? sessionsService()?.get(value) : value
  }

  function autonomyOfSession(value, depth = 0) {
    const session = resolveSession(value)
    if (depth > 12 || !session) return settings().defaultAutonomy
    const override = store.sessionOverride(session.id)
    if (override?.autonomy) return override.autonomy
    if (isSubagentSession(session)) return autonomyOfSession(parentSessionOf(session), depth + 1)
    return settings().defaultAutonomy
  }

  function reportingOfSession(value, depth = 0) {
    const session = resolveSession(value)
    if (depth > 12 || !session) return settings().defaultReporting
    const override = store.sessionOverride(session.id)
    if (override?.reporting) return override.reporting
    if (isSubagentSession(session)) return reportingOfSession(parentSessionOf(session), depth + 1)
    return settings().defaultReporting
  }

  const autonomyOfAgent = (agent) => autonomyOfSession(agent?.session)
  const reportingOfAgent = (agent) => reportingOfSession(agent?.session)

  function rootSessionId(sessionId, depth = 0) {
    if (typeof sessionId !== 'string' || !sessionId || depth > 12) return sessionId || ''
    const session = sessionsService()?.get(sessionId)
    const parent = session?.header?.parentSession
    return typeof parent === 'string' && parent && parent !== sessionId
      ? rootSessionId(parent, depth + 1)
      : sessionId
  }

  function revisionForSessionId(sessionId, depth = 0) {
    if (typeof sessionId !== 'string' || !sessionId || depth > 12) return ''
    const own = revisions.get(sessionId)
    if (own) return own
    const session = sessionsService()?.get(sessionId)
    const parent = session?.header?.parentSession
    return typeof parent === 'string' && parent && parent !== sessionId
      ? revisionForSessionId(parent, depth + 1)
      : ''
  }

  function bumpRevision(sessionId) {
    if (typeof sessionId !== 'string' || !sessionId) return
    revisions.set(sessionId, createHash('sha256').update(`${sessionId}:${Date.now()}:${Math.random()}`).digest('hex').slice(0, 12))
  }

  function beginTask(sessionId) {
    const root = rootSessionId(sessionId)
    if (!root) return ''
    const previous = activeTasks.get(root)
    if (previous) return previous
    const id = `${root}:turn:${createHash('sha256').update(`${root}:${Date.now()}:${Math.random()}`).digest('hex').slice(0, 8)}`
    activeTasks.set(root, id)
    store.setTask({ id, rootId: root, sessionId, status: 'active', startedAt: Date.now(), endedAt: null })
    return id
  }

  function taskIdFor(sessionId) {
    const root = rootSessionId(sessionId)
    return activeTasks.get(root) ?? `${root}:implicit`
  }

  function endTask(sessionId, status = 'completed') {
    const root = rootSessionId(sessionId)
    const id = activeTasks.get(root)
    if (id) {
      const task = store.getTask(id)
      // A subagent's turn end must not end the parent task it belongs to.
      if (task && task.sessionId !== sessionId) return
      if (task) store.setTask({ ...task, status, endedAt: Date.now() })
      trackers.drop(id)
      activeTasks.delete(root)
    }
  }

  function scopeFor(exec) {
    const sessionId = exec?.agent?.session?.id ?? ''
    const rootId = rootSessionId(sessionId)
    return {
      taskId: taskIdFor(sessionId),
      sessionId,
      rootId,
      agentId: String(exec?.agent?.name ?? exec?.agent?.id ?? ''),
    }
  }

  /** Same-task descendants may update decisions; reads remain session-scoped. */
  function writeScope(scope) {
    return { taskId: scope.taskId, rootId: scope.rootId }
  }

  function forEachLiveSession(fn) {
    for (const session of sessionsService()?.list?.() ?? []) {
      if (session?.id) fn(session)
    }
  }

  function invalidateSessionTree(sessionId, reason) {
    bumpRevision(sessionId)
    forEachLiveSession((session) => {
      if (session.id === sessionId) return
      let cursor = session
      for (let i = 0; i < 12 && cursor; i += 1) {
        if (cursor.header?.parentSession === sessionId) {
          bumpRevision(session.id)
          store.log({ decision: 'autonomy-invalidated', session: shortId(session.id), reason })
          return
        }
        cursor = parentSessionOf(cursor)
      }
    })
  }

  /* ---------------- prompt sections ---------------- */

  // Retire the v0.3 execution-mode section without rewriting user history.
  ctx.systemPrompt.section({
    name: RETIRED_SECTION,
    order: 2990,
    interpolate: false,
    replacement: '执行方式控制已退出：旧的前后台约束不再生效，请使用各电脑操控插件自身设置。',
    retirement: IDLE_NOTICE,
    text: () => '',
  })

  ctx.systemPrompt.section({
    name: AUTONOMY_SECTION,
    order: 2991,
    interpolate: false,
    replacement: '自主模式设置已更新：以下约束取代先前同名的自主执行说明。',
    retirement: '自主模式约束已停用，恢复 DSH 原生提问策略。',
    text: (context) => {
      const session = assembleSession(context)
      const autonomy = autonomyOfSession(session)
      evidence.promptSectionsSeen[AUTONOMY_SECTION] = Date.now()
      return buildAutonomyPrompt(autonomy, settings())
    },
  })

  ctx.systemPrompt.section({
    name: REPORTING_SECTION,
    order: 2992,
    interpolate: false,
    replacement: '汇报模式设置已更新：以下约束取代先前同名的汇报说明。',
    retirement: '汇报模式约束已停用，恢复默认汇报行为。',
    text: (context) => {
      evidence.promptSectionsSeen[REPORTING_SECTION] = Date.now()
      return buildReportingPrompt(reportingOfSession(assembleSession(context)))
    },
  })

  /* ---------------- decision ledger tool ---------------- */

  function registerTool() {
    evidence.toolRegistered = true
    const outputSchema = {
      type: 'object',
      additionalProperties: false,
      properties: {
        ok: { type: 'boolean' },
        id: { type: 'string' },
        action: { type: 'string' },
        entries: { type: 'array', items: { type: 'object' } },
        blockers: { type: 'array', items: { type: 'object' } },
        report: { type: 'string' },
        advice: { type: 'string' },
      },
      required: ['ok', 'action'],
    }
    ctx.tools.register({
      name: LEDGER_TOOL,
      description: 'Record and inspect important autonomous decisions, assumptions, recovery and blockers for the current task. Never use it to fabricate user approval or to replace DSH security prompts.',
      parameters: {
        type: 'object',
        additionalProperties: false,
        properties: {
          action: { type: 'string', enum: ['record', 'update', 'list', 'report', 'blocker', 'resolve-blocker'] },
          id: { type: 'string' },
          question: { type: 'string' },
          options: { type: 'array', items: { type: 'string' } },
          choice: { type: 'string' },
          recommended: { type: 'boolean' },
          basis: { type: 'string' },
          assumptions: { type: 'array', items: { type: 'string' } },
          risk: { type: 'string' },
          reversible: { type: 'boolean' },
          result: { type: 'string' },
          reason: { type: 'string' },
          kind: { type: 'string' },
          needsUser: { type: 'boolean' },
        },
        required: ['action'],
      },
      output: { schema: outputSchema, render: (_args, value) => [{ type: 'text', text: JSON.stringify(value) }] },
      async execute(args, exec) {
        const scope = scopeFor(exec)
        store.log({ decision: 'ledger-tool', session: shortId(scope.sessionId), task: shortId(scope.taskId), action: args?.action ?? '' })
        switch (args?.action) {
          case 'record': {
            if (!args.question || !args.choice) return { ok: false, action: 'record', advice: 'question and choice are required' }
            if (!settings().recordImportantDecisions) {
              return { ok: false, action: 'record', advice: 'decision recording is disabled' }
            }
            const classification = classifyQuestion(args.question, settings())
            if (!settings().autoOrdinaryDecisions && classification.autoEligible) {
              return { ok: false, action: 'record', advice: 'ordinary autonomous decisions are disabled by settings' }
            }
            const recommended = chooseOption(
              (Array.isArray(args.options) ? args.options : []).map((label) => ({ label })),
              classification.reason,
            )
            const entry = ledger.record({
              ...scope,
              question: args.question,
              options: Array.isArray(args.options) ? args.options : [],
              choice: args.choice,
              recommended: recommended.recommended && recommended.choice?.label === args.choice,
              source: 'agent',
              basis: args.basis ?? classification.reason,
              assumptions: args.assumptions,
              risk: args.risk,
              reversible: args.reversible,
              status: 'decided',
              verification: 'unverified',
              result: args.result,
              revision: revisionForSessionId(scope.sessionId),
            })
            return { ok: true, action: 'record', id: entry.id }
          }
          case 'update': {
            const entry = ledger.update(String(args.id ?? ''), { ...args, status: args.status === 'verified' ? 'unverified' : args.status }, writeScope(scope))
            return entry ? { ok: true, action: 'update', id: entry.id } : { ok: false, action: 'update', advice: 'unknown decision id' }
          }
          case 'list':
            return { ok: true, action: 'list', entries: ledger.list(scope) }
          case 'report': {
            const report = ledger.report(scope)
            return {
              ok: true, action: 'report', report: buildDeliveryReport({
                ledger: report,
                deliverables: typeof args.result === 'string' ? [args.result] : [],
                assumptions: ledger.list(scope).flatMap((entry) => entry.assumptions ?? []),
              }),
              blockers: report.blockers,
            }
          }
          case 'blocker': {
            if (!args.reason) return { ok: false, action: 'blocker', advice: 'reason is required' }
            const entry = ledger.addBlocker({ ...scope, reason: args.reason, kind: args.kind, needsUser: args.needsUser })
            return { ok: true, action: 'blocker', id: entry.id }
          }
          case 'resolve-blocker': {
            const entry = ledger.resolveBlocker(String(args.id ?? ''), 'resolved', args.result ?? '', writeScope(scope))
            return entry ? { ok: true, action: 'resolve-blocker', id: entry.id } : { ok: false, action: 'resolve-blocker', advice: 'unknown blocker id' }
          }
          default:
            return { ok: false, action: String(args?.action ?? ''), advice: 'unknown action' }
        }
      },
    })
  }

  /* ---------------- non-blocking event observers ---------------- */

  ctx.on('tools/result', (exec, result) => {
    evidence.toolsResultSeen += 1
    if (!result) return
    if (result.isError !== true) {
      trackers.for(taskIdFor(exec?.agent?.session?.id))?.progress()
      return
    }
    if (!settings().activeErrorRecovery) return
    const scope = scopeFor(exec)
    const tracker = trackers.for(scope.taskId)
    if (!tracker) return
    const signature = failureSignature(exec?.name, exec?.arguments, result.error?.message ?? result.error, scope.taskId)
    const classification = classifyError(result.error)
    const note = tracker.note(signature)
    if (!note.exceeded) return
    if (!settings().recordImportantDecisions) {
      store.log({ decision: 'no-progress-counted', session: shortId(scope.sessionId), task: shortId(scope.taskId), tool: exec?.name, count: note.count, kind: classification.kind })
      return
    }
    const existing = ledger.blockers({ ...scope, openOnly: true }).find((entry) => entry.reason === signature)
    if (!existing) {
      ledger.addBlocker({
        ...scope,
        reason: signature,
        kind: classification.kind,
        needsUser: classification.needsUser,
        alternative: classification.retryable
          ? '同类错误多次失败；停止重复原路径，换用不同方案或记录为未验证。'
          : classification.needsUser
            ? '需要用户本人或原生审批；暂停该步骤并推进其他独立工作。'
            : '环境限制；寻找安全替代方案。',
      })
    }
    store.log({ decision: 'no-progress-blocker', session: shortId(scope.sessionId), task: shortId(scope.taskId), tool: exec?.name, count: note.count, kind: classification.kind })
  })

  // No user-questions waterfall listener: DSH's answerer may resolve before
  // later hooks run, so an external listener cannot reliably observe the real
  // answer. User-sourced ledger entries are never fabricated here.

  function endSession(sessionId, reason) {
    revisions.delete(sessionId)
    endTask(sessionId, 'completed')
    store.log({ decision: 'session-end', session: shortId(sessionId), reason })
  }

  ctx.on('session/event', (session, event) => {
    if (event?.type === 'turn/start') beginTask(session?.id)
    if (event?.type === 'turn/end') endSession(session?.id, 'turn-end')
  })
  ctx.on('session/disposed', (session) => endSession(session?.id, 'session-disposed'))
  ctx.on('agent/error', ({ agent }) => endSession(agent?.session?.id, 'agent-error'))

  registerTool()
  try {
    const ask = ctx.tools?.get?.('ask_user_question')
    evidence.timedQuestionsAvailable = Boolean(ask?.parameters?.properties?.timeout)
  } catch { evidence.timedQuestionsAvailable = false }

  /* ---------------- web settings RPC ---------------- */

  function settingsPayload() {
    const value = settings()
    return {
      defaultAutonomy: value.defaultAutonomy,
      defaultReporting: value.defaultReporting,
      autoOrdinaryDecisions: value.autoOrdinaryDecisions,
      recordImportantDecisions: value.recordImportantDecisions,
      assumeForNonCritical: value.assumeForNonCritical,
      continueAfterBlocker: value.continueAfterBlocker,
      activeErrorRecovery: value.activeErrorRecovery,
      noProgressRetryLimit: value.noProgressRetryLimit,
      settingsVersion: value.settingsVersion,
      autonomies: AUTONOMY_IDS.map((id) => ({ id, zh: AUTONOMY_MODES[id].zh, en: AUTONOMY_MODES[id].en, summary: AUTONOMY_MODES[id].summaryZh })),
      reportings: REPORT_IDS.map((id) => ({ id, zh: REPORT_MODES[id].zh, en: REPORT_MODES[id].en, summary: REPORT_MODES[id].summaryZh })),
    }
  }

  function mountRpc(routeCtx) {
    const webServer = routeCtx.get('webServer')
    if (!webServer) return
    const advertised = typeof webServer.getOrigin === 'function' ? String(webServer.getOrigin() ?? '') : ''
    routeCtx.effect(() => webServer.register({
      kind: 'prefix',
      path: RPC_CHANNEL,
      auth: 'anonymous',
      handler: async (request, response) => {
        if (!isLoopbackRequest(request) || !isTrustedOrigin(request, advertised)) {
          response.writeHead(403); response.end('forbidden'); return
        }
        const endpoint = endpointOf(request.url)
        if (request.method !== 'POST' || endpoint === undefined) {
          response.writeHead(404); response.end('not found'); return
        }
        const mediaType = String(request.headers['content-type'] ?? '').split(';')[0]?.trim().toLowerCase()
        if (mediaType !== 'application/json') {
          response.writeHead(415); response.end('content type must be application/json'); return
        }
        let body
        try { body = await readJsonBody(request) } catch { response.writeHead(400); response.end('body is not JSON'); return }
        const message = parseEnvelope(body)
        if (message === undefined || message.method !== endpoint) {
          response.writeHead(400); response.end('invalid client-request message'); return
        }
        evidence.rpcCalls += 1
        if (endpoint === 'client-ready') evidence.clientSeenAt = Date.now()
        response.writeHead(200, { 'content-type': 'application/json' })
        try {
          response.end(envelopeOf(message.rpcId, await answerRpc(endpoint, message.payload)))
        } catch (error) {
          response.end(envelopeOf(message.rpcId, failResult('channel-failed', `channel failed: ${safeError(error)}`)))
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
        const session = sessionsService()?.get(sessionId)
        const autonomy = autonomyOfSession(session)
        const reporting = reportingOfSession(session)
        return okResult({
          ok: true,
          sessionId,
          autonomy,
          autonomyLabel: autonomySummary(autonomy),
          reporting,
          reportingLabel: reportingSummary(reporting),
          revision: revisionForSessionId(sessionId),
          inherited: session ? isSubagentSession(session) : false,
          defaults: { autonomy: settings().defaultAutonomy, reporting: settings().defaultReporting },
          autonomies: settingsPayload().autonomies,
          reportings: settingsPayload().reportings,
          notice: IDLE_NOTICE,
        })
      }
      case 'set-autonomy': {
        const sessionId = String(request.sessionId ?? '')
        if (!sessionId || sessionId.length > 200) return failResult('invalid-request', 'sessionId is invalid')
        if (!sessionsService()?.get(sessionId)) return failResult('unknown-session', 'session is not live')
        if (!AUTONOMY_IDS.includes(request.autonomy)) return failResult('invalid-request', 'unknown autonomy')
        if (isSubagentSession(sessionsService()?.get(sessionId))) {
          return failResult('subagent-inherits', '子 Agent 实时继承父会话自主模式，不能单独切换。')
        }
        const before = autonomyOfSession(sessionId)
        store.setSessionAutonomy(sessionId, request.autonomy, 'user')
        if (before !== request.autonomy) invalidateSessionTree(sessionId, 'autonomy-changed')
        store.log({ decision: 'set-autonomy', session: shortId(sessionId), reason: request.autonomy, changed: before !== request.autonomy })
        return okResult({ autonomy: request.autonomy, revision: revisionForSessionId(sessionId) })
      }
      case 'set-reporting': {
        const sessionId = String(request.sessionId ?? '')
        if (!sessionId || sessionId.length > 200) return failResult('invalid-request', 'sessionId is invalid')
        if (!sessionsService()?.get(sessionId)) return failResult('unknown-session', 'session is not live')
        if (!REPORT_IDS.includes(request.reporting)) return failResult('invalid-request', 'unknown reporting mode')
        if (isSubagentSession(sessionsService()?.get(sessionId))) {
          return failResult('subagent-inherits', '子 Agent 实时继承父会话汇报模式，不能单独切换。')
        }
        const before = reportingOfSession(sessionId)
        store.setSessionReporting(sessionId, request.reporting, 'user')
        store.log({ decision: 'set-reporting', session: shortId(sessionId), reason: request.reporting, changed: before !== request.reporting })
        return okResult({ reporting: request.reporting })
      }
      case 'settings':
        return okResult(settingsPayload())
      case 'client-ready':
        return okResult({ accepted: true, at: evidence.clientSeenAt })
      case 'save-settings': {
        const patch = request.settings && typeof request.settings === 'object' ? request.settings : {}
        const before = settings().defaultAutonomy
        store.setSettings(patch)
        if (settings().defaultAutonomy !== before) {
          forEachLiveSession((session) => {
            if (store.sessionOverride(session.id)?.autonomy) return
            invalidateSessionTree(session.id, 'default-autonomy-changed')
          })
          store.log({ decision: 'default-autonomy-changed', reason: settings().defaultAutonomy })
        }
        ledger.configure({ limit: settings().ledgerLimit, retentionDays: settings().ledgerRetentionDays })
        trackers.refresh(settings().noProgressRetryLimit)
        store.log({ decision: 'save-settings', reason: 'updated' })
        const persisted = store.flush()
        return okResult({ ...settingsPayload(), persisted, writeError: persisted ? '' : store.lastWriteError })
      }
      case 'diagnostics': {
        const limit = Number.isFinite(request.limit) ? Math.max(1, Math.min(200, Math.round(request.limit))) : 30
        const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
        const scope = {
          taskId: sessionId ? taskIdFor(sessionId) : '',
          sessionId,
          rootId: sessionId ? rootSessionId(sessionId) : '',
        }
        return okResult({
          log: store.getLog(limit),
          ledger: ledger.report(scope),
          noProgress: trackers.snapshot(),
          state: store.stats(),
          effect: {
            hostLoaded: true,
            hostLoadedAt: evidence.hostLoadedAt,
            clientSeenAt: evidence.clientSeenAt,
            rpcCalls: evidence.rpcCalls,
            toolRegistered: evidence.toolRegistered,
            toolsResultSeen: evidence.toolsResultSeen,
            promptSectionsSeen: { ...evidence.promptSectionsSeen },
            taskId: scope.taskId,
            inherited: sessionId ? isSubagentSession(sessionsService()?.get(sessionId)) : false,
            persistenceOk: !store.lastWriteError,
            writeError: store.lastWriteError,
            timedQuestionsAvailable: evidence.timedQuestionsAvailable,
          },
          notice: IDLE_NOTICE,
        })
      }
      case 'clear-log':
        store.clearLog()
        return okResult({ cleared: true, persisted: store.flush() })
      case 'clear-ledger':
        {
          const sessionId = typeof request.sessionId === 'string' ? request.sessionId : ''
          const scope = sessionId ? { taskId: taskIdFor(sessionId), sessionId, rootId: rootSessionId(sessionId) } : null
          ledger.clear(scope)
          return okResult({ cleared: true, scope: scope ? 'session' : 'all', persisted: store.flush() })
        }
      default:
        return failResult('not-found', `unknown endpoint ${JSON.stringify(endpoint)}`)
    }
  }

  ctx.inject(['webServer'], (routeCtx) => mountRpc(routeCtx))
  ctx.effect(() => () => {
    store.flush()
  })
}

/* ---------------- HTTP helpers ---------------- */

function isLoopbackRequest(request) {
  const address = request?.socket?.remoteAddress ?? ''
  return address === '127.0.0.1' || address === '::1' || address === '::ffff:127.0.0.1'
}

function isTrustedOrigin(request, advertised = '') {
  const origin = request?.headers?.origin
  const host = request?.headers?.host
  if (typeof origin !== 'string' || !origin.length || typeof host !== 'string' || !host.length) return false
  try {
    const source = new URL(origin)
    if (!['http:', 'https:'].includes(source.protocol)) return false
    if (source.host !== host) return false
    if (advertised) return source.origin === new URL(advertised).origin
    return ['127.0.0.1', 'localhost', '[::1]'].includes(source.hostname)
  } catch { return false }
}

function okResult(value) { return { ok: true, value } }
function failResult(code, message) { return { ok: false, error: { code, message, details: {} } } }

function parseEnvelope(value) {
  if (!isRecord(value) || value.type !== 'client-request') return undefined
  if (typeof value.rpcId !== 'string' || !value.rpcId.length) return undefined
  if (typeof value.method !== 'string' || !value.method.length) return undefined
  return { rpcId: value.rpcId, method: value.method, payload: value.payload }
}

function envelopeOf(rpcId, result) { return JSON.stringify({ type: 'server-response', rpcId, result }) }

function isRecord(value) { return typeof value === 'object' && value !== null && !Array.isArray(value) }

function endpointOf(url) {
  if (typeof url !== 'string') return undefined
  const pathname = url.split('?')[0] ?? ''
  const prefix = `${RPC_CHANNEL}/`
  if (!pathname.startsWith(prefix)) return undefined
  const endpoint = pathname.slice(prefix.length)
  return /^[A-Za-z0-9_$.-]+$/u.test(endpoint) ? endpoint : undefined
}

function readJsonBody(request) {
  return new Promise((resolve, reject) => {
    const chunks = []
    const decoder = new TextDecoder()
    let bytes = 0
    request.on('data', (chunk) => {
      bytes += chunk.length
      if (bytes > MAX_REQUEST_BYTES) { reject(new Error('body too large')); return }
      chunks.push(decoder.decode(chunk, { stream: true }))
    })
    request.on('end', () => {
      try { chunks.push(decoder.decode()); resolve(JSON.parse(chunks.join(''))) }
      catch (error) { reject(error instanceof Error ? error : new Error('body is not JSON')) }
    })
    request.on('error', () => reject(new Error('request stream failed')))
  })
}

function shortId(id) {
  return typeof id === 'string' ? createHash('sha256').update(id).digest('hex').slice(0, 12) : ''
}

function safeError(error) {
  return String(error?.message ?? error).replace(/\s+/gu, ' ').slice(0, 160)
}
