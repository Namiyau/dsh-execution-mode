/**
 * Optional DOM interaction smoke test for the composer control.
 *
 * Renders the registered component with real React + jsdom, opens the menu,
 * and selects a mode. Skipped unless the scratch React/jsdom installation
 * exists; it never installs anything and never touches DSH.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'

const renderDir = process.env.DEM_RENDER_DIR ?? path.join(process.env.TEMP ?? '.', 'dem-render-test')
let deps
try {
  const require = createRequire(path.join(renderDir, 'package.json'))
  deps = {
    React: require('react'),
    createRoot: require('react-dom/client').createRoot,
    JSDOM: require('jsdom').JSDOM,
  }
} catch {
  deps = undefined
}

const source = fs.readFileSync(path.join(import.meta.dirname, '..', 'client.js'), 'utf8')

test('composer menu opens and selects a mode', { skip: deps === undefined }, async () => {
  const { React, createRoot, JSDOM } = deps
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1/',
    pretendToBeVisual: true,
  })
  const { window } = dom
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  }

  globalThis.window = window
  globalThis.document = window.document
  globalThis.HTMLElement = window.HTMLElement
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })

  let loaded = null
  window.__ModuleLoader__ = { load(entry) { loaded = entry } }

  const errors = []
  window.addEventListener('error', (event) => errors.push(event.message))

  try {
    vm.runInThisContext(source, { filename: 'client.js' })
    const module = loaded.factory((name) => {
      if (name === 'react') return React
      if (name === 'react-dom') return { createPortal: (node, container) => node }
      throw new Error(`unexpected module ${name}`)
    })

    const entries = []
    module.apply({
      effect(fn) { fn(); return () => {} },
      locale: { register() { return () => {} }, bind() { return (key) => key } },
      slots: {
        inject(_name, callback) { callback() },
        register(options, component) { entries.push({ options, component }); return () => {} },
      },
      get() { return undefined },
    })

    const composer = entries.find((entry) => entry.options.name === 'conversation.input.left' && entry.options.id === 'execution-mode')
    const root = createRoot(document.getElementById('root'))
    const act = React.act
    await act(async () => {
      root.render(React.createElement(composer.component, { sessionId: 's1', t: (key) => key }))
    })

    const trigger = document.querySelector('.dem-trigger')
    assert.ok(trigger, 'trigger renders')
    assert.equal(trigger.getAttribute('data-mode'), 'casual')
    assert.equal(trigger.getAttribute('aria-expanded'), 'false')

    await act(async () => {
      trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })

    assert.equal(trigger.getAttribute('aria-expanded'), 'true')
    const menu = document.querySelector('.dem-menu')
    assert.ok(menu, 'menu portals into the body')
    const items = [...document.querySelectorAll('.dem-item')]
    assert.equal(items.length, 5)
    assert.ok(items.some((item) => item.textContent.includes('mode.force-background')))

    const smart = items.find((item) => item.textContent.includes('mode.smart'))
    await act(async () => {
      smart.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })

    assert.equal(document.querySelector('.dem-menu'), null, 'menu closes after selection')
    // The RPC is unavailable in this sandbox, so a failed write must revert the
    // optimistic label instead of showing a mode the Host never stored.
    assert.equal(trigger.getAttribute('data-mode'), 'casual', 'failed write reverts the label')
    assert.match(trigger.getAttribute('title'), /menu\.syncFailed/)

    await act(async () => {
      trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })
    const errorRow = document.querySelector('.dem-error')
    assert.ok(errorRow, 'reopened menu shows the sync error')
    assert.match(errorRow.textContent, /menu\.syncFailed/)
    assert.deepEqual(errors, [])

    await act(async () => { root.unmount() })
  } finally {
    globalThis.window = previous.window
    globalThis.document = previous.document
    if (previous.navigator) Object.defineProperty(globalThis, 'navigator', previous.navigator)
    dom.window.close()
  }
})

test('composer reports pending, then applied, after a mode switch', { skip: deps === undefined }, async () => {
  const { React, createRoot, JSDOM } = deps
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1/',
    pretendToBeVisual: true,
  })
  const { window } = dom
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  }
  globalThis.window = window
  globalThis.document = window.document
  globalThis.HTMLElement = window.HTMLElement
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })

  let loaded = null
  window.__ModuleLoader__ = { load(entry) { loaded = entry } }
  let currentMode = 'casual'
  let pending = true
  let revision = 0
  const connection = {
    rpc: {
      async call(_channel, endpoint, payload) {
        if (endpoint === 'state') {
          return {
            ok: true,
            value: {
              mode: currentMode,
              activity: null,
              permission: { state: 'none' },
              revision: `r${revision}`,
              pending,
              inherited: false,
              modes: [],
              defaults: { mode: 'casual', idleThresholdSec: 15 },
            },
          }
        }
        if (endpoint === 'set-mode') {
          currentMode = payload.mode
          revision += 1
          return { ok: true, value: { mode: payload.mode, revision: `r${revision}`, pending: true } }
        }
        return { ok: false, error: { message: 'unsupported' } }
      },
    },
  }

  try {
    vm.runInThisContext(source, { filename: 'client.js' })
    const module = loaded.factory((name) => {
      if (name === 'react') return React
      if (name === 'react-dom') return { createPortal: (node) => node }
      throw new Error(`unexpected module ${name}`)
    })
    const entries = []
    module.apply({
      effect(fn) { fn(); return () => {} },
      locale: { register() { return () => {} }, bind() { return (key) => key } },
      slots: {
        inject(_name, callback) { callback() },
        register(options, component) { entries.push({ options, component }); return () => {} },
      },
      get(name) { return name === 'connection' ? connection : undefined },
    })
    const composer = entries.find((entry) => entry.options.name === 'conversation.input.left' && entry.options.id === 'execution-mode')
    const root = createRoot(document.getElementById('root'))
    const act = React.act
    await act(async () => {
      root.render(React.createElement(composer.component, { sessionId: 'session-1', t: (key) => key }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    const trigger = document.querySelector('.dem-trigger')
    await act(async () => {
      trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })
    const smart = [...document.querySelectorAll('.dem-item')].find((item) => item.textContent.includes('mode.smart'))
    await act(async () => {
      smart.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    assert.equal(trigger.getAttribute('data-mode'), 'smart')
    assert.equal(trigger.getAttribute('data-switch'), 'pending')
    assert.equal(document.querySelector('.dem-switch-badge')?.textContent, '…')

    pending = false
    await act(async () => {
      await new Promise((resolve) => setTimeout(resolve, 1200))
    })
    assert.equal(trigger.getAttribute('data-switch'), 'effective')
    assert.equal(document.querySelector('.dem-switch-badge')?.textContent, '✓')
    await act(async () => { root.unmount() })
  } finally {
    globalThis.window = previous.window
    globalThis.document = previous.document
    if (previous.navigator) Object.defineProperty(globalThis, 'navigator', previous.navigator)
    dom.window.close()
  }
})

test('autonomy button switches independently of the execution mode', { skip: deps === undefined }, async () => {
  const { React, createRoot, JSDOM } = deps
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1/',
    pretendToBeVisual: true,
  })
  const { window } = dom
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  }
  globalThis.window = window
  globalThis.document = window.document
  globalThis.HTMLElement = window.HTMLElement
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })

  let loaded = null
  window.__ModuleLoader__ = { load(entry) { loaded = entry } }
  let currentMode = 'smart'
  let currentAutonomy = 'your-call'
  const connection = {
    rpc: {
      async call(_channel, endpoint, payload) {
        if (endpoint === 'state') {
          return {
            ok: true,
            value: {
              mode: currentMode,
              autonomy: currentAutonomy,
              activity: null,
              permission: { state: 'granted', kind: 'auto' },
              revision: 'r1',
              pending: false,
              inherited: false,
              modes: [],
              autonomies: [],
              defaults: { mode: 'casual', autonomy: 'your-call', idleThresholdSec: 15 },
            },
          }
        }
        if (endpoint === 'set-autonomy') {
          currentAutonomy = payload.autonomy
          return { ok: true, value: { autonomy: payload.autonomy, revision: 'r1', pending: false } }
        }
        return { ok: false, error: { message: 'unsupported' } }
      },
    },
  }

  try {
    vm.runInThisContext(source, { filename: 'client.js' })
    const module = loaded.factory((name) => {
      if (name === 'react') return React
      if (name === 'react-dom') return { createPortal: (node) => node }
      throw new Error(`unexpected module ${name}`)
    })
    const entries = []
    module.apply({
      effect(fn) { fn(); return () => {} },
      locale: { register() { return () => {} }, bind() { return (key) => key } },
      slots: {
        inject(_name, callback) { callback() },
        register(options, component) { entries.push({ options, component }); return () => {} },
      },
      get(name) { return name === 'connection' ? connection : undefined },
    })
    const autonomyEntry = entries.find((entry) => entry.options.id === 'execution-autonomy')
    assert.ok(autonomyEntry, 'the autonomy slot is registered')
    const root = createRoot(document.getElementById('root'))
    const act = React.act
    await act(async () => {
      root.render(React.createElement(autonomyEntry.component, { sessionId: 'session-2', t: (key) => key }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    const trigger = document.querySelector('[data-dsh-execution-mode="autonomy-trigger"]')
    assert.ok(trigger, 'autonomy trigger rendered')
    assert.equal(trigger.getAttribute('data-autonomy'), 'your-call')

    await act(async () => {
      trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
    })
    const autopilot = [...document.querySelectorAll('.dem-item')].find((item) => item.textContent.includes('autonomy.autopilot'))
    assert.ok(autopilot, 'autopilot option rendered')
    await act(async () => {
      autopilot.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    assert.equal(currentMode, 'smart', 'execution mode untouched')
    assert.equal(trigger.getAttribute('data-autonomy'), 'autopilot')
    assert.equal(trigger.getAttribute('data-switch'), 'effective')
    assert.equal(document.querySelector('.dem-switch-badge')?.textContent, '✓')
    await act(async () => { root.unmount() })
  } finally {
    globalThis.window = previous.window
    globalThis.document = previous.document
    if (previous.navigator) Object.defineProperty(globalThis, 'navigator', previous.navigator)
    dom.window.close()
  }
})

test('reporting button toggles quiet and talkative in one click', { skip: deps === undefined }, async () => {
  const { React, createRoot, JSDOM } = deps
  const dom = new JSDOM('<!doctype html><html><head></head><body><div id="root"></div></body></html>', {
    url: 'http://127.0.0.1/',
    pretendToBeVisual: true,
  })
  const { window } = dom
  const previous = {
    window: globalThis.window,
    document: globalThis.document,
    navigator: Object.getOwnPropertyDescriptor(globalThis, 'navigator'),
  }
  globalThis.window = window
  globalThis.document = window.document
  globalThis.HTMLElement = window.HTMLElement
  globalThis.IS_REACT_ACT_ENVIRONMENT = true
  Object.defineProperty(globalThis, 'navigator', { value: window.navigator, configurable: true })

  let loaded = null
  window.__ModuleLoader__ = { load(entry) { loaded = entry } }
  let currentReporting = 'quiet'
  let currentMode = 'smart'
  let currentAutonomy = 'your-call'
  const connection = {
    rpc: {
      async call(_channel, endpoint, payload) {
        if (endpoint === 'state') {
          return {
            ok: true,
            value: {
              mode: currentMode,
              autonomy: currentAutonomy,
              reporting: currentReporting,
              activity: null,
              permission: { state: 'none' },
              revision: 'r1',
              pending: false,
              inherited: false,
              modes: [],
              autonomies: [],
              reportings: [],
              defaults: { mode: 'casual', autonomy: 'your-call', reporting: 'quiet', idleThresholdSec: 15 },
            },
          }
        }
        if (endpoint === 'set-reporting') {
          currentReporting = payload.reporting
          return { ok: true, value: { reporting: payload.reporting, revision: 'r1', pending: false } }
        }
        return { ok: false, error: { message: 'unsupported' } }
      },
    },
  }

  try {
    vm.runInThisContext(source, { filename: 'client.js' })
    const module = loaded.factory((name) => {
      if (name === 'react') return React
      if (name === 'react-dom') return { createPortal: (node) => node }
      throw new Error(`unexpected module ${name}`)
    })
    const entries = []
    module.apply({
      effect(fn) { fn(); return () => {} },
      locale: { register() { return () => {} }, bind() { return (key) => key } },
      slots: {
        inject(_name, callback) { callback() },
        register(options, component) { entries.push({ options, component }); return () => {} },
      },
      get(name) { return name === 'connection' ? connection : undefined },
    })
    const entry = entries.find((item) => item.options.id === 'execution-reporting')
    assert.ok(entry, 'the reporting slot is registered')
    const root = createRoot(document.getElementById('root'))
    const act = React.act
    await act(async () => {
      root.render(React.createElement(entry.component, { sessionId: 'session-3', t: (key) => key }))
      await new Promise((resolve) => setTimeout(resolve, 20))
    })
    const trigger = document.querySelector('[data-dsh-execution-mode="reporting-trigger"]')
    assert.ok(trigger, 'reporting trigger rendered')
    assert.equal(trigger.getAttribute('data-reporting'), 'quiet')
    assert.equal(trigger.getAttribute('aria-pressed'), 'false')

    await act(async () => {
      trigger.dispatchEvent(new window.MouseEvent('click', { bubbles: true }))
      await new Promise((resolve) => setTimeout(resolve, 30))
    })
    assert.equal(currentReporting, 'talkative')
    assert.equal(trigger.getAttribute('data-reporting'), 'talkative')
    assert.equal(trigger.getAttribute('aria-pressed'), 'true')
    assert.equal(currentMode, 'smart', 'execution untouched')
    assert.equal(currentAutonomy, 'your-call', 'autonomy untouched')
    await act(async () => { root.unmount() })
  } finally {
    globalThis.window = previous.window
    globalThis.document = previous.document
    if (previous.navigator) Object.defineProperty(globalThis, 'navigator', previous.navigator)
    dom.window.close()
  }
})
