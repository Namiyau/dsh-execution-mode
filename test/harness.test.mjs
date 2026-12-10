import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.DSH_EXECUTION_MODE_NO_WARM = '1'

const { apply } = await import('../index.js')

const IDLE_SAMPLE = { ok: true, idleMs: 30_000, process: 'Code', title: 'main.js', fullscreen: false }
const GAME_SAMPLE = { ok: true, idleMs: 30_000, process: 'cs2', title: 'Counter-Strike 2', fullscreen: true }

function makeCtx({ sessions, answers = [] } = {}) {
  const registrations = {
    sections: [], tools: [], toolOptions: [], guards: [],
    listeners: new Map(), injected: [], disposers: [], routes: [], questions: [],
  }
  const webServer = {
    register(route) {
      registrations.routes.push(route)
      return () => {}
    },
  }
  const userQuestions = {
    async ask(request) {
      registrations.questions.push(request)
      const next = answers.shift()
      if (typeof next === 'function') return next(request)
      return next ?? { answers: [{ id: 'execution-mode-foreground', selected: [] }] }
    },
  }
  const ctx = {
    systemPrompt: { section(definition) { registrations.sections.push(definition); return () => {} } },
    tools: {
      register(definition, options) {
        registrations.tools.push(definition)
        registrations.toolOptions.push(options)
        return () => {}
      },
      guard(guard) { registrations.guards.push(guard); return () => {} },
    },
    on(name, listener) {
      const list = registrations.listeners.get(name) ?? []
      list.push(listener)
      registrations.listeners.set(name, list)
      return () => {}
    },
    get(name) {
      if (name === 'sessions') return sessions
      if (name === 'userQuestions') return userQuestions
      return undefined
    },
    inject(dependencies, callback) {
      registrations.injected.push({ dependencies, callback })
      callback({
        get(name) {
          if (name === 'webServer') return webServer
          return undefined
        },
        effect(fn) {
          const disposer = fn()
          if (typeof disposer === 'function') registrations.disposers.push(disposer)
          return () => {}
        },
      })
      return () => {}
    },
    effect(fn) {
      const disposer = fn()
      if (typeof disposer === 'function') registrations.disposers.push(disposer)
      return () => {}
    },
  }
  return { ctx, registrations }
}

function setup(t, config, options = {}) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dem-home-'))
  process.env.DSH_HOME = home
  if (options.seed) {
    const file = path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json')
    fs.mkdirSync(path.dirname(file), { recursive: true })
    fs.writeFileSync(file, JSON.stringify(options.seed), 'utf8')
  }
  let currentSample = options.sample ?? IDLE_SAMPLE
  let sampleCalls = 0
  globalThis.__dshExecutionModeSample = () => {
    sampleCalls += 1
    return currentSample
  }
  const env = makeCtx({ sessions: options.sessions, answers: options.answers })
  t.after(() => {
    for (const dispose of env.registrations.disposers) {
      try { dispose() } catch { /* ignore */ }
    }
    delete globalThis.__dshExecutionModeSample
  })
  apply(env.ctx, config)
  env.setSample = (sample) => { currentSample = sample }
  env.getSampleCalls = () => sampleCalls
  env.route = env.registrations.routes[0]
  return env
}

function agent(sessionId, parentSession) {
  return { session: { id: sessionId, header: parentSession ? { parentSession } : {} } }
}

function execFor(agentRef, name, args, callId = `${name}-${Math.random()}`) {
  return { callId, name, arguments: args, agent: agentRef, signal: new AbortController().signal }
}

const pre = (registrations) => registrations.listeners.get('tools/pre-execute')[0]
const allowNext = async () => ({ kind: 'allow' })
const allowAnswer = { answers: [{ id: 'execution-mode-foreground', selected: ['仅允许此次操作'] }] }
const backgroundAnswer = { answers: [{ id: 'execution-mode-foreground', selected: ['继续后台尝试'] }] }

