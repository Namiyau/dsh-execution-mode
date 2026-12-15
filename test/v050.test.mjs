import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.DSH_EXECUTION_MODE_NO_WARM = '1'
const { apply } = await import('../index.js')
const { createTrackerRegistry, failureSignature } = await import('../lib/decision.js')
const { createDecisionLedger } = await import('../lib/ledger.js')
const { createStore } = await import('../lib/store.js')
const { buildAutonomyPrompt } = await import('../lib/policy.js')

function tempHome(t) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dem-v050-'))
  process.env.DSH_HOME = home
  t.after(() => fs.rmSync(home, { recursive: true, force: true }))
  return home
}

function makeEnv(sessions = [], askTool = null) {
  const map = new Map(sessions.map((session) => [session.id, session]))
  const listeners = new Map()
  const sections = []
  const tools = []
  const routes = []
  const ctx = {
    systemPrompt: { section(def) { sections.push(def); return () => {} } },
    tools: {
      register(def) { tools.push(def); return () => {} },
      get(name) { return name === 'ask_user_question' ? askTool : undefined },
    },
    on(name, fn) { const list = listeners.get(name) ?? []; list.push(fn); listeners.set(name, list); return () => {} },
    get(name) {
      if (name === 'sessions') return { get: (id) => map.get(id), list: () => sessions }
      if (name === 'webServer') return { register(route) { routes.push(route); return () => {} }, getOrigin: () => 'http://127.0.0.1' }
      return undefined
    },
    inject(_deps, cb) { cb({ get: (name) => ctx.get(name), effect: (fn) => fn() }); return () => {} },
    effect(fn) { fn(); return () => {} },
  }
  return { ctx, sections, tools, listeners, routes, map }
}

function rpc(route, endpoint, payload = {}, headers = {}) {
  const body = JSON.stringify({ type: 'client-request', rpcId: 'r1', method: endpoint, payload })
  return new Promise((resolve, reject) => {
    const req = {
      method: 'POST', url: `/dsh-execution-mode/${endpoint}`,
      headers: { 'content-type': 'application/json', host: '127.0.0.1', origin: 'http://127.0.0.1', ...headers },
      socket: { remoteAddress: '127.0.0.1' },
      on(event, fn) {
        if (event === 'data') queueMicrotask(() => fn(Buffer.from(body)))
        if (event === 'end') queueMicrotask(() => fn())
        return this
      },
    }
    const res = { writeHead() {}, end(text) { resolve(text) } }
    queueMicrotask(() => route.handler(req, res).catch(reject))
  }).then((text) => {
    try { return JSON.parse(text) } catch { return { raw: text } }
  })
}

const resultOf = (envelope) => envelope.result ?? envelope
const session = (id, parent) => ({ id, header: parent ? { parentSession: parent } : {} })

test('RPC rejects missing, foreign or rebinding origins', async (t) => {
  tempHome(t)
  const env = makeEnv([session('s1')])
  apply(env.ctx, {})
  const route = env.routes[0]
  assert.equal((await rpc(route, 'diagnostics', {}, { origin: '' })).raw, 'forbidden')
  assert.equal((await rpc(route, 'diagnostics', {}, { origin: 'http://evil.example', host: 'evil.example' })).raw, 'forbidden')
  assert.equal(resultOf(await rpc(route, 'diagnostics', { sessionId: 's1' })).ok, true)
})

test('task trackers are isolated and success resets progress', () => {
  const registry = createTrackerRegistry(() => 3)
  const sig = failureSignature('pwsh', { command: 'git status' }, new Error('test failed'), 'task-a')
  const a = registry.for('task-a')
  const b = registry.for('task-b')
  assert.equal(a.note(sig).exceeded, false)
  assert.equal(a.note(sig).exceeded, false)
  assert.equal(a.note(sig).exceeded, true)
  assert.equal(b.note(sig).exceeded, false, 'other task starts clean')
  a.progress()
  assert.equal(a.note(sig).exceeded, false)
  registry.refresh(1)
  assert.equal(a.note('x').exceeded, true, 'limit updates take effect immediately')
})

test('ledger scope prevents cross-task reads, writes and blocker resolution', () => {
  const ledger = createDecisionLedger({ limit: 20 })
  const a = { taskId: 't1', sessionId: 's1', rootId: 'r1' }
  const b = { taskId: 't2', sessionId: 's2', rootId: 'r2' }
  const d = ledger.record({ ...a, question: 'q', choice: 'JSON', source: 'agent' })
  assert.equal(ledger.record({ question: 'q', choice: 'JSON' }), null)
  assert.equal(ledger.list(a).length, 1)
  assert.equal(ledger.list(b).length, 0)
  assert.equal(ledger.update(d.id, { status: 'revoked' }, b), null)
  const blocker = ledger.addBlocker({ ...a, reason: 'blocked' })
  assert.equal(ledger.resolveBlocker(blocker.id, 'resolved', '', b), null)
  assert.equal(ledger.blockers({ ...a, openOnly: true }).length, 1)
})

test('decision tool forces agent source and decided status', async (t) => {
  tempHome(t)
  const env = makeEnv([session('s1')])
  apply(env.ctx, {})
  const tool = env.tools[0]
  assert.equal(tool.parameters.properties.source, undefined)
  assert.equal(tool.parameters.properties.taskId, undefined)
  const exec = { agent: { session: session('s1'), name: 'agent' }, callId: 'c1' }
  const out = await tool.execute({ action: 'record', question: '用 SQLite 还是 JSON？', choice: 'JSON', source: 'user', status: 'verified' }, exec)
  assert.equal(out.ok, true)
  const entries = (await tool.execute({ action: 'list' }, exec)).entries
  assert.equal(entries.length, 1)
  assert.equal(entries[0].source, 'agent')
  assert.equal(entries[0].status, 'decided')
  assert.equal(entries[0].verification, 'unverified')
})

