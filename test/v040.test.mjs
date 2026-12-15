import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.DSH_EXECUTION_MODE_NO_WARM = '1'
const { apply, inject } = await import('../index.js')
const {
  AUTONOMY_IDS, REPORT_IDS, DEFAULT_SETTINGS, AUTONOMY_FROM_MODE,
  buildAutonomyPrompt, buildReportingPrompt, normalizeSettings, migrateSettings,
} = await import('../lib/policy.js')
const { classifyQuestion, chooseOption, classifyError, createNoProgressTracker, failureSignature } = await import('../lib/decision.js')
const { createDecisionLedger } = await import('../lib/ledger.js')
const { createStore } = await import('../lib/store.js')
const { buildDeliveryReport } = await import('../lib/delivery.js')

const tempHome = (t) => {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dem-v040-'))
  process.env.DSH_HOME = home
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  return home
}

test('v0.4.0 has no injected desktop services and no execution-mode exports', () => {
  assert.deepEqual(inject, ['tools', 'systemPrompt'])
  assert.equal(DEFAULT_SETTINGS.settingsVersion, 7)
  assert.equal(Object.hasOwn(DEFAULT_SETTINGS, 'defaultMode'), false)
  assert.equal(Object.hasOwn(DEFAULT_SETTINGS, 'decisionWaitSec'), false)
})

test('four autonomy modes and two reporting modes stay stable and independent', () => {
  assert.deepEqual(AUTONOMY_IDS, ['native', 'collaborative', 'your-call', 'autopilot'])
  assert.deepEqual(REPORT_IDS, ['quiet', 'talkative'])
  assert.equal(buildAutonomyPrompt('native'), '')
  assert.match(buildAutonomyPrompt('collaborative'), /重要取舍可以讨论/)
  assert.match(buildAutonomyPrompt('your-call'), /必要时才询问/)
  const autopilot = buildAutonomyPrompt('autopilot', { recordImportantDecisions: true })
  assert.match(autopilot, /决策账本/)
  assert.match(autopilot, /不得自动处理/)
  assert.match(autopilot, /来源为 Agent 自主决策/)
  for (const autonomy of AUTONOMY_IDS) {
    for (const reporting of REPORT_IDS) {
      const a = buildAutonomyPrompt(autonomy)
      const r = buildReportingPrompt(reporting)
      assert.ok(!r.includes('自主模式：'), `${autonomy}/${reporting} reporting is independent`)
      assert.ok(!a.includes('汇报模式：'), `${autonomy}/${reporting} autonomy is independent`)
    }
  }
  assert.match(buildReportingPrompt('quiet'), /集中汇报/)
  assert.match(buildReportingPrompt('talkative'), /汇报后直接继续/)
})

test('ordinary questions are decidable; approvals, waits and plan review are not', () => {
  const settings = normalizeSettings({})
  assert.equal(classifyQuestion('用 SQLite 还是 JSON 保存账本？', settings).autoEligible, true)
  assert.equal(classifyQuestion('这个目录名和依赖版本选哪个？', settings).autoEligible, true)
  assert.equal(classifyQuestion('请输入验证码并完成登录', settings).autoEligible, false)
  assert.equal(classifyQuestion('是否批准这个工具权限？', settings).autoEligible, false)
  assert.equal(classifyQuestion('用户要求等我确认后再实施', settings).autoEligible, false)
  assert.equal(classifyQuestion('确认计划并退出计划模式？plan review', settings).autoEligible, false)
})

test('recommendation is only trusted from explicit fields, never from wording', () => {
  const options = [
    { label: '简单方案（推荐）' },
    { label: '复杂方案', recommended: true },
  ]
  const selected = chooseOption(options, 'ordinary')
  assert.equal(selected.recommended, true)
  assert.equal(selected.choice.label, '复杂方案')
  assert.equal(chooseOption([{ label: '继续（Recommended）' }], 'ordinary').recommended, false)
  const unsafe = chooseOption([{ label: '永久删除全部数据', recommended: true }], 'ordinary')
  assert.equal(unsafe.rejected, true)
})

