/**
 * Frontend interaction regression tests for the v0.4.1 menu fix.
 * A tiny React-compatible renderer drives the real client.js components with
 * controlled hook state, DOM refs and a mocked Host RPC.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const source = fs.readFileSync(path.join(import.meta.dirname, '..', 'client.js'), 'utf8')
let currentRuntime = null

function element(type, props, children = []) { return { type, props: props ?? {}, children } }

function walk(node, visit) {
  if (Array.isArray(node)) { for (const item of node) walk(item, visit); return }
  if (!node || typeof node !== 'object') return
  if (node.portal) { walk(node.node, visit); return }
  visit(node)
  if (node.children) walk(node.children, visit)
}

function find(node, predicate) {
  let result = null
  walk(node, (item) => { if (!result && predicate(item)) result = item })
  return result
}

function makeStubs() {
  const React = {
    Fragment: Symbol('Fragment'),
    createElement: (type, props, ...children) => element(type, props, children),
    useState: (...args) => currentRuntime.useState(...args),
    useRef: (...args) => currentRuntime.useRef(...args),
    useCallback: (...args) => currentRuntime.useCallback(...args),
    useEffect: (...args) => currentRuntime.useEffect(...args),
    useLayoutEffect: (...args) => currentRuntime.useEffect(...args),
  }
  const ReactDOM = { createPortal: (node) => ({ portal: true, node }) }
  return { React, ReactDOM }
}

function add(map, name, fn) {
  const list = map.get(name) ?? []
  list.push(fn)
  map.set(name, list)
}
function remove(map, name, fn) {
  const list = (map.get(name) ?? []).filter((item) => item !== fn)
  if (list.length) map.set(name, list); else map.delete(name)
}

function createRuntime(Component, props) {
  const hooks = []
  const effects = []
  let index = 0
  let scheduled = false
  let unmounted = false
  const runtime = {
    tree: null,
    rect: null,
    menuHeight: 300,
    useState(initial) {
      const i = index++
      if (!(i in hooks)) hooks[i] = typeof initial === 'function' ? initial() : initial
      return [hooks[i], (value) => {
        hooks[i] = typeof value === 'function' ? value(hooks[i]) : value
        if (!scheduled && !unmounted) {
          scheduled = true
          queueMicrotask(() => { scheduled = false; render() })
        }
      }]
    },
    useRef(value) {
      const i = index++
      if (!(i in hooks)) hooks[i] = { current: value }
      return hooks[i]
    },
    useCallback(fn, deps) {
      const i = index++
      const previous = hooks[i]
      if (previous && deps && previous.deps.length === deps.length && deps.every((value, at) => Object.is(value, previous.deps[at]))) return previous.fn
      hooks[i] = { fn, deps }
      return fn
    },
    useEffect(fn, deps) {
      const i = index++
      const previous = effects[i]
      if (previous && deps && previous.deps.length === deps.length && deps.every((value, at) => Object.is(value, previous.deps[at]))) return
      previous?.cleanup?.()
      effects[i] = { deps, cleanup: undefined }
      queueMicrotask(() => {
        if (unmounted || !effects[i]) return
        const cleanup = fn()
        effects[i].cleanup = typeof cleanup === 'function' ? cleanup : undefined
      })
    },
    async flush() {
      render()
      await new Promise((resolve) => setTimeout(resolve, 0))
      render()
    },
    unmount() {
      unmounted = true
      for (const effect of effects) effect?.cleanup?.()
      effects.length = 0
    },
  }
  function render() {
    if (unmounted) return
    index = 0
    const previous = currentRuntime
    currentRuntime = runtime
    try { runtime.tree = Component(props) } finally { currentRuntime = previous }
  }
  render()
  return runtime
}

async function setup(overrides = {}) {
  const stubs = makeStubs()
  const documentListeners = new Map()
  const windowListeners = new Map()
  let loaded = null
  globalThis.window = { __ModuleLoader__: { load(entry) { loaded = entry } } }
  globalThis.document = {
    body: { id: 'body' },
    createElement: () => ({ dataset: {}, style: {}, remove() {} }),
    head: { appendChild() {} },
    addEventListener(name, fn) { add(documentListeners, name, fn) },
    removeEventListener(name, fn) { remove(documentListeners, name, fn) },
    activeElement: null,
  }
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })
  vm.runInThisContext(source, { filename: 'client.js' })

  const calls = []
  const entries = []
  const ctx = {
    connection: { rpc: { call: async (_channel, endpoint, payload) => {
      calls.push({ endpoint, payload })
      if (endpoint === 'state') return { ok: true, value: { autonomy: 'your-call', reporting: 'quiet', inherited: false, ...(overrides.state ?? {}) } }
      return { ok: true, value: {} }
    } } },
    locale: { register() { return () => {} }, bind() { return (key) => key } },
    slots: {
      inject(_name, callback) { callback() },
      register(options, component) { entries.push({ options, component }); return () => {} },
    },
    effect(fn) { fn(); return () => {} },
    get() { return undefined },
  }
  const module = loaded.factory((name) => {
    if (name === 'react') return stubs.React
    if (name === 'react-dom') return stubs.ReactDOM
    throw new Error(`unexpected module ${name}`)
  })
  module.apply(ctx)

  const autonomyComponent = entries.find((entry) => entry.options.id === 'execution-autonomy').component
  const reportingComponent = entries.find((entry) => entry.options.id === 'execution-reporting').component
  globalThis.innerWidth = overrides.width ?? 1200
  globalThis.innerHeight = overrides.height ?? 800
  globalThis.addEventListener = (name, fn) => add(windowListeners, name, fn)
  globalThis.removeEventListener = (name, fn) => remove(windowListeners, name, fn)

  return {
    calls, entries, documentListeners, windowListeners,
    autonomy: createRuntime(autonomyComponent, { sessionId: 's1' }),
    reporting: createRuntime(reportingComponent, { sessionId: 's1' }),
    setViewport(width, height) { globalThis.innerWidth = width; globalThis.innerHeight = height },
    emitWindow(name, event) { for (const fn of [...(windowListeners.get(name) ?? [])]) fn(event) },
    emitDocument(name, event) { for (const fn of [...(documentListeners.get(name) ?? [])]) fn(event) },
  }
}

function triggerOf(runtime, kind) { return find(runtime.tree, (node) => node.props?.[`data-${kind}`] !== undefined) }
function menuOf(runtime) { return find(runtime.tree, (node) => node.props?.role === 'menu') }
function itemsOf(runtime) {
  const result = []
  walk(runtime.tree, (node) => { if (node.props?.role === 'menuitemradio') result.push(node) })
  return result
}

function bindRefs(runtime, kind) {
  const trigger = triggerOf(runtime, kind)
  const menu = menuOf(runtime)
  if (trigger?.props?.ref) {
    trigger.props.ref.current = {
      getBoundingClientRect: () => runtime.rect ?? { left: 100, top: 600, bottom: 630, right: 200 },
      focus() {},
    }
  }
  if (menu?.props?.ref) menu.props.ref.current = { offsetHeight: runtime.menuHeight, contains: () => false }
  return { trigger, menu }
}

async function openMenu(runtime, kind) {
  await runtime.flush()
  const { trigger } = bindRefs(runtime, kind)
  assert.ok(trigger, 'trigger exists')
  trigger.props.onClick()
  await runtime.flush()
  bindRefs(runtime, kind)
  await runtime.flush()
  return menuOf(runtime)
}

test('menus mount through portal and open upward aligned with the trigger', async () => {
  const app = await setup()
  const menu = await openMenu(app.autonomy, 'autonomy')
  assert.ok(menu, 'autonomy menu is rendered')
  assert.equal(menu.props.style.side, 'top')
  assert.equal(menu.props.style.width, 340)
  assert.equal(menu.props.style.left, 100)
  assert.equal(menu.props.style.bottom, 800 - 600 + 6)
  assert.ok(menu.props.style.maxHeight > 0)
  assert.equal(menu.props['aria-label'], '自主模式')

  const reporting = await openMenu(app.reporting, 'reporting')
  assert.equal(reporting.props.style.width, 260)
  assert.equal(reporting.props.style.side, 'top')
})

test('edge and narrow viewports keep the menu inside the viewport', async () => {
  const app = await setup({ width: 400, height: 300 })
  app.autonomy.rect = { left: 370, top: 20, bottom: 45, right: 390 }
  const menu = await openMenu(app.autonomy, 'autonomy')
  assert.equal(menu.props.style.side, 'bottom')
  assert.equal(menu.props.style.left, 52)
  assert.equal(menu.props.style.width, 340)
  assert.ok(menu.props.style.top + menu.props.style.maxHeight <= 300)
})

test('resize repositions and scroll, outside click or Escape closes the menu', async () => {
  const app = await setup()
  await openMenu(app.autonomy, 'autonomy')
  app.setViewport(900, 700)
  app.emitWindow('resize')
  await app.autonomy.flush()
  assert.equal(menuOf(app.autonomy).props.style.bottom, 700 - 600 + 6)

  app.emitDocument('mousedown', { target: { id: 'outside' } })
  await app.autonomy.flush()
  assert.equal(menuOf(app.autonomy), null)

  await openMenu(app.autonomy, 'autonomy')
  app.emitDocument('keydown', { key: 'Escape', preventDefault() {} })
  await app.autonomy.flush()
  assert.equal(menuOf(app.autonomy), null)

  await openMenu(app.autonomy, 'autonomy')
  app.emitWindow('scroll', { target: { id: 'outside' } })
  await app.autonomy.flush()
  assert.equal(menuOf(app.autonomy), null)
})

test('clicking the same trigger toggles and only one menu may be open', async () => {
  const app = await setup()
  await openMenu(app.autonomy, 'autonomy')
  bindRefs(app.autonomy, 'autonomy')
  triggerOf(app.autonomy, 'autonomy').props.onClick()
  await app.autonomy.flush()
  assert.equal(menuOf(app.autonomy), null)

  await openMenu(app.autonomy, 'autonomy')
  await openMenu(app.reporting, 'reporting')
  assert.equal(menuOf(app.autonomy), null)
  assert.ok(menuOf(app.reporting))
})

test('selection calls RPC, closes the menu, and inherited sessions are disabled', async () => {
  const app = await setup()
  await openMenu(app.autonomy, 'autonomy')
  const items = itemsOf(app.autonomy)
  assert.equal(items.length, 4)
  assert.equal(items[0].props.role, 'menuitemradio')
  assert.equal(items.find((item) => item.props['aria-checked'] === true)?.props.key, 'your-call')
  const target = items.find((item) => item.props['aria-checked'] === false)
  target.props.onClick()
  await app.autonomy.flush()
  assert.ok(app.calls.some((call) => call.endpoint === 'set-autonomy' && call.payload.autonomy !== 'your-call'))
  assert.equal(menuOf(app.autonomy), null)

  const inherited = await setup({ state: { inherited: true } })
  await openMenu(inherited.autonomy, 'autonomy')
  for (const item of itemsOf(inherited.autonomy)) assert.equal(item.props.disabled, true)
})

test('unmount removes menu event listeners', async () => {
  const app = await setup()
  await openMenu(app.autonomy, 'autonomy')
  const before = (app.documentListeners.get('keydown') ?? []).length
  assert.ok(before > 0)
  app.autonomy.unmount()
  assert.equal((app.documentListeners.get('keydown') ?? []).length, before - 1)
})