test('casual mode is fully transparent', async (t) => {
  const { registrations } = setup(t, { defaultMode: 'casual' })
  assert.equal(registrations.sections[0].text({ session: agent('s1').session }), '')
  assert.equal(registrations.toolOptions[0].when({ agent: agent('s1') }), false)
  assert.equal(registrations.guards[0]({ agent: agent('s1'), name: 'computer', arguments: { action: 'left_click' } }), undefined)
  const decision = await pre(registrations)(execFor(agent('s1'), 'computer', { action: 'left_click' }), allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(registrations.questions.length, 0)
  // Direct status does not sample activity in casual either.
  const status = await registrations.tools[0].execute({ action: 'status' }, {
    ...execFor(agent('s1'), 'execution_mode', { action: 'status' }), arguments: { action: 'status' },
  })
  assert.equal(status.mode, 'casual')
  assert.equal(status.activity, undefined)
  assert.equal(registrations.toolOptions[0].when({ agent: agent('s1') }), false)
})

test('force-background: prompt, guard allow/deny and fail-closed', async (t) => {
  const { registrations } = setup(t, { defaultMode: 'force-background' })
  const a = agent('s2')
  const prompt = registrations.sections[0].text({ session: a.session })
  assert.ok(prompt.includes('强制后台'))
  assert.ok(prompt.includes('UIA'))

  const guard = registrations.guards[0]
  assert.match(guard({ agent: a, name: 'computer', arguments: { action: 'left_click' } }).reason, /强制后台/)
  assert.equal(guard({ agent: a, name: 'read', arguments: { file_path: 'a' } }), undefined)
  assert.equal(guard({ agent: a, name: 'pwsh', arguments: { command: 'git status' } }), undefined)
  assert.equal(guard({ agent: a, name: 'pwsh', arguments: { command: 'python -c "import pyautogui"' } }).reason.length > 0, true)
  assert.equal(guard({
    agent: a,
    name: 'mcp__wincu__windows_computer_use_invoke',
    arguments: { elementId: 'uia-1', fallbackClick: false },
  }), undefined)
  assert.match(guard({
    agent: a,
    name: 'mcp__wincu__windows_computer_use_invoke',
    arguments: { elementId: 'uia-1' },
  }).reason, /无法确认/)
  assert.equal(guard({
    agent: a,
    name: 'mcp__wincu__windows_computer_use_set_value',
    arguments: { elementId: 'uia-1', value: 'x', fallbackType: false },
  }), undefined)
  assert.equal(guard({
    agent: a,
    name: 'mcp__wincu__windows_computer_use_click',
    arguments: { elementId: 'uia-1', dispatch: 'background' },
  }), undefined)

  const throwing = new Proxy({}, { get() { throw new Error('boom') }, has() { throw new Error('boom') } })
  const denied = guard({ agent: a, name: 'computer', arguments: throwing })
  assert.equal(typeof denied, 'object')
  assert.match(denied.reason, /风险评估失败/)

  const decision = await pre(registrations)(execFor(a, 'open_application', { name: 'Chrome' }), allowNext)
  assert.equal(decision.kind, 'deny')
})

test('conditional and unknown risks never ask for foreground in managed modes', async (t) => {
  const previous = globalThis.__dshExecutionModeWincu
  globalThis.__dshExecutionModeWincu = { desktopTarget: 'quiet', workMode: 'quiet', available: true }
  try {
    for (const mode of ['smart', 'background-first', 'foreground', 'force-background']) {
      const env = setup(t, { defaultMode: mode }, { answers: [allowAnswer, allowAnswer] })
      const a = agent('risk-' + mode)
      for (const [name, args] of [
        ['mcp__wincu__windows_computer_use_click', { elementId: 'uia-1' }],
        ['mcp__unknown__window_focus', { note: 'click window' }],
      ]) {
        let dispatched = false
        const decision = await pre(env.registrations)(execFor(a, name, args, mode + '-' + name), async () => {
          dispatched = true
          return { kind: 'allow' }
        })
        assert.equal(decision.kind, 'deny', mode + ' ' + name)
        assert.equal(dispatched, false, mode + ' ' + name)
      }
      assert.equal(env.registrations.questions.length, 0, mode + ' must not ask on conditional/unknown risk')
    }
  } finally {
    if (previous === undefined) delete globalThis.__dshExecutionModeWincu
    else globalThis.__dshExecutionModeWincu = previous
  }
})

test('foreground mode grants automatic permission without asking', async (t) => {
  const { registrations } = setup(t, { defaultMode: 'foreground' })
  const a = agent('s3')
  const decision = await pre(registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(registrations.questions.length, 0)
  const status = await registrations.tools[0].execute({ action: 'status' }, execFor(a, 'execution_mode', { action: 'status' }))
  assert.equal(status.permission.kind, 'auto')
})

test('smart mode allows idle and light activity without questions', async (t) => {
  const env = setup(t, { defaultMode: 'smart', monitorIntervalMs: 10000 })
  const a = agent('s4')
  const result = env.registrations.listeners.get('tools/result')[0]
  const first = execFor(a, 'computer', { action: 'left_click' }, 'smart-1')
  let decision = await pre(env.registrations)(first, allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(env.registrations.questions.length, 0)
  result(first, { ok: true })

  env.setSample({ ok: true, idleMs: 10_000, process: 'Code', title: 'main.js', fullscreen: false })
  const second = execFor(a, 'computer', { action: 'left_click' }, 'smart-2')
  decision = await pre(env.registrations)(second, allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(env.registrations.questions.length, 0)
  result(second, { ok: true })
})

test('smart mode asks per foreground call in a protected scene; explicit approval is never reused', async (t) => {
  const env = setup(t, {
    defaultMode: 'smart',
    smartProtectedPolicy: 'ask',
    monitorIntervalMs: 10000,
  }, { sample: GAME_SAMPLE, answers: [allowAnswer, allowAnswer] })
  const a = agent('s5')
  const result = env.registrations.listeners.get('tools/result')[0]
  const first = execFor(a, 'computer', { action: 'left_click' }, 'scene-1')
  let decision = await pre(env.registrations)(first, allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(env.registrations.questions.length, 1)
  result(first, { isError: false, content: [] })
  const status = await env.registrations.tools[0].execute({ action: 'status' }, execFor(a, 'execution_mode', { action: 'status' }))
  assert.equal(status.permission.state, 'not-needed')
  assert.equal(status.permission.kind, undefined)

  // Still in the protected scene: the next call needs its own confirmation.
  const second = execFor(a, 'computer', { action: 'left_click' }, 'scene-2')
  decision = await pre(env.registrations)(second, allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(env.registrations.questions.length, 2)
  result(second, { isError: false, content: [] })
})

test('smart mode silently protects a protected scene without a popup', async (t) => {
  const env = setup(t, {
    defaultMode: 'smart',
    monitorIntervalMs: 10000,
  }, { answers: [backgroundAnswer] })
  const a = agent('s6')
  const result = env.registrations.listeners.get('tools/result')[0]
  const first = execFor(a, 'computer', { action: 'left_click' }, 'scene-a')
  let decision = await pre(env.registrations)(first, allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(env.registrations.questions.length, 0)
  result(first, { ok: true })
  env.setSample(GAME_SAMPLE)
  const second = execFor(a, 'computer', { action: 'left_click' }, 'scene-b')
  decision = await pre(env.registrations)(second, allowNext)
  assert.equal(decision.kind, 'deny')
  assert.equal(env.registrations.questions.length, 0)
  assert.match(decision.reason, /受保护场景/)
  assert.equal(decision.info.reason, 'protected-scene:game')
})

test('parent mode changes propagate live to inherited children', async (t) => {
  const parent = { id: 'parent', header: { delegationDepth: 0 } }
  const child = { id: 'child', header: { parentSession: 'parent', delegationDepth: 1 } }
  const sessions = { get: (id) => (id === 'parent' ? parent : id === 'child' ? child : undefined) }
  const env = setup(t, { defaultMode: 'casual' }, { sessions })
  env.registrations.listeners.get('agent/created')[0]({ agent: { session: child } })
  const section = env.registrations.sections[0]
  assert.equal(section.text({ session: child }), '')

  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'smart' })
  assert.ok(section.text({ session: child }).includes('智能'))
  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'force-background' })
  assert.ok(section.text({ session: child }).includes('强制后台'))

  // A child-level user override stops following the parent.
  await callRoute(env.route, 'set-mode', { sessionId: 'child', mode: 'foreground' })
  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'smart' })
  assert.ok(section.text({ session: child }).includes('前台'))
})

test('foreground mutex rejects a second session while the first holds the lease', async (t) => {
  const env = setup(t, { defaultMode: 'foreground' })
  const a = agent('sA')
  const b = agent('sB')
  let decision = await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  decision = await pre(env.registrations)(execFor(b, 'computer', { action: 'left_click' }), allowNext)
  assert.equal(decision.kind, 'deny')
  assert.match(decision.reason, /另一个受管会话/)

  env.registrations.listeners.get('session/event')[0](a.session, { type: 'turn/end' })
  decision = await pre(env.registrations)(execFor(b, 'computer', { action: 'left_click' }), allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
})

test('same-session foreground calls are serialized', async (t) => {
  const env = setup(t, { defaultMode: 'foreground', mutexWaitMs: 300 })
  const a = agent('sC')
  const first = execFor(a, 'computer', { action: 'left_click' }, 'call-1')
  assert.deepEqual(await pre(env.registrations)(first, allowNext), { kind: 'allow' })

  const execute = env.registrations.listeners.get('tools/execute')[0]
  let finish
  const running = execute({ ...first, signal: new AbortController().signal }, () => new Promise((resolve) => { finish = resolve }))

  const second = execFor(a, 'computer', { action: 'left_click' }, 'call-2')
  const decision = await pre(env.registrations)(second, allowNext)
  assert.equal(decision.kind, 'deny')
  assert.match(decision.reason, /已有前台动作/)

  finish({ ok: true })
  await running
  const third = execFor(a, 'computer', { action: 'left_click' }, 'call-3')
  assert.deepEqual(await pre(env.registrations)(third, allowNext), { kind: 'allow' })
})

test('an automatic Smart call is cooperatively abortable when the user becomes active', async (t) => {
  const env = setup(t, { defaultMode: 'smart', monitorIntervalMs: 10000 })
  const a = agent('sD')
  const call = execFor(a, 'computer', { action: 'left_click' }, 'call-abort')
  assert.deepEqual(await pre(env.registrations)(call, allowNext), { kind: 'allow' })
  const execute = env.registrations.listeners.get('tools/execute')[0]
  const original = new AbortController()
  const dispatchExec = { ...call, signal: original.signal }
  let release
  const running = execute(dispatchExec, () => new Promise((resolve) => { release = resolve }))
  await new Promise((resolve) => setTimeout(resolve, 20))
  assert.notEqual(dispatchExec.signal, original.signal, 'wrapper installs a cancellable signal')
  assert.equal(dispatchExec.signal.aborted, false)

  env.registrations.listeners.get('session/event')[0](a.session, { type: 'turn/end' })
  assert.equal(dispatchExec.signal.aborted, true, 'turn end aborts the in-flight automatic call')

  release({ ok: true })
  await running
})

test('rpc: loopback guard, state, set-mode, settings and diagnostics', async (t) => {
  const env = setup(t, { defaultMode: 'casual' })
  assert.equal(env.registrations.routes.length, 1)
  const route = env.registrations.routes[0]
  assert.equal(route.auth, 'anonymous')
  assert.equal(route.path, '/dsh-execution-mode')

  const state = await callRoute(route, 'state', { sessionId: 's1' })
  assert.equal(state.result.ok, true)
  assert.equal(state.result.value.mode, 'casual')
  assert.equal(state.result.value.activity, null)
  assert.equal(state.result.value.defaults.idleThresholdSec, 15)
  assert.equal(typeof state.result.value.revision, 'string')
  assert.equal(state.result.value.pending, false)
  assert.equal(state.result.value.inherited, false)

  const set = await callRoute(route, 'set-mode', { sessionId: 's1', mode: 'smart' })
  assert.equal(set.result.ok, true)
  assert.equal(set.result.value.mode, 'smart')
  assert.equal(typeof set.result.value.revision, 'string')
  assert.equal(set.result.value.pending, false)
  const smartState = await callRoute(route, 'state', { sessionId: 's1' })
  assert.equal(smartState.result.value.mode, 'smart')
  assert.equal(smartState.result.value.activity.level, 'idle')
  assert.equal(smartState.result.value.activity.inputEvents, 0)

  const saved = await callRoute(route, 'save-settings', { settings: { idleThresholdSec: 12, protectGames: false } })
  assert.equal(saved.result.value.idleThresholdSec, 12)
  assert.equal(saved.result.value.protectGames, false)

  const diagnostics = await callRoute(route, 'diagnostics', { limit: 5 })
  assert.equal(diagnostics.result.ok, true)
  assert.ok(diagnostics.result.value.log.length >= 1)

  const remote = await callRoute(route, 'state', { sessionId: 's1' }, '10.0.0.5')
  assert.equal(remote.status, 403)
})

test('live mode switch applies to the next call and the next prompt assembly', async (t) => {
  const session = { id: 'live', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'live' ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'force-background' }, { sessions })
  const a = { session }
  let decision = await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext)
  assert.equal(decision.kind, 'deny')

  const switched = await callRoute(env.route, 'set-mode', { sessionId: 'live', mode: 'foreground' })
  assert.equal(switched.result.ok, true)
  assert.equal(typeof switched.result.value.revision, 'string')
  assert.equal(switched.result.value.pending, false)
  decision = await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  const foregroundPrompt = env.registrations.sections[0].text({ session })
  assert.ok(foregroundPrompt.includes('前台'))
  assert.ok(foregroundPrompt.includes('明确需要前台的调用直接执行'))
  assert.ok(!foregroundPrompt.includes('## 自主模式'), 'execution section never carries autonomy')

  await callRoute(env.route, 'set-mode', { sessionId: 'live', mode: 'force-background' })
  decision = await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext)
  assert.equal(decision.kind, 'deny')
  const forcedPrompt = env.registrations.sections[0].text({ session })
  assert.ok(forcedPrompt.includes('强制后台'))
  assert.ok(forcedPrompt.includes('不请求前台许可'))
})

