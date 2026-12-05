/**
 * Loads the browser half in a tiny sandbox and verifies its registration
 * contract without installing the bundle: module id, slot names/ids/orders,
 * locale registration and the injected stylesheet.
 */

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
    useRef: (value) => ({ current: value }),
    useCallback: (fn) => fn,
  }
}

test('client module registers the composer control and the settings section', () => {
  let loaded = null
  const appendedStyles = []

  const styleNode = {
    dataset: {},
    textContent: '',
    removed: false,
    remove() { this.removed = true },
  }

  globalThis.window = {
    __ModuleLoader__: {
      load(entry) { loaded = entry },
    },
  }
  globalThis.document = {
    createElement: () => styleNode,
    head: {
      appendChild(node) { appendedStyles.push(node) },
      removeChild() {},
    },
  }
  Object.defineProperty(globalThis, 'navigator', {
    value: { language: 'zh-CN' },
    configurable: true,
  })

  vm.runInThisContext(source, { filename: 'client.js' })

  assert.ok(loaded, 'client.js must call __ModuleLoader__.load')
  assert.equal(loaded.id, 'dsh-execution-mode')

  const react = createReactStub()
  const reactDom = { createPortal: (node) => node }
  const module = loaded.factory((name) => {
    if (name === 'react') return react
    if (name === 'react-dom') return reactDom
    throw new Error(`unexpected module ${name}`)
  })

  assert.deepEqual(module.inject, ['slots', 'locale'])

  const entries = []
  const effects = []
  const ctx = {
    effect(fn) {
      const disposer = fn()
      effects.push(disposer)
      return () => {}
    },
    locale: {
      register() { return () => {} },
      bind() { return (key) => key },
    },
    slots: {
      inject(name, callback) { callback() },
      register(options, component) {
        entries.push({ options, component })
        return () => {}
      },
    },
    get() { return undefined },
  }

  module.apply(ctx)

  assert.equal(entries.length, 4)
  const composerEntries = entries.filter((entry) => entry.options.name === 'conversation.input.left')
  assert.equal(composerEntries.length, 3)
  const composer = composerEntries.find((entry) => entry.options.id === 'execution-mode')
  assert.ok(composer)
  assert.equal(composer.options.order, 40)
  assert.equal(typeof composer.component, 'function')
  const autonomy = composerEntries.find((entry) => entry.options.id === 'execution-autonomy')
  assert.ok(autonomy)
  assert.equal(autonomy.options.order, 41)
  assert.equal(typeof autonomy.component, 'function')
  const reporting = composerEntries.find((entry) => entry.options.id === 'execution-reporting')
  assert.ok(reporting)
  assert.equal(reporting.options.order, 42)
  assert.equal(typeof reporting.component, 'function')

  const settings = entries.find((entry) => entry.options.name === 'settings.section')
  assert.ok(settings)
  assert.equal(settings.options.id, 'execution-mode')
  assert.equal(settings.options.order, 22)
  assert.equal(typeof settings.component, 'function')
  assert.equal(typeof settings.options.label, 'function')
  assert.equal(settings.options.label(), '执行模式')

  assert.ok(appendedStyles.length >= 1)
  assert.match(appendedStyles[0].textContent, /\.dem-trigger/u)
  assert.match(appendedStyles[0].textContent, /\.dem-menu/u)
  assert.match(appendedStyles[0].textContent, /\.dem-trigger\[data-mode="smart"\]/u)
  assert.match(appendedStyles[0].textContent, /\.dem-item\[data-mode="force-background"\]/u)
  assert.match(appendedStyles[0].textContent, /\.dem-trigger\[data-autonomy="your-call"\]/u)
  assert.match(appendedStyles[0].textContent, /\.dem-item\[data-autonomy="autopilot"\]/u)
  assert.match(appendedStyles[0].textContent, /\.dem-trigger\[data-reporting="talkative"\]/u)
  assert.equal(appendedStyles[0].dataset.plugin, 'dsh-execution-mode')

  for (const dispose of effects) {
    if (typeof dispose === 'function') dispose()
  }
  assert.equal(styleNode.removed, true)
})
