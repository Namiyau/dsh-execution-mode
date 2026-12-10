import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.DSH_EXECUTION_MODE_NO_WARM = '1'

const { apply } = await import('../index.js')
const { createToolRegistry } = await import('../lib/registry.js')
const { buildGuidance, coordinateNativeGuidance, normalizeGuidanceMode } = await import('../lib/guidance.js')
const { browserLaneAdapter, copyleeAdapter, wcuAdapter } = await import('../lib/adapters.js')
const { createBroker } = await import('../lib/broker.js')

test('v0.3.0 registry describes real capabilities without inventing tools', () => {
  const registry = createToolRegistry({ toolNames: ['mcp__playwright__browser_click', 'browser_read', 'native_shared_browser'] })
  const list = registry.list()
  assert.equal(list.find((e) => e.id === 'playwright-mcp').status, 'available')
  assert.equal(list.find((e) => e.id === 'doyourweb').status, 'available')
  assert.equal(list.find((e) => e.id === 'native-shared-browser').status, 'available')
  assert.equal(list.find((e) => e.id === 'puppeteer').toolCount, 0)
  assert.match(list.find((e) => e.id === 'puppeteer').zh, /不是 DSH 注册工具/)
  const catalogue = registry.summary()
  assert.match(catalogue, /Playwright MCP/)
  assert.doesNotMatch(catalogue, /Puppeteer/)
  assert.doesNotMatch(catalogue, /Yu-tao-Li/)
})

test('v0.3.0 guidance strategies are balanced and reversible', () => {
  assert.equal(normalizeGuidanceMode('bad'), 'unified')
  assert.equal(buildGuidance({ mode: 'native' }), '')
  const unified = buildGuidance({ mode: 'unified', catalogue: '示例能力' })
  assert.match(unified, /没有固定排行榜/)
  assert.match(unified, /用户明确指定工具/)
  assert.match(unified, /示例能力/)
  const concise = buildGuidance({ mode: 'concise', catalogue: '示例能力' })
  assert.ok(concise.length < unified.length)
  assert.match(concise, /保持工具连续性/)
  assert.doesNotMatch(concise, /示例能力/)
})

test('v0.3.0 native guidance coordination is narrow and version-gated', () => {
  const sentence = 'Browser-first policy: for web-page tasks, use the browser lane whenever it can handle the requested step; Computer Use is the fallback.'
  const native = { sections: [{ name: 'mcp:wincu', text: `${sentence}\n\nExcel: select an exact range...` }, { name: 'other', text: 'keep me' }], contexts: [], variables: {} }
  const nativeResult = coordinateNativeGuidance(native, { mode: 'native', wincu: { version: '0.6.6', browserFirst: true } })
  assert.equal(nativeResult.coordinated.length, 0)
  assert.equal(nativeResult.assembly, native)

  const changed = coordinateNativeGuidance(native, { mode: 'unified', wincu: { version: '0.6.6', browserFirst: true } })
  assert.equal(changed.coordinated.length, 1)
  assert.match(changed.assembly.sections[0].text, /Tool selection is coordinated by Execution Mode/)
  assert.doesNotMatch(changed.assembly.sections[0].text, /Browser-first policy/)
  assert.match(changed.assembly.sections[0].text, /Excel: select an exact range/)
  assert.equal(changed.assembly.sections[1].text, 'keep me')
  assert.deepEqual(changed.assembly.contexts, [])

  const unknown = coordinateNativeGuidance(native, { mode: 'unified', wincu: { version: '9.0.0', browserFirst: true } })
  assert.equal(unknown.coordinated.length, 0)
  assert.equal(unknown.assembly.sections[0].text, native.sections[0].text)
})

test('v0.3.0 adapters read real channel semantics, not tool-name keywords', () => {
  assert.equal(wcuAdapter('click', { elementId: 'uia-1', dispatch: 'background' }).foreground, false)
  assert.equal(wcuAdapter('click', { elementId: 'uia-1' }, { wincu: { desktopTarget: 'quiet' } }).automaticFallback, true)
  assert.equal(wcuAdapter('click', { x: 1, y: 2 }, { wincu: { desktopTarget: 'hyperv' } }).channel, 'vm')
  assert.equal(copyleeAdapter('ui_action', { target: 'uia-1' }, { copylee: { workMode: 'quiet' } }).foreground, false)
  assert.equal(copyleeAdapter('browser', { visible: true }, { copylee: { workMode: 'efficient' } }).foreground, true)
  assert.equal(copyleeAdapter('open_application', {}, { copylee: { workMode: 'background' } }).channel, 'hidden')
  assert.equal(browserLaneAdapter('mcp__playwright__browser_click').lane, 'playwright-mcp')
  assert.equal(browserLaneAdapter('browser_read').lane, 'doyourweb')
  assert.equal(browserLaneAdapter('native_shared_browser').lane, 'native-shared-browser')
})