test('modeRevision invalidates an open confirmation and prevents an old grant', async (t) => {
  let resolveAsk
  const session = { id: 'stale', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'stale' ? session : undefined), list: () => [session] }
  const env = setup(t, {
    defaultMode: 'smart',
    smartProtectedPolicy: 'ask',
    monitorIntervalMs: 10000,
  }, {
    sample: GAME_SAMPLE,
    sessions,
    answers: [() => new Promise((resolve) => { resolveAsk = resolve })],
  })
  const a = { session }
  const pending = pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(env.registrations.questions.length, 1)
  assert.equal(env.registrations.questions[0].signal.aborted, false)

  const switched = await callRoute(env.route, 'set-mode', { sessionId: 'stale', mode: 'force-background' })
  assert.equal(switched.result.ok, true)
  assert.equal(env.registrations.questions[0].signal.aborted, true)

  resolveAsk(allowAnswer)
  const decision = await pending
  assert.equal(decision.kind, 'cancel')
  const state = await callRoute(env.route, 'state', { sessionId: 'stale' })
  assert.equal(state.result.value.permission.state, 'none')
  assert.equal(state.result.value.mode, 'force-background')
})

test('mode switch aborts in-flight foreground work and reports pending', async (t) => {
  const session = { id: 'inflight', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'inflight' ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'foreground' }, { sessions })
  const a = { session }
  const call = execFor(a, 'computer', { action: 'left_click' }, 'call-inflight')
  assert.deepEqual(await pre(env.registrations)(call, allowNext), { kind: 'allow' })
  const execute = env.registrations.listeners.get('tools/execute')[0]
  const dispatchExec = { ...call, signal: new AbortController().signal }
  let release
  const running = execute(dispatchExec, () => new Promise((resolve) => { release = resolve }))

  const switched = await callRoute(env.route, 'set-mode', { sessionId: 'inflight', mode: 'smart' })
  assert.equal(switched.result.ok, true)
  assert.equal(switched.result.value.pending, true)
  assert.equal(dispatchExec.signal.aborted, true)

  const finalResult = { isError: false, content: [] }
  release(finalResult)
  await running
  env.registrations.listeners.get('tools/result')[0](call, finalResult)
  const state = await callRoute(env.route, 'state', { sessionId: 'inflight' })
  assert.equal(state.result.value.pending, false)
  const diagnostics = await callRoute(env.route, 'diagnostics', { limit: 50 })
  const outcome = diagnostics.result.value.log.find((entry) => entry.call === call.callId && entry.decision === 'call-completed')
  assert.equal(outcome.resultStatus, 'success', 'the actual final result wins when dispatch had already started')
  assert.equal(outcome.dispatchStarted, true)
  assert.equal(outcome.abortReason, 'mode-changed')
})