test('errors are classified and identical no-progress failures are capped', () => {
  assert.equal(classifyError('permission denied').needsUser, true)
  assert.equal(classifyError('need verification code').needsUser, true)
  assert.equal(classifyError('network timeout').retryable, true)
  assert.equal(classifyError('unsupported API').kind, 'environment')
  const tracker = createNoProgressTracker(3)
  const signature = failureSignature('pwsh', { command: 'git status' }, new Error('test failed'))
  assert.equal(failureSignature('pwsh', { command: 'git status' }, new Error('test failed')), signature)
  assert.equal(tracker.note(signature).exceeded, false)
  assert.equal(tracker.note(signature).exceeded, false)
  assert.equal(tracker.note(signature).exceeded, true)
  tracker.progress()
  assert.equal(tracker.note(signature).exceeded, false)
})

test('ledger records decisions with source and status, and keeps blockers separate', () => {
  const ledger = createDecisionLedger({ limit: 5, now: () => 1000 })
  const scope = { taskId: 'task-1', sessionId: 'session-1', rootId: 'session-1' }
  const decision = ledger.record({ ...scope, question: '用 JSON', choice: 'JSON', source: 'agent', status: 'decided', assumptions: ['数据量小'] })
  assert.equal(decision.source, 'agent')
  assert.equal(decision.status, 'decided')
  ledger.update(decision.id, { status: 'verified', result: '测试通过' })
  assert.equal(ledger.list()[0].status, 'verified')
  assert.equal(ledger.list()[0].verification, 'unverified')
  assert.equal(ledger.update(decision.id, { status: 'revoked' }, { taskId: 'other-task' }), null)
  ledger.record({ ...scope, question: '新方案', choice: 'YAML', source: 'user', supersedes: decision.id })
  assert.equal(ledger.addBlocker({ reason: '无范围' }), null)
  const blocker = ledger.addBlocker({ ...scope, reason: '需要登录', needsUser: true, kind: 'user-required' })
  assert.equal(blocker.status, 'open')
  assert.equal(ledger.resolveBlocker(blocker.id, 'resolved', '', { taskId: 'other-task' }), null)
  ledger.resolveBlocker(blocker.id, 'resolved', '', scope)
  assert.equal(ledger.blockers({ openOnly: true }).length, 0)
  const report = ledger.report({})
  assert.equal(report.agentDecisions, 1)
  assert.equal(report.userDecisions, 1)
  assert.ok(report.implemented.length <= 1)
})

test('v0.3.0 settings and sessions migrate without losing autonomy or reporting', (t) => {
  const home = tempHome(t)
  const file = path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    settings: { settingsVersion: 6, defaultAutonomy: 'your-call', defaultReporting: 'talkative', defaultMode: 'smart', leaseMs: 120000 },
    sessions: {
      explicit: { mode: 'smart', source: 'user', autonomy: 'native', autonomySource: 'user', reporting: 'quiet', reportingSource: 'user' },
      legacy: 'force-background',
      child: { mode: 'casual', source: 'inherit' },
    },
    log: [{ ts: 'old', decision: 'rpc' }],
  }))
  const store = createStore({})
  assert.equal(store.settings.settingsVersion, 7)
  assert.equal(store.settings.defaultAutonomy, 'your-call')
  assert.equal(store.settings.defaultReporting, 'talkative')
  assert.equal(store.sessionOverride('explicit').autonomy, 'native')
  assert.equal(store.sessionOverride('explicit').reporting, 'quiet')
  assert.equal(store.sessionOverride('legacy').autonomy, AUTONOMY_FROM_MODE['force-background'])
  assert.equal(store.sessionOverride('child').autonomy, AUTONOMY_FROM_MODE.casual)
  assert.equal(store.getLog(5)[0].decision, 'rpc')
  assert.equal(fs.existsSync(path.join(path.dirname(file), 'state.v0.4.1.json')), true)
  store.dispose()
  const again = createStore({})
  assert.equal(again.sessionOverride('legacy').autonomy, 'autopilot')
  again.dispose()
})

