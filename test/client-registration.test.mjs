/** Verifies the v0.4.0 client contract: exactly two composer buttons and the settings section. */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'

const source = fs.readFileSync(path.join(import.meta.dirname, '..', 'client.js'), 'utf8')

function createReactStub() {
  return {
    createElement: (type, props, ...children) => ({ type, props, children }),
    Fragment: Symbol('Fragment'),
    useState: (initial) => [typeof initial === 'function' ? initial() : initial, () => {}],
    useEffect: () => {},
    useLayoutEffect: () => {},
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
  }
}

test('client registers two composer controls and the autonomy/reporting settings section', () => {
  let loaded = null
  const styles = []
  const styleNode = { dataset: {}, textContent: '', removed: false, remove() { this.removed = true } }
  globalThis.window = { __ModuleLoader__: { load(entry) { loaded = entry } } }
  globalThis.document = { createElement: () => styleNode, head: { appendChild(node) { styles.push(node) } } }
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })

  vm.runInThisContext(source, { filename: 'client.js' })
  assert.ok(loaded)
  assert.equal(loaded.id, 'dsh-execution-mode')
  const module = loaded.factory((name) => {
    if (name === 'react') return createReactStub()
    if (name === 'react-dom') return { createPortal: (node) => node }
    throw new Error(`unexpected module ${name}`)
  })
  assert.deepEqual(module.inject, ['slots', 'locale', 'connection'])

  const entries = []
  const effects = []
  const ctx = {
    effect(fn) { const disposer = fn(); effects.push(disposer); return () => {} },
    locale: { register() { return () => {} }, bind() { return (key) => key } },
    slots: {
      inject(name, callback) { callback() },
      register(options, component) { entries.push({ options, component }); return () => {} },
    },
    get() { return undefined },
  }
  module.apply(ctx)

  assert.equal(entries.length, 3)
  const composer = entries.filter((entry) => entry.options.name === 'conversation.input.left')
  assert.equal(composer.length, 2)
  assert.deepEqual(composer.map((entry) => entry.options.id), ['execution-autonomy', 'execution-reporting'])
  assert.equal(composer[0].options.order, 41)
  assert.equal(composer[1].options.order, 42)
  assert.equal(typeof composer[0].component, 'function')
  assert.equal(typeof composer[1].component, 'function')
  assert.equal(entries.some((entry) => entry.options.id === 'execution-mode' && entry.options.name === 'conversation.input.left'), false)

  const settings = entries.find((entry) => entry.options.name === 'settings.section')
  assert.ok(settings)
  assert.equal(settings.options.id, 'execution-mode')
  assert.equal(settings.options.label(), '自主与汇报')

  assert.equal(styles.length, 1)
  assert.match(styles[0].textContent, /\.dem-trigger\[data-autonomy="autopilot"\]/u)
  assert.match(styles[0].textContent, /\.dem-trigger\[data-reporting="talkative"\]/u)
  assert.doesNotMatch(styles[0].textContent, /data-mode/u)
  assert.equal(styles[0].dataset.plugin, 'dsh-execution-mode')
  for (const dispose of effects) if (typeof dispose === 'function') dispose()
  assert.equal(styleNode.removed, true)
})