test('a stale or cancelled permit never reaches the downstream tool body', async (t) => {
  const session = { id: 'pre-dispatch', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === session.id ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'background-first' }, { sessions, answers: [allowAnswer] })
  const a = { session }
  const call = execFor(a, 'computer', { action: 'left_click' }, 'pre-dispatch-1')
  assert.deepEqual(await pre(env.registrations)(call, allowNext), { kind: 'allow' })

  await callRoute(env.route, 'set-mode', { sessionId: session.id, mode: 'force-background' })
  const execute = env.registrations.listeners.get('tools/execute')[0]
  const original = new AbortController()
  const dispatchExec = { ...call, signal: original.signal }
  let dispatchCount = 0
  const result = await execute(dispatchExec, async () => {
    dispatchCount += 1
    return { isError: false, content: [] }
  })
  assert.equal(dispatchCount, 0, 'mode change cancels before the tool body')
  assert.equal(result.isError, true)
  assert.equal(result.error.info.code, 'EXECUTION_MODE_FOREGROUND_BLOCKED')
  assert.equal(dispatchExec.signal, original.signal, 'the wrapper restores the caller signal')
  env.registrations.listeners.get('tools/result')[0](call, result)
  const diagnostics = await callRoute(env.route, 'diagnostics', { limit: 50 })
  const ended = diagnostics.result.value.log.find((entry) => entry.call === call.callId && entry.decision === 'call-aborted')
  assert.ok(ended, 'the final Host result records the pre-dispatch cancellation')
  assert.equal(ended.resultStatus, 'error')
  assert.equal(ended.dispatchStarted, false)
})

test('subagents inherit live and cannot switch their own mode', async (t) => {
  const parent = { id: 'parent', header: { delegationDepth: 0 } }
  const child = { id: 'child', header: { parentSession: 'parent', delegationDepth: 1 } }
  const sessions = {
    get: (id) => (id === 'parent' ? parent : id === 'child' ? child : undefined),
    list: () => [parent, child],
  }
  const env = setup(t, { defaultMode: 'casual' }, { sessions })
  env.registrations.listeners.get('agent/created')[0]({ agent: { session: child } })

  let state = await callRoute(env.route, 'state', { sessionId: 'child' })
  assert.equal(state.result.value.inherited, true)
  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'smart' })
  state = await callRoute(env.route, 'state', { sessionId: 'child' })
  assert.equal(state.result.value.mode, 'smart')

  const rejected = await callRoute(env.route, 'set-mode', { sessionId: 'child', mode: 'foreground' })
  assert.equal(rejected.result.ok, false)
  assert.equal(rejected.result.error.code, 'subagent-inherits')

  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'force-background' })
  state = await callRoute(env.route, 'state', { sessionId: 'child' })
  assert.equal(state.result.value.mode, 'force-background')
  const childPrompt = env.registrations.sections[0].text({ session: child })
  assert.ok(childPrompt.includes('强制后台'))
  assert.ok(!childPrompt.includes('## 自主模式'))

  // A parent change revokes a child foreground lease held before it.
  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'foreground' })
  assert.deepEqual(await pre(env.registrations)(execFor({ session: child }, 'computer', { action: 'left_click' }), allowNext), { kind: 'allow' })
  let childState = await callRoute(env.route, 'state', { sessionId: 'child' })
  assert.equal(childState.result.value.permission.state, 'granted')
  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'force-background' })
  childState = await callRoute(env.route, 'state', { sessionId: 'child' })
  assert.equal(childState.result.value.permission.state, 'none')
})

test('forks snapshot the parent mode and remain independent', async (t) => {
  const parent = { id: 'parent', header: { delegationDepth: 0 } }
  const fork = { id: 'fork', header: { parentSession: 'parent', delegationDepth: 0 } }
  const sessions = {
    get: (id) => (id === 'parent' ? parent : id === 'fork' ? fork : undefined),
    list: () => [parent, fork],
  }
  const env = setup(t, { defaultMode: 'casual' }, { sessions })
  env.registrations.listeners.get('agent/created')[0]({ agent: { session: fork } })
  let state = await callRoute(env.route, 'state', { sessionId: 'fork' })
  assert.equal(state.result.value.inherited, false)
  assert.equal(state.result.value.mode, 'casual')

  await callRoute(env.route, 'set-mode', { sessionId: 'fork', mode: 'foreground' })
  assert.deepEqual(await pre(env.registrations)(execFor({ session: fork }, 'computer', { action: 'left_click' }), allowNext), { kind: 'allow' })
  state = await callRoute(env.route, 'state', { sessionId: 'fork' })
  assert.equal(state.result.value.permission.state, 'granted')

  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'smart' })
  state = await callRoute(env.route, 'state', { sessionId: 'fork' })
  assert.equal(state.result.value.inherited, false)
  assert.equal(state.result.value.mode, 'foreground')
  assert.equal(state.result.value.permission.state, 'granted')
})

test('changing the default mode invalidates existing temporary grants', async (t) => {
  const session = { id: 'defaults', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'defaults' ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'foreground' }, { sessions })
  const a = { session }
  assert.deepEqual(await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext), { kind: 'allow' })
  let state = await callRoute(env.route, 'state', { sessionId: 'defaults' })
  assert.equal(state.result.value.permission.state, 'granted')

  await callRoute(env.route, 'save-settings', { settings: { defaultMode: 'smart' } })
  state = await callRoute(env.route, 'state', { sessionId: 'defaults' })
  assert.equal(state.result.value.mode, 'smart')
  assert.equal(state.result.value.permission.state, 'none')
})

test('a parent mode change invalidates a child confirmation', async (t) => {
  let resolveAsk
  const parent = { id: 'parent', header: { delegationDepth: 0 } }
  const child = { id: 'child', header: { parentSession: 'parent', delegationDepth: 1 } }
  const sessions = {
    get: (id) => (id === 'parent' ? parent : id === 'child' ? child : undefined),
    list: () => [parent, child],
  }
  const env = setup(t, {
    defaultMode: 'smart',
    smartProtectedPolicy: 'ask',
    monitorIntervalMs: 10000,
  }, {
    sample: GAME_SAMPLE,
    sessions,
    answers: [() => new Promise((resolve) => { resolveAsk = resolve })],
  })
  env.registrations.listeners.get('agent/created')[0]({ agent: { session: child } })
  const pending = pre(env.registrations)(execFor({ session: child }, 'computer', { action: 'left_click' }), allowNext)
  await new Promise((resolve) => setTimeout(resolve, 10))
  assert.equal(env.registrations.questions.length, 1)
  assert.equal(env.registrations.questions[0].signal.aborted, false)

  await callRoute(env.route, 'set-mode', { sessionId: 'parent', mode: 'force-background' })
  assert.equal(env.registrations.questions[0].signal.aborted, true)
  resolveAsk(allowAnswer)
  const decision = await pending
  assert.equal(decision.kind, 'cancel')
})

test('re-selecting the same mode keeps the current grant', async (t) => {
  const session = { id: 'same', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'same' ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'foreground' }, { sessions })
  const a = { session }
  assert.deepEqual(await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext), { kind: 'allow' })
  let state = await callRoute(env.route, 'state', { sessionId: 'same' })
  assert.equal(state.result.value.permission.state, 'granted')
  const revisionBefore = state.result.value.revision
  const same = await callRoute(env.route, 'set-mode', { sessionId: 'same', mode: 'foreground' })
  assert.equal(same.result.ok, true)
  assert.equal(same.result.value.revision, revisionBefore)
  state = await callRoute(env.route, 'state', { sessionId: 'same' })
  assert.equal(state.result.value.permission.state, 'granted')
})