/* ---------------- simulated Host lifecycle ---------------- */

function makeCtx({ sessions = [], answers = [] } = {}) {
  const map = new Map(sessions.map((session) => [session.id, session]))
  const listeners = new Map()
  const sections = []
  const tools = []
  const registrations = []
  const routes = []
  const webServer = { register(route) { routes.push(route); return () => {} } }
  const ctx = {
    systemPrompt: { section(definition) { sections.push(definition); return () => {} } },
    tools: { register(definition, options) { tools.push({ definition, options }); return () => {} } },
    on(name, listener) { const list = listeners.get(name) ?? []; list.push(listener); listeners.set(name, list); return () => {} },
    get(name) {
      if (name === 'sessions') return { get: (id) => map.get(id), list: () => sessions }
      if (name === 'userQuestions') return { ask: async () => answers.shift() ?? { answers: [] } }
      if (name === 'webServer') return webServer
      return undefined
    },
    inject(deps, callback) { registrations.push(deps); callback({ get: (name) => this.get(name), effect: (fn) => fn() }); return () => {} },
    effect(fn) { fn(); return () => {} },
  }
  return { ctx, sections, tools, listeners, registrations, routes }
}

function rpc(env, endpoint, payload = {}) {
  return new Promise((resolve, reject) => {
    const body = JSON.stringify({ type: 'client-request', rpcId: 'rpc-1', method: endpoint, payload })
    const request = {
      method: 'POST', url: `/dsh-execution-mode/${endpoint}`,
      headers: { 'content-type': 'application/json', host: '127.0.0.1', origin: 'http://127.0.0.1' },
      socket: { remoteAddress: '127.0.0.1' },
      on(event, fn) {
        if (event === 'data') queueMicrotask(() => fn(Buffer.from(body)))
        if (event === 'end') queueMicrotask(() => fn())
        return this
      },
    }
    const response = {
      writeHead() {},
      end(text) {
        try { resolve(JSON.parse(text).result) } catch (error) { reject(error) }
      },
    }
    queueMicrotask(() => { env.routes[0].handler(request, response).catch(reject) })
  })
}

const session = (id, parent) => ({ id, header: parent ? { parentSession: parent } : {} })
const exec = (agentSession, callId = 'call') => ({ callId, name: 'decision_ledger', agent: { session: agentSession, name: 'agent' }, signal: new AbortController().signal })

test('Host registration exposes only autonomy/reporting sections and a decision tool', (t) => {
  tempHome(t)
  const env = makeCtx({ sessions: [session('s1')] })
  apply(env.ctx, { defaultAutonomy: 'your-call' })
  assert.deepEqual(env.sections.map((section) => section.name).sort(), [
    'dsh-execution-mode', 'dsh-execution-mode-autonomy', 'dsh-execution-mode-reporting',
  ])
  const retired = env.sections.find((section) => section.name === 'dsh-execution-mode')
  assert.equal(retired.text(), '')
  assert.match(retired.replacement, /不再生效/)
  assert.equal(env.tools.length, 1)
  assert.equal(env.tools[0].definition.name, 'decision_ledger')
  assert.equal((env.listeners.get('tools/pre-execute') ?? []).length, 0)
  assert.equal((env.listeners.get('tools/execute') ?? []).length, 0)
  assert.equal((env.listeners.get('system-prompt/assemble') ?? []).length, 0)
})