test('save-settings reports real persistence and reconfigures runtime', async (t) => {
  const home = tempHome(t)
  const env = makeEnv([session('s1')])
  apply(env.ctx, {})
  const route = env.routes[0]
  const saved = resultOf(await rpc(route, 'save-settings', { settings: { noProgressRetryLimit: 5, autoOrdinaryDecisions: false } }, { sessionId: 's1' }))
  assert.equal(saved.ok, true)
  assert.equal(saved.value.persisted, true)
  const settings = resultOf(await rpc(route, 'settings', {})).value
  assert.equal(settings.noProgressRetryLimit, 5)
  assert.equal(settings.autoOrdinaryDecisions, false)
  assert.match(buildAutonomyPrompt('autopilot', settings), /关闭自动处理普通决策/)

  const persisted = JSON.parse(fs.readFileSync(path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json'), 'utf8'))
  assert.equal(persisted.settings.noProgressRetryLimit, 5)
  assert.ok(env.sections.some((section) => section.name === 'dsh-execution-mode-reporting'))
})

test('diagnostics reports real effect evidence and task scope', async (t) => {
  tempHome(t)
  const askTool = { parameters: { properties: { timeout: { type: 'integer' } } } }
  const env = makeEnv([session('s1'), session('child', 's1')], askTool)
  apply(env.ctx, {})
  const route = env.routes[0]
  await rpc(route, 'client-ready', {}, { sessionId: 's1' })
  await rpc(route, 'diagnostics', { sessionId: 'child' })
  const value = resultOf(await rpc(route, 'diagnostics', { sessionId: 'child' })).value
  assert.equal(value.effect.hostLoaded, true)
  assert.ok(value.effect.clientSeenAt > 0)
  assert.equal(value.effect.toolRegistered, true)
  assert.equal(value.effect.timedQuestionsAvailable, true)
  assert.equal(value.effect.inherited, true)
  assert.ok(value.effect.taskId)
  assert.equal(value.effect.persistenceOk, true)
})

test('store flush reports failure instead of silently claiming success', (t) => {
  tempHome(t)
  process.env.DSH_HOME = path.join('Z:', 'invalid-home')
  const store = createStore({})
  assert.equal(store.flush(), false)
  assert.ok(store.lastWriteError)
  store.dispose()
})

test('v0.4.1 ledger records keep their scope after migration', (t) => {
  const home = tempHome(t)
  const file = path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({
    version: 2,
    settings: { settingsVersion: 7 },
    sessions: {},
    ledger: { decisions: [{ id: 'old', taskId: 't1', sessionId: 's1', rootId: 's1', source: 'agent', status: 'decided', at: Date.now() }], blockers: [] },
    log: [],
  }))
  const store = createStore({})
  const ledger = createDecisionLedger({})
  ledger.load(store.ledger)
  assert.equal(ledger.list({ taskId: 't1', sessionId: 's1' }).length, 1)
  assert.equal(ledger.list({ taskId: 't2' }).length, 0)
  store.dispose()
})

test('recordImportantDecisions=false still counts failures without a blocker', async (t) => {
  tempHome(t)
  const parent = session('p1')
  const env = makeEnv([parent])
  apply(env.ctx, { recordImportantDecisions: false, activeErrorRecovery: true })
  const onResult = env.listeners.get('tools/result')[0]
  const exec = { agent: { session: parent, name: 'agent' }, name: 'pwsh', arguments: { command: 'git status' }, callId: 'c1' }
  for (let i = 0; i < 3; i += 1) onResult(exec, { isError: true, error: { message: 'test failed' } })
  const envelope = await rpc(env.routes[0], 'diagnostics', { sessionId: 'p1' })
  const value = resultOf(envelope).value
  assert.ok(value.log.some((entry) => entry.decision === 'no-progress-counted'))
  assert.equal(value.ledger.blockers.length, 0)
})

test('legacy ledger entries without rootId remain queryable after migration', (t) => {
  const home = tempHome(t)
  const file = path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({
    version: 2,
    settings: { settingsVersion: 7 },
    sessions: {},
    ledger: { decisions: [{ id: 'old', taskId: 't1', sessionId: 's1', source: 'agent', status: 'decided', at: Date.now() }], blockers: [] },
    log: [],
  }))
  const store = createStore({})
  const ledger = createDecisionLedger({})
  ledger.load(store.ledger)
  assert.equal(ledger.list({ taskId: 't1', sessionId: 's1', rootId: 's1' }).length, 1)
  store.dispose()
})

test('a subagent turn end does not end the parent task', async (t) => {
  tempHome(t)
  const parent = session('p1')
  const child = session('c1', 'p1')
  const env = makeEnv([parent, child])
  apply(env.ctx, {})
  const onEvent = env.listeners.get('session/event')[0]
  onEvent(parent, { type: 'turn/start' })
  const tool = env.tools[0]
  const exec = (s) => ({ agent: { session: s, name: 'agent' }, callId: 'c1' })
  const first = await tool.execute({ action: 'record', question: '选择方案 A？', choice: 'A' }, exec(parent))
  onEvent(child, { type: 'turn/end' })
  const second = await tool.execute({ action: 'record', question: '选择方案 B？', choice: 'B' }, exec(parent))
  const entries = (await tool.execute({ action: 'list' }, exec(parent))).entries
  const a = entries.find((entry) => entry.id === first.id)
  const b = entries.find((entry) => entry.id === second.id)
  assert.ok(a && b)
  assert.equal(a.taskId, b.taskId, 'parent task remains active across child turn end')
})