test('a subagent cannot fall back to its own stored user override', async (t) => {
  const child = { id: 'child', header: { parentSession: 'missing-parent', delegationDepth: 1 } }
  const sessions = { get: (id) => (id === 'child' ? child : undefined), list: () => [child] }
  const env = setup(t, { defaultMode: 'casual' }, {
    sessions,
    seed: { sessions: { child: { mode: 'foreground', source: 'user' } } },
  })
  const state = await callRoute(env.route, 'state', { sessionId: 'child' })
  assert.equal(state.result.value.inherited, true)
  assert.equal(state.result.value.mode, 'casual')
})

test('prompt assembly resolves the session on both DSH context shapes', async (t) => {
  const { registrations } = setup(t, { defaultMode: 'force-background' })
  const session = { id: 's-shape', header: { delegationDepth: 0 } }
  const text = registrations.sections[0].text
  // 0.2.3: explicit session. 0.2.2: { agent, scope: agent } only.
  assert.ok(text({ session }).includes('强制后台'))
  assert.ok(text({ agent: { session } }).includes('强制后台'))
  assert.ok(text({ scope: { session } }).includes('强制后台'))
  // No session at all falls back to the configured default mode.
  assert.ok(text({}).includes('强制后台'))

  const casual = setup(t, { defaultMode: 'casual' })
  assert.equal(casual.registrations.sections[0].text({}), '')
  assert.equal(casual.registrations.sections[0].text({ agent: { session } }), '')
})

test('a subagent is detected through delegationDepth and the depth fallback', async (t) => {
  const parent = { id: 'p-depth', header: { delegationDepth: 0 } }
  const byDelegation = { id: 'c-depth', header: { parentSession: 'p-depth', delegationDepth: 1 } }
  const byLegacyDepth = { id: 'c-legacy', header: { parentSession: 'p-depth', depth: 1 } }
  const sessions = {
    get: (id) => (id === 'p-depth' ? parent : id === 'c-depth' ? byDelegation : id === 'c-legacy' ? byLegacyDepth : undefined),
    list: () => [parent, byDelegation, byLegacyDepth],
  }
  const env = setup(t, { defaultMode: 'casual' }, { sessions })
  await callRoute(env.route, 'set-mode', { sessionId: 'p-depth', mode: 'force-background' })
  for (const id of ['c-depth', 'c-legacy']) {
    const state = await callRoute(env.route, 'state', { sessionId: id })
    assert.equal(state.result.value.inherited, true, `${id} should inherit`)
    assert.equal(state.result.value.mode, 'force-background')
  }
})

test('execution and autonomy switch independently', async (t) => {
  const session = { id: 'two-axis', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'two-axis' ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'foreground', defaultAutonomy: 'your-call' }, { sessions })
  const a = { session }

  let state = await callRoute(env.route, 'state', { sessionId: 'two-axis' })
  assert.equal(state.result.value.mode, 'foreground')
  assert.equal(state.result.value.autonomy, 'your-call')
  assert.equal(state.result.value.autonomies.length, 4)

  // A foreground grant exists before the autonomy switch.
  assert.deepEqual(await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext), { kind: 'allow' })
  state = await callRoute(env.route, 'state', { sessionId: 'two-axis' })
  assert.equal(state.result.value.permission.state, 'granted')
  const revision = state.result.value.revision

  // Autonomy changes only the prompt axis: no revision bump, no lease loss.
  const switched = await callRoute(env.route, 'set-autonomy', { sessionId: 'two-axis', autonomy: 'autopilot' })
  assert.equal(switched.result.ok, true)
  assert.equal(switched.result.value.autonomy, 'autopilot')
  assert.equal(switched.result.value.revision, revision)
  state = await callRoute(env.route, 'state', { sessionId: 'two-axis' })
  assert.equal(state.result.value.mode, 'foreground')
  assert.equal(state.result.value.autonomy, 'autopilot')
  assert.equal(state.result.value.permission.state, 'granted')
  assert.ok(env.registrations.sections[1].text({ session }).includes('无人值守'))

  // Execution changes leave autonomy alone.
  await callRoute(env.route, 'set-mode', { sessionId: 'two-axis', mode: 'background-first' })
  state = await callRoute(env.route, 'state', { sessionId: 'two-axis' })
  assert.equal(state.result.value.mode, 'background-first')
  assert.equal(state.result.value.autonomy, 'autopilot')
  assert.equal(state.result.value.permission.state, 'none')

  await callRoute(env.route, 'set-autonomy', { sessionId: 'two-axis', autonomy: 'native' })
  state = await callRoute(env.route, 'state', { sessionId: 'two-axis' })
  assert.equal(state.result.value.mode, 'background-first')
  assert.equal(state.result.value.autonomy, 'native')
  assert.equal(env.registrations.sections[1].text({ session }), '')
})

test('subagents inherit autonomy live and cannot switch it', async (t) => {
  const parent = { id: 'p-autonomy', header: { delegationDepth: 0 } }
  const child = { id: 'c-autonomy', header: { parentSession: 'p-autonomy', delegationDepth: 1 } }
  const sessions = {
    get: (id) => (id === 'p-autonomy' ? parent : id === 'c-autonomy' ? child : undefined),
    list: () => [parent, child],
  }
  const env = setup(t, { defaultMode: 'casual', defaultAutonomy: 'your-call' }, { sessions })
  env.registrations.listeners.get('agent/created')[0]({ agent: { session: child } })

  let state = await callRoute(env.route, 'state', { sessionId: 'c-autonomy' })
  assert.equal(state.result.value.inherited, true)
  assert.equal(state.result.value.autonomy, 'your-call')

  await callRoute(env.route, 'set-autonomy', { sessionId: 'p-autonomy', autonomy: 'autopilot' })
  state = await callRoute(env.route, 'state', { sessionId: 'c-autonomy' })
  assert.equal(state.result.value.autonomy, 'autopilot')
  assert.ok(env.registrations.sections[1].text({ session: child }).includes('无人值守'))

  const rejected = await callRoute(env.route, 'set-autonomy', { sessionId: 'c-autonomy', autonomy: 'native' })
  assert.equal(rejected.result.ok, false)
  assert.equal(rejected.result.error.code, 'subagent-inherits')

  await callRoute(env.route, 'set-autonomy', { sessionId: 'p-autonomy', autonomy: 'native' })
  state = await callRoute(env.route, 'state', { sessionId: 'c-autonomy' })
  assert.equal(state.result.value.autonomy, 'native')
  assert.equal(env.registrations.sections[1].text({ session: child }), '')
})