test('decision tool records autonomous source, verifies state, reports and blockers', async (t) => {
  tempHome(t)
  const env = makeCtx({ sessions: [session('s2'), session('child', 's2')] })
  apply(env.ctx, { defaultAutonomy: 'autopilot', recordImportantDecisions: true })
  const tool = env.tools[0].definition
  const run = (args, callId) => tool.execute(args, exec(session('child', 's2'), callId))
  const recorded = await run({ action: 'record', question: 'SQLite 还是 JSON？', choice: 'JSON', source: 'agent', basis: '简单可靠', recommended: true }, 'c1')
  assert.equal(recorded.ok, true)
  await run({ action: 'update', id: recorded.id, status: 'verified', result: '测试通过' }, 'c2')
  await run({ action: 'blocker', reason: '需要登录', needsUser: true, kind: 'user-required' }, 'c3')
  const listed = await run({ action: 'list' }, 'c4')
  assert.equal(listed.entries.length, 1)
  assert.equal(listed.entries[0].sessionId, 'child')
  assert.equal(listed.entries[0].status, 'unverified')
  const report = await run({ action: 'report' }, 'c5')
  assert.match(report.report, /Agent 自主决策/)
  assert.match(report.report, /需要登录/)
  assert.equal(report.blockers.length, 1)
})

test('no-progress failures create a blocker without cancelling tools', async (t) => {
  tempHome(t)
  const env = makeCtx({ sessions: [session('s3')] })
  apply(env.ctx, { noProgressRetryLimit: 2 })
  const onResult = env.listeners.get('tools/result')[0]
  for (let i = 0; i < 3; i += 1) {
    onResult(exec(session('s3'), `r${i}`), { isError: true, error: { message: 'test failed' } })
  }
  const tool = env.tools[0].definition
  const report = await tool.execute({ action: 'report' }, exec(session('s3')))
  assert.equal(report.blockers.length, 1)
  assert.match(report.blockers[0].alternative, /换用不同方案/)
  assert.equal((env.listeners.get('tools/pre-execute') ?? []).length, 0)
})

test('autonomy changes are detected in both directions and keep a live revision', async (t) => {
  tempHome(t)
  const parent = session('p1')
  const child = session('c1', 'p1')
  const env = makeCtx({ sessions: [parent, child] })
  apply(env.ctx, { defaultAutonomy: 'your-call' })
  assert.equal(env.routes.length, 1)

  const up = await rpc(env, 'set-autonomy', { sessionId: 'p1', autonomy: 'autopilot' })
  assert.equal(up.ok, true)
  assert.ok(up.value.revision)
  assert.equal(env.sections.find((section) => section.name === 'dsh-execution-mode-autonomy').text({ session: parent }).includes('最高自主模式'), true)
  assert.equal(env.sections.find((section) => section.name === 'dsh-execution-mode-autonomy').text({ session: child }).includes('最高自主模式'), true)

  const back = await rpc(env, 'set-autonomy', { sessionId: 'p1', autonomy: 'your-call' })
  assert.equal(back.ok, true)
  assert.ok(back.value.revision)
  assert.notEqual(back.value.revision, up.value.revision)
  const state = await rpc(env, 'state', { sessionId: 'p1' })
  assert.equal(state.value.autonomy, 'your-call')
  assert.ok(state.value.revision)

  const rejected = await rpc(env, 'set-autonomy', { sessionId: 'c1', autonomy: 'autopilot' })
  assert.equal(rejected.ok, false)
  assert.match(rejected.error.message, /继承/)
})

test('delivery report uses ledger facts and never invent verification', () => {
  const report = buildDeliveryReport({
    ledger: {
      decisions: [{ id: 'd1', question: '用 ZIP', choice: '复用打包脚本', source: 'agent', status: 'verified', verification: 'unverified', assumptions: ['无新依赖'], result: '已生成' }],
      blockers: [{ reason: '需要用户安装', status: 'open', needsUser: true }],
    },
    deliverables: ['out.zip'],
    verified: ['文件存在'],
    unverified: ['真实客户端安装'],
  })
  assert.match(report, /out\.zip/)
  assert.match(report, /Agent 自主决策/)
  assert.match(report, /尚未验证：真实客户端安装/)
  assert.match(report, /需要用户安装/)
})