test('v0.3.0 broker task grants are bounded and separate from resource locks', () => {
  let now = 1000
  const broker = createBroker({ now: () => now, leaseMs: 100 })
  broker.grantTask({ taskId: 't1', rootId: 'r1', mode: 'background-first', tools: ['computer'], revision: 'v1' })
  assert.equal(broker.hasTaskGrant({ taskId: 't1', rootId: 'r1', tool: 'computer', mode: 'background-first', revision: 'v1' }), true)
  assert.equal(broker.hasTaskGrant({ taskId: 't1', tool: 'windows', mode: 'background-first', revision: 'v1' }), false)
  assert.equal(broker.hasTaskGrant({ taskId: 't1', tool: 'computer', mode: 'smart', revision: 'v1' }), false)
  assert.equal(broker.hasTaskGrant({ taskId: 't1', tool: 'computer', mode: 'background-first', revision: 'v2' }), false)
  now += 101
  assert.equal(broker.hasTaskGrant({ taskId: 't1', tool: 'computer', mode: 'background-first', revision: 'v1' }), false)
  broker.grantTask({ taskId: 't2', rootId: 'r2', mode: 'smart', revision: 'v1' })
  assert.equal(broker.revokeRoot('r2'), true)
  assert.equal(broker.hasTaskGrant({ taskId: 't2', rootId: 'r2', tool: 'computer', mode: 'smart', revision: 'v1' }), false)
})

/* ---------------- simulated Host lifecycle ---------------- */

function makeCtx(answers) {
  const listeners = new Map()
  const queue = [...answers]
  const webServer = { register: () => () => {} }
  const ctx = {
    systemPrompt: { section: () => () => {} },
    tools: { register: () => () => {}, guard: () => () => {} },
    on(name, fn) {
      const list = listeners.get(name) ?? []
      list.push(fn)
      listeners.set(name, list)
      return () => {}
    },
    get(name) {
      if (name === 'userQuestions') {
        return { ask: async () => queue.shift() ?? { answers: [{ id: 'execution-mode-foreground', selected: [] }] } }
      }
      return undefined
    },
    inject(_deps, cb) {
      cb({ get: (name) => name === 'webServer' ? webServer : undefined, effect: (fn) => fn() })
      return () => {}
    },
    effect: (fn) => fn(),
  }
  return { ctx, listeners }
}

function setup(t, config, answers) {
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'dem-v030-'))
  process.env.DSH_HOME = home
  globalThis.__dshExecutionModeSample = () => ({ ok: true, idleMs: 30000, process: 'Code', title: 'main.js', fullscreen: false })
  const env = makeCtx(answers)
  t.after(() => {
    delete globalThis.__dshExecutionModeSample
    fs.rmSync(home, { recursive: true, force: true })
  })
  apply(env.ctx, config)
  env.pre = env.listeners.get('tools/pre-execute')[0]
  return env
}

const execFor = (session, name, args, callId) => ({ callId, name, arguments: args, agent: { session: { id: session } }, signal: new AbortController().signal })
const taskAnswer = { answers: [{ id: 'execution-mode-foreground', selected: ['允许本任务使用前台'] }] }

test('v0.3.0 task-level grant covers a bounded same-task call and ends with the task', async (t) => {
  const env = setup(t, { defaultMode: 'background-first', mutexWaitMs: 100 }, [taskAnswer])
  const a = execFor('task-a', 'computer', { action: 'left_click' }, 'task-a-1')
  assert.deepEqual(await env.pre(a, async () => ({ kind: 'allow' })), { kind: 'allow' })
  const b = execFor('task-a', 'windows', { action: 'focus' }, 'task-a-2')
  // Same root task, but the grant is scoped to the tool that was approved.
  assert.equal((await env.pre(b, async () => ({ kind: 'allow' }))).kind, 'deny')
  const again = execFor('task-a', 'computer', { action: 'left_click' }, 'task-a-3')
  assert.deepEqual(await env.pre(again, async () => ({ kind: 'allow' })), { kind: 'allow' })
  env.listeners.get('session/event')[0]({ id: 'task-a' }, { type: 'turn/end' })
  const after = execFor('task-a', 'computer', { action: 'left_click' }, 'task-a-4')
  assert.equal((await env.pre(after, async () => ({ kind: 'allow' }))).kind, 'deny')
})

test('v0.3.0 guidance metadata is exposed through diagnostics', async (t) => {
  const env = setup(t, { defaultMode: 'smart', guidanceMode: 'concise' }, [])
  const listeners = env.listeners.get('system-prompt/assemble') ?? []
  assert.equal(listeners.length, 1)
  const assembly = { sections: [], contexts: [], variables: {} }
  const result = await listeners[0](assembly, {}, async () => ({ sections: [], contexts: [], variables: {} }))
  assert.deepEqual(result, assembly)
})