test('casual + native is the only fully transparent combination', async (t) => {
  const session = { id: 'transparent', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'transparent' ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'casual', defaultAutonomy: 'native' }, { sessions })
  assert.equal(env.registrations.sections[0].text({ session }), '')
  assert.equal(env.registrations.sections[1].text({ session }), '')
  assert.equal(env.registrations.toolOptions[0].when({ agent: { session } }), false)

  await callRoute(env.route, 'set-autonomy', { sessionId: 'transparent', autonomy: 'your-call' })
  assert.equal(env.registrations.sections[0].text({ session }), '')
  assert.ok(env.registrations.sections[1].text({ session }).includes('## 自主模式'))
})

test('reporting switches independently and never revokes a foreground lease', async (t) => {
  const session = { id: 'three-axis', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'three-axis' ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'foreground', defaultAutonomy: 'your-call', defaultReporting: 'quiet' }, { sessions })
  const a = { session }

  let state = await callRoute(env.route, 'state', { sessionId: 'three-axis' })
  assert.equal(state.result.value.reporting, 'quiet')
  assert.equal(state.result.value.reportings.length, 2)

  assert.deepEqual(await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }), allowNext), { kind: 'allow' })
  state = await callRoute(env.route, 'state', { sessionId: 'three-axis' })
  assert.equal(state.result.value.permission.state, 'granted')
  const revision = state.result.value.revision

  const switched = await callRoute(env.route, 'set-reporting', { sessionId: 'three-axis', reporting: 'talkative' })
  assert.equal(switched.result.ok, true)
  assert.equal(switched.result.value.reporting, 'talkative')
  assert.equal(switched.result.value.revision, revision)
  state = await callRoute(env.route, 'state', { sessionId: 'three-axis' })
  assert.equal(state.result.value.mode, 'foreground')
  assert.equal(state.result.value.autonomy, 'your-call')
  assert.equal(state.result.value.reporting, 'talkative')
  assert.equal(state.result.value.permission.state, 'granted')
  assert.ok(env.registrations.sections[2].text({ session }).includes('话痨'))

  await callRoute(env.route, 'set-mode', { sessionId: 'three-axis', mode: 'smart' })
  state = await callRoute(env.route, 'state', { sessionId: 'three-axis' })
  assert.equal(state.result.value.reporting, 'talkative')
})

test('subagents inherit reporting live and cannot switch it', async (t) => {
  const parent = { id: 'p-report', header: { delegationDepth: 0 } }
  const child = { id: 'c-report', header: { parentSession: 'p-report', delegationDepth: 1 } }
  const sessions = {
    get: (id) => (id === 'p-report' ? parent : id === 'c-report' ? child : undefined),
    list: () => [parent, child],
  }
  const env = setup(t, { defaultMode: 'casual', defaultAutonomy: 'native', defaultReporting: 'quiet' }, { sessions })
  env.registrations.listeners.get('agent/created')[0]({ agent: { session: child } })

  let state = await callRoute(env.route, 'state', { sessionId: 'c-report' })
  assert.equal(state.result.value.reporting, 'quiet')

  await callRoute(env.route, 'set-reporting', { sessionId: 'p-report', reporting: 'talkative' })
  state = await callRoute(env.route, 'state', { sessionId: 'c-report' })
  assert.equal(state.result.value.reporting, 'talkative')
  assert.ok(env.registrations.sections[2].text({ session: child }).includes('话痨'))

  const rejected = await callRoute(env.route, 'set-reporting', { sessionId: 'c-report', reporting: 'quiet' })
  assert.equal(rejected.result.ok, false)
  assert.equal(rejected.result.error.code, 'subagent-inherits')
})

test('rpc rejects cross-site origins and writes to unknown sessions', async (t) => {
  const session = { id: 'rpc-live', header: { delegationDepth: 0 } }
  const sessions = { get: (id) => (id === 'rpc-live' ? session : undefined), list: () => [session] }
  const env = setup(t, { defaultMode: 'casual' }, { sessions })

  const crossSite = await callRoute(env.route, 'state', { sessionId: 'rpc-live' }, '127.0.0.1', {
    host: '127.0.0.1:59772',
    origin: 'http://evil.example',
  })
  assert.equal(crossSite.status, 403)

  const sameSite = await callRoute(env.route, 'state', { sessionId: 'rpc-live' }, '127.0.0.1', {
    host: '127.0.0.1:59772',
    origin: 'http://127.0.0.1:59772',
  })
  assert.equal(sameSite.status, 200)
  assert.equal(sameSite.result.ok, true)

  const unknown = await callRoute(env.route, 'set-mode', { sessionId: 'not-live', mode: 'smart' })
  assert.equal(unknown.result.ok, false)
  assert.equal(unknown.result.error.code, 'unknown-session')
})

test('a task denial blocks every later foreground tool without a second popup', async (t) => {
  const parent = { id: 'deny-parent', header: { delegationDepth: 0 } }
  const child = { id: 'deny-child', header: { parentSession: 'deny-parent', delegationDepth: 1 } }
  const sessions = {
    get: (id) => (id === 'deny-parent' ? parent : id === 'deny-child' ? child : undefined),
    list: () => [parent, child],
  }
  const env = setup(t, { defaultMode: 'background-first' }, { sessions, answers: [backgroundAnswer, allowAnswer] })
  env.registrations.listeners.get('agent/created')[0]({ agent: { session: child } })
  const a = { session: parent }
  const first = execFor(a, 'computer', { action: 'left_click' }, 'deny-1')
  let decision = await pre(env.registrations)(first, allowNext)
  assert.equal(decision.kind, 'deny')
  assert.equal(env.registrations.questions.length, 1)
  assert.match(decision.reason, /继续后台/)

  // A different tool and different parameters cannot bypass the decision.
  decision = await pre(env.registrations)(execFor(a, 'windows', { action: 'focus' }, 'deny-2'), allowNext)
  assert.equal(decision.kind, 'deny')
  assert.equal(env.registrations.questions.length, 1)
  assert.equal(decision.info.reason, 'task-denied')

  // A subagent shares the root task denial and cannot re-ask.
  decision = await pre(env.registrations)(execFor({ session: child }, 'computer', { action: 'left_click' }, 'deny-child-1'), allowNext)
  assert.equal(decision.kind, 'deny')
  assert.equal(env.registrations.questions.length, 1)
  assert.equal(decision.info.reason, 'task-denied')

  // Task end clears it; a fresh task may ask again.
  env.registrations.listeners.get('session/event')[0](parent, { type: 'turn/end' })
  decision = await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }, 'deny-3'), allowNext)
  assert.equal(decision.kind, 'allow')
  assert.equal(env.registrations.questions.length, 2)
})

test('an allowed call that is never dispatched releases its reservation at task end', async (t) => {
  const env = setup(t, { defaultMode: 'foreground', mutexWaitMs: 100 })
  const a = agent('reserve-a')
  const b = agent('reserve-b')
  const call = execFor(a, 'computer', { action: 'left_click' }, 'reserve-1')
  assert.deepEqual(await pre(env.registrations)(call, allowNext), { kind: 'allow' })
  // The reservation blocks another session while the call is pending...
  let decision = await pre(env.registrations)(execFor(b, 'computer', { action: 'left_click' }, 'reserve-2'), allowNext)
  assert.equal(decision.kind, 'deny')
  // ...but it is not a permanent resource lock: task end releases it.
  env.registrations.listeners.get('session/event')[0](a.session, { type: 'turn/end' })
  decision = await pre(env.registrations)(execFor(b, 'computer', { action: 'left_click' }, 'reserve-3'), allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
})

test('unattended known foreground work runs directly without a popup', async (t) => {
  const env = setup(t, { defaultMode: 'smart', monitorIntervalMs: 10000 }, { sample: { ok: true, idleMs: 120000, process: 'Code', title: 'main.js', fullscreen: false } })
  const a = agent('idle-run')
  const decision = await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }, 'idle-1'), allowNext)
  assert.deepEqual(decision, { kind: 'allow' })
  assert.equal(env.registrations.questions.length, 0)
})

