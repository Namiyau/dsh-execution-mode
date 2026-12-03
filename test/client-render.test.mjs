/**
 * Optional React render smoke test.
 *
 * The plugin has no React dependency of its own; DSH supplies React to client
 * bundles. When a scratch React installation is available (for example
 * `npm i react react-dom` in a temp directory), this renders the registered
 * components once with react-dom/server to catch invalid element trees or hook
 * ordering. It skips when React cannot be resolved and never touches DSH.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import vm from 'node:vm'
import { createRequire } from 'node:module'

const renderDir = process.env.DEM_RENDER_DIR ?? path.join(process.env.TEMP ?? '.', 'dem-render-test')
let React
let server
try {
  const require = createRequire(path.join(renderDir, 'package.json'))
  React = require('react')
  server = require('react-dom/server')
} catch {
  React = undefined
}

const source = fs.readFileSync(path.join(import.meta.dirname, '..', 'client.js'), 'utf8')

test('the composer control renders with react-dom/server', { skip: React === undefined }, () => {
  let loaded = null
  globalThis.window = { __ModuleLoader__: { load(entry) { loaded = entry } } }
  globalThis.document = {
    createElement: () => ({ dataset: {}, textContent: '', remove() {}, setAttribute() {} }),
    head: { appendChild() {}, removeChild() {} },
  }
  Object.defineProperty(globalThis, 'navigator', { value: { language: 'zh-CN' }, configurable: true })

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
    get() { return undefined },
  })

  const composer = entries.find((entry) => entry.options.name === 'conversation.input.left')
  const settings = entries.find((entry) => entry.options.name === 'settings.section')
  const html = server.renderToStaticMarkup(React.createElement(composer.component, {
    sessionId: 'session-1',
    t: (key) => key,
  }))
  assert.match(html, /class="dem-trigger"/u)
  assert.match(html, /aria-haspopup="menu"/u)
  assert.match(html, /data-mode="casual"/u)
  assert.match(html, /mode\.casual/u)

  const settingsHtml = server.renderToStaticMarkup(React.createElement(settings.component, {
    close() {},
    t: (key) => key,
  }))
  assert.match(settingsHtml, /class="dem-set"/u)
  assert.match(settingsHtml, /settings\.loading/u)
})