test('windowed game, media playback and a camera call are silently protected', async (t) => {
  const samples = [
    { ok: true, idleMs: 2000, process: 'cs2', title: 'Counter-Strike 2', fullscreen: false, coverRatio: 0.92 },
    { ok: true, idleMs: 2000, process: 'chrome', title: 'YouTube', fullscreen: true, media: { playing: true, app: 'Chrome' } },
    { ok: true, idleMs: 2000, process: 'teams', title: 'Weekly sync', fullscreen: false, camInUse: true, camApps: ['teams'] },
  ]
  for (const [index, sample] of samples.entries()) {
    const env = setup(t, { defaultMode: 'smart', monitorIntervalMs: 10000 }, { sample })
    const a = agent('scene-' + index)
    const decision = await pre(env.registrations)(execFor(a, 'computer', { action: 'left_click' }, 'scene-call-' + index), allowNext)
    assert.equal(decision.kind, 'deny', 'sample ' + index + ' is protected')
    assert.equal(env.registrations.questions.length, 0, 'sample ' + index + ' never pops up')
    assert.match(decision.reason, /受保护场景/)
  }
})

test('detection failure and unknown risk skip without repeated popups', async (t) => {
  const failed = setup(t, { defaultMode: 'smart', monitorIntervalMs: 10000 }, { sample: { ok: false, error: 'probe down' } })
  let decision = await pre(failed.registrations)(execFor(agent('detect-a'), 'computer', { action: 'left_click' }, 'detect-1'), allowNext)
  assert.equal(decision.kind, 'deny')
  assert.equal(failed.registrations.questions.length, 0)
  assert.match(decision.reason, /检测失败/)
  decision = await pre(failed.registrations)(execFor(agent('detect-a'), 'windows', { action: 'focus' }, 'detect-2'), allowNext)
  assert.equal(decision.kind, 'deny')
  assert.equal(failed.registrations.questions.length, 0)

  const unknown = setup(t, { defaultMode: 'smart', monitorIntervalMs: 10000 })
  decision = await pre(unknown.registrations)(execFor(agent('unknown-a'), 'mcp__unknown__act', { x: 1, y: 2 }, 'unknown-1'), allowNext)
  assert.equal(decision.kind, 'deny')
  decision = await pre(unknown.registrations)(execFor(agent('unknown-a'), 'mcp__unknown__other', { windowTitle: 'x' }, 'unknown-2'), allowNext)
  assert.equal(decision.kind, 'deny')
  assert.equal(unknown.registrations.questions.length, 0)
})

test('proactive permission requests are removed; only a concrete foreground call asks', async (t) => {
  const previous = globalThis.__dshExecutionModeWincu
  globalThis.__dshExecutionModeWincu = { desktopTarget: 'quiet', workMode: 'quiet', available: true }
  try {
    const env = setup(t, { defaultMode: 'background-first' }, { answers: [allowAnswer] })
    const a = agent('dialog-a')
    const definition = env.registrations.tools[0]
    assert.deepEqual(definition.parameters.properties.action.enum, ['status'])

    const premature = { action: 'request_foreground' }
    const status = await definition.execute(premature, execFor(a, 'execution_mode', premature, 'dialog-status'))
    assert.equal(status.ok, false)
    assert.match(status.advice, /不提供预先申请/)
    assert.equal(env.registrations.questions.length, 0)

    const call = execFor(a, 'mcp__wincu__windows_computer_use_launch_app', { target: 'notepad', desktop: 'current' }, 'dialog-1')
    assert.deepEqual(await pre(env.registrations)(call, allowNext), { kind: 'allow' })
    assert.equal(env.registrations.questions.length, 1)
    const text = env.registrations.questions[0].questions[0].question
    assert.match(text, /launch_app/)
    assert.match(text, /仅授权当前这一次调用/)
    assert.match(text, /本任务有限前台许可/)
    assert.match(text, /分类依据/)
    assert.match(text, /后台替代/)
    assert.doesNotMatch(text, /当前任务内有效/)
  } finally {
    if (previous === undefined) delete globalThis.__dshExecutionModeWincu
    else globalThis.__dshExecutionModeWincu = previous
  }
})

test('diagnostics correlate risk, evidence, dispatch and final result without titles', async (t) => {
  const env = setup(t, { defaultMode: 'foreground' }, { sample: { ok: true, idleMs: 1000, process: 'Code', title: 'SECRET-PRIVATE-TITLE', fullscreen: false } })
  const a = agent('diag-a')
  const call = execFor(a, 'computer', { action: 'left_click' }, 'diag-1')
  assert.deepEqual(await pre(env.registrations)(call, allowNext), { kind: 'allow' })
  const execute = env.registrations.listeners.get('tools/execute')[0]
  const finalResult = { isError: false, content: [], value: { ok: true } }
  await execute({ ...call, signal: new AbortController().signal }, async () => finalResult)
  env.registrations.listeners.get('tools/result')[0](call, finalResult)

  const diagnostics = await callRoute(env.route, 'diagnostics', { limit: 50 })
  assert.equal(diagnostics.result.ok, true)
  const log = diagnostics.result.value.log
  const allow = log.find((entry) => entry.decision === 'allow' && entry.call === 'diag-1')
  assert.ok(allow, 'the allow entry carries the call id')
  assert.equal(allow.tool, 'computer')
  assert.equal(allow.risk, 'foreground')
  assert.ok(allow.evidence)
  assert.equal(allow.purpose, 'dispatch')
  const completed = log.find((entry) => entry.decision === 'call-completed' && entry.call === 'diag-1')
  assert.ok(completed, 'the final Host result is correlated to the same call')
  assert.equal(completed.resultStatus, 'success')
  assert.equal(completed.dispatchStarted, true)
  assert.equal(completed.actualChannel, 'unreported', 'static prediction is not presented as observed runtime telemetry')
  assert.equal(JSON.stringify(log).includes('SECRET-PRIVATE-TITLE'), false, 'window titles are never logged')
})

test('wincu strict background calls bypass confirmation in every execution mode', async (t) => {
  const previous = globalThis.__dshExecutionModeWincu
  globalThis.__dshExecutionModeWincu = { desktopTarget: 'quiet', workMode: 'quiet', available: true }
  try {
    const calls = [
      ['click', { elementId: 'uia-1', dispatch: 'background' }],
      ['double_click', { elementId: 'uia-1', dispatch: 'background' }],
      ['keypress', { keys: ['a'], dispatch: 'background' }],
      ['type_text', { text: 'a', method: 'background', nativeWindowHandle: 1 }],
      ['set_value', { elementId: 'uia-1', value: 'x', fallbackType: false }],
      ['invoke', { elementId: 'uia-1', fallbackClick: false }],
      ['invoke', { elementId: 'uia-1', action: 'expand' }],
      ['close_window', { nativeWindowHandle: 1, activate: true }],
      ['launch_app', { target: 'notepad', desktop: 'background' }],
      ['click', { elementId: 't1:57' }],
      ['set_value', { elementId: 'new-tab', value: 'https://example.com' }],
      ['click', { elementId: 'b1:library-bookmarks' }],
    ]
    for (const mode of ['smart', 'background-first', 'force-background']) {
      const env = setup(t, { defaultMode: mode }, { sample: { ok: true, idleMs: 120000, process: 'Code', title: 'main.js', fullscreen: false } })
      const a = agent('wcu-' + mode)
      for (const [index, [name, args]] of calls.entries()) {
        const decision = await pre(env.registrations)(execFor(a, 'mcp__wincu__windows_computer_use_' + name, args, mode + '-' + index), allowNext)
        assert.deepEqual(decision, { kind: 'allow' }, mode + ' ' + name)
      }
      assert.equal(env.registrations.questions.length, 0, mode + ' never asks for strict background calls')
      const diagnostics = await callRoute(env.route, 'diagnostics', { limit: 50 })
      const entry = diagnostics.result.value.log.find((item) => item.decision === 'background' && item.channel === 'desktop' && String(item.tool).includes('windows_computer_use_click'))
      assert.ok(entry, 'the background decision is logged')
      assert.equal(entry.channel, 'desktop')
      assert.equal(entry.fallback, 'none')
      assert.ok(['quiet', 'fast', 'hyperv', 'unknown'].includes(entry.wincu))
    }
  } finally {
    if (previous === undefined) delete globalThis.__dshExecutionModeWincu
    else globalThis.__dshExecutionModeWincu = previous
  }
})

test('wincu conditional upgrades do not ask; explicit foreground routes do', async (t) => {
  const previous = globalThis.__dshExecutionModeWincu
  globalThis.__dshExecutionModeWincu = { desktopTarget: 'quiet', workMode: 'quiet', available: true }
  try {
    const quiet = setup(t, { defaultMode: 'background-first' }, { answers: [allowAnswer] })
    let decision = await pre(quiet.registrations)(execFor(agent('wcu-upgrade'), 'mcp__wincu__windows_computer_use_click', { elementId: 'uia-1' }, 'upgrade-1'), allowNext)
    assert.equal(decision.kind, 'deny')
    assert.equal(quiet.registrations.questions.length, 0, 'conditional fallback is never escalated into a permission prompt')

    decision = await pre(quiet.registrations)(execFor(agent('wcu-background'), 'mcp__wincu__windows_computer_use_click', { elementId: 'uia-1', dispatch: 'background' }, 'background-1'), allowNext)
    assert.deepEqual(decision, { kind: 'allow' })
    assert.equal(quiet.registrations.questions.length, 0, 'strict background is admitted')

    const forced = setup(t, { defaultMode: 'force-background' })
    decision = await pre(forced.registrations)(execFor(agent('wcu-force'), 'mcp__wincu__windows_computer_use_click', { elementId: 'uia-1', dispatch: 'foreground' }, 'force-1'), allowNext)
    assert.equal(decision.kind, 'deny')
    assert.equal(forced.registrations.questions.length, 0)

    const fastPrevious = globalThis.__dshExecutionModeWincu
    globalThis.__dshExecutionModeWincu = { desktopTarget: 'fast', workMode: 'fast', available: true }
    const fast = setup(t, { defaultMode: 'background-first' }, { answers: [backgroundAnswer] })
    decision = await pre(fast.registrations)(execFor(agent('wcu-fast'), 'mcp__wincu__windows_computer_use_set_value', { elementId: 'uia-1', value: 'x', fallbackType: false }, 'fast-1'), allowNext)
    assert.equal(decision.kind, 'deny')
    assert.equal(fast.registrations.questions.length, 1, 'fast mode deterministically turns the call into foreground input')
    globalThis.__dshExecutionModeWincu = fastPrevious
  } finally {
    if (previous === undefined) delete globalThis.__dshExecutionModeWincu
    else globalThis.__dshExecutionModeWincu = previous
  }
})

test('wincu isolated VM calls do not borrow this desktop', async (t) => {
  const previous = globalThis.__dshExecutionModeWincu
  globalThis.__dshExecutionModeWincu = { desktopTarget: 'hyperv', vmBackend: 'hyperv' }
  try {
    const env = setup(t, { defaultMode: 'force-background' })
    const a = agent('wcu-vm')
    const decision = await pre(env.registrations)(execFor(a, 'mcp__wincu__windows_computer_use_click', { x: 10, y: 20 }, 'vm-1'), allowNext)
    assert.deepEqual(decision, { kind: 'allow' })
    assert.equal(env.registrations.questions.length, 0)
  } finally {
    if (previous === undefined) delete globalThis.__dshExecutionModeWincu
    else globalThis.__dshExecutionModeWincu = previous
  }
})

test('state and diagnostics expose the read-only Yu-tao-Li version and work mode', async (t) => {
  const env = setup(t, { defaultMode: 'foreground' })
  const state = await callRoute(env.route, 'state', { sessionId: 's1' })
  assert.equal(state.result.ok, true)
  assert.equal(typeof state.result.value.wincu, 'object')
  assert.ok(['quiet', 'fast', 'hyperv', 'unknown'].includes(state.result.value.wincu.workMode))
  const diagnostics = await callRoute(env.route, 'diagnostics', { limit: 10 })
  assert.equal(diagnostics.result.ok, true)
  assert.equal(typeof diagnostics.result.value.wincu, 'object')
})

/* ------------------------------------------------------------------ */
/* Helpers                                                             */
/* ------------------------------------------------------------------ */

function callRoute(route, endpoint, payload, remoteAddress = '127.0.0.1', extraHeaders = {}) {
  const body = JSON.stringify({ type: 'client-request', rpcId: 'r1', method: endpoint, payload })
  const listeners = {}
  const request = {
    method: 'POST',
    url: `/dsh-execution-mode/${endpoint}`,
    headers: { 'content-type': 'application/json', ...extraHeaders },
    socket: { remoteAddress },
    on(name, fn) {
      listeners[name] = listeners[name] ?? []
      listeners[name].push(fn)
      return request
    },
  }
  return new Promise((resolve) => {
    const response = {
      status: 0,
      writeHead(status) { this.status = status },
      end(text) { resolve({ status: this.status, text }) },
    }
    route.handler(request, response)
    queueMicrotask(() => {
      for (const fn of listeners.data ?? []) fn(Buffer.from(body, 'utf8'))
      for (const fn of listeners.end ?? []) fn()
    })
  }).then(({ status, text }) => {
    const parsed = text && text.trimStart().startsWith('{') ? JSON.parse(text) : null
    return { status, result: parsed?.result }
  })
}
