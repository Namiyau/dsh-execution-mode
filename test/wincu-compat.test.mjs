import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { pathToFileURL } from 'node:url'

import { classifyToolCall } from '../lib/policy.js'
import { createWincuProbe } from '../lib/wincu.js'

const QUIET = { wincu: { desktopTarget: 'quiet' } }
const FAST = { wincu: { desktopTarget: 'fast' } }
const HYPERV = { wincu: { desktopTarget: 'hyperv' } }
const call = (name, args, context = QUIET) => classifyToolCall('mcp__wincu__windows_computer_use_' + name, args, context)

function currentProfileDir() {
  const explicit = process.env.DSH_PROFILE_DIR || process.env.DSH_ACTIVE_PROFILE_DIR
  if (explicit && path.isAbsolute(explicit)) return explicit
  const name = process.env.DSH_PROFILE || process.env.DSH_PROFILE_NAME
  const home = process.env.DSH_HOME
  if (name && home) return path.join(home, 'profiles', name)
  return null
}

function installedWincu() {
  const profile = currentProfileDir()
  if (!profile) return null
  const root = path.join(profile, 'node_modules', 'dsh-computer-use-win')
  try {
    const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))
    return { root, version: pkg.version }
  } catch { return null }
}

test('v0.6.6 schema fixtures: background, conditional and foreground', () => {
  const table = [
    ['click', { elementId: 'uia-1', dispatch: 'background' }, 'background'],
    ['click', { elementId: 'uia-1', dispatch: 'auto' }, 'conditional'],
    ['double_click', { elementId: 'uia-1', dispatch: 'background' }, 'background'],
    ['double_click', { elementId: 'uia-1' }, 'foreground'],
    ['keypress', { keys: ['a'], dispatch: 'background' }, 'background'],
    ['keypress', { keys: ['ctrl', 'a'] }, 'foreground'],
    ['type_text', { text: 'a', method: 'background' }, 'background'],
    ['type_text', { text: 'a', method: 'auto' }, 'conditional'],
    ['type_text', { text: 'a', method: 'auto', focusMode: 'main' }, 'foreground'],
    ['set_value', { elementId: 'uia-1', value: 'x', fallbackType: false }, 'background'],
    ['set_value', { elementId: 'uia-1', value: 'x' }, 'conditional'],
    ['invoke', { elementId: 'uia-1', fallbackClick: false }, 'background'],
    ['invoke', { elementId: 'uia-1', action: 'expand' }, 'background'],
    ['invoke', { elementId: 'uia-1' }, 'conditional'],
    ['scroll', { elementId: 'uia-1' }, 'conditional'],
    ['scroll', { x: 10, y: 20 }, 'foreground'],
    ['launch_app', { target: 'notepad', desktop: 'background' }, 'background'],
    ['launch_app', { target: 'notepad' }, 'conditional'],
    ['launch_app', { target: 'notepad', desktop: 'current' }, 'foreground'],
  ]
  for (const [name, args, expected] of table) {
    assert.equal(call(name, args).risk, expected, name + ' ' + JSON.stringify(args))
  }
})

test('v0.6.7 browser library targets and page lanes', () => {
  for (const elementId of [
    't1abcd:57', 'web:t1abcd:address', 'new-tab', 'b1a2:new-tab', 'b1a2:connect',
    'b1a2:library-bookmarks', 'b1a2:library-history', 'b1a2:library-sessions',
    'b1a2:library-topSites', 'b1a2:library-downloads', 'b1a2:library-result',
  ]) {
    const result = call('click', { elementId })
    assert.equal(result.risk, 'background', elementId)
    assert.equal(result.channel, 'browser', elementId)
  }
  assert.equal(call('set_value', { elementId: 'new-tab', value: 'https://example.com' }).risk, 'background')
})

test('fast mode and isolated VM mode are not mistaken for quiet desktop input', () => {
  assert.equal(call('set_value', { elementId: 'uia-1', value: 'x', fallbackType: false }, FAST).risk, 'foreground')
  assert.equal(call('click', { elementId: 'uia-1', dispatch: 'background' }, FAST).risk, 'foreground')
  assert.equal(call('screenshot', {}, FAST).risk, 'background')
  assert.equal(call('click', { x: 10, y: 20 }, HYPERV).risk, 'background')
  assert.equal(call('type_text', { text: 'a', method: 'sendinput' }, HYPERV).risk, 'background')
})

test('batch merges the top-level target and step arguments', () => {
  const base = { windowTitle: 'Notepad' }
  assert.equal(call('batch', { ...base, steps: [
    { action: 'click', arguments: { elementId: 'uia-1', dispatch: 'background' } },
    { action: 'set_value', arguments: { elementId: 'uia-1', value: 'x', fallbackType: false } },
  ] }).risk, 'background')
  assert.equal(call('batch', { ...base, steps: [
    { action: 'click', arguments: { elementId: 'uia-1', dispatch: 'background' } },
    { action: 'click', arguments: { elementId: 'uia-2' } },
  ] }).risk, 'conditional')
  assert.equal(call('batch', { ...base, activate: true, steps: [
    { action: 'set_value', arguments: { elementId: 'uia-1', value: 'x', fallbackType: false } },
  ] }).risk, 'foreground')
  assert.equal(call('batch', { ...base, steps: [{ action: 'wait', arguments: {} }] }).risk, 'background')
  assert.equal(call('batch', { ...base, steps: [{ action: 'unknown', arguments: {} }] }).risk, 'unknown')
  assert.equal(call('batch', { browserTab: 'b1', steps: [{ action: 'click', arguments: { elementId: 't1:2' } }] }).risk, 'background')
})

test('installed catalog browser ids agree with the classifier', { skip: installedWincu() === null }, async () => {
  const installed = installedWincu()
  assert.match(installed.version, /^0\.6\.(6|7)$/u)
  const catalog = await import(pathToFileURL(path.join(installed.root, 'mcp', 'catalog.mjs')).href)
  assert.equal(typeof catalog.isBrowserElementId, 'function')
  for (const elementId of ['t1abcd:57', 'web:t1abcd:address', 'new-tab', 'b1a2:new-tab', 'b1a2:connect']) {
    assert.equal(catalog.isBrowserElementId(elementId), true, elementId)
    assert.equal(call('click', { elementId }).channel, 'browser', elementId)
  }
  // v0.6.7 added library targets; only assert when the installed catalog has it.
  if (typeof catalog.LIBRARY_TARGET === 'object') {
    assert.equal(catalog.isBrowserElementId('b1a2:library-bookmarks'), true)
    assert.equal(call('click', { elementId: 'b1a2:library-bookmarks' }).channel, 'browser')
  }
})

test('wincu probe scopes settings to current PID and version to current profile', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'execution-mode-wincu-scope-'))
  const tmp = path.join(root, 'tmp')
  const home = path.join(root, 'home')
  fs.mkdirSync(tmp, { recursive: true })
  const profile = path.join(home, 'profiles', 'active')
  const otherProfile = path.join(home, 'profiles', 'other')
  for (const [dir, version] of [[profile, '0.6.6'], [otherProfile, '99.0.0']]) {
    const packageDir = path.join(dir, 'node_modules', 'dsh-computer-use-win')
    fs.mkdirSync(packageDir, { recursive: true })
    fs.writeFileSync(path.join(packageDir, 'package.json'), JSON.stringify({ version }), 'utf8')
  }
  const ownSettings = path.join(tmp, 'dsh-wcu-control-111-one')
  const otherSettings = path.join(tmp, 'dsh-wcu-control-222-two')
  fs.mkdirSync(ownSettings, { recursive: true })
  fs.mkdirSync(otherSettings, { recursive: true })
  fs.writeFileSync(path.join(ownSettings, 'settings.json'), JSON.stringify({ desktopTarget: 'quiet', vmBackend: 'hyperv' }), 'utf8')
  fs.writeFileSync(path.join(otherSettings, 'settings.json'), JSON.stringify({ desktopTarget: 'fast' }), 'utf8')
  t.after(() => fs.rmSync(root, { recursive: true, force: true }))

  const probe = createWincuProbe({
    pid: 111,
    tmp,
    env: { DSH_HOME: home, DSH_PROFILE: 'active' },
    cwd: root,
  })
  try {
    const info = probe.info()
    assert.equal(info.desktopTarget, 'quiet', 'another process with newer settings cannot override this process')
    assert.equal(info.workMode, 'quiet', 'vmBackend does not imply the active Hyper-V route')
    assert.equal(info.version, '0.6.6', 'another profile with a newer version cannot override the active profile')

    fs.writeFileSync(path.join(ownSettings, 'settings.json'), JSON.stringify({ desktopTarget: 'hyperv', vmBackend: 'hyperv' }), 'utf8')
    const hyperv = probe.info()
    assert.equal(hyperv.desktopTarget, 'hyperv', 'route changes must not wait for a settings cache')
    assert.equal(classifyToolCall('mcp__wincu__windows_computer_use_click', { x: 10, y: 20 }, { wincu: hyperv }).risk, 'background')

    fs.writeFileSync(path.join(ownSettings, 'settings.json'), JSON.stringify({ desktopTarget: 'quiet' }), 'utf8')
    const quiet = probe.info()
    assert.equal(quiet.desktopTarget, 'quiet', 'leaving Hyper-V must immediately restore local desktop classification')
    assert.equal(classifyToolCall('mcp__wincu__windows_computer_use_click', { x: 10, y: 20 }, { wincu: quiet }).risk, 'foreground')
  } finally {
    probe.dispose()
  }

  fs.writeFileSync(path.join(ownSettings, 'settings.json'), JSON.stringify({ vmBackend: 'hyperv' }), 'utf8')
  const unknown = createWincuProbe({
    pid: 111,
    tmp,
    env: { DSH_HOME: home, DSH_PROFILE: 'active' },
    cwd: root,
    settingsTtlMs: 0,
  })
  try {
    const info = unknown.info()
    assert.equal(info.desktopTarget, 'unknown')
    assert.equal(info.workMode, 'unknown')
  } finally {
    unknown.dispose()
  }
})

test('local wincu probe is read-only and reports the loaded work mode', { skip: process.platform !== 'win32' }, () => {
  const probe = createWincuProbe()
  try {
    const info = probe.info()
    if (!info.available) return // no local Yu-tao-Li install; the fallback is covered elsewhere
    assert.match(info.version ?? '', /^\d+\.\d+\.\d+/u)
    assert.ok(['quiet', 'fast', 'hyperv', 'unknown'].includes(info.workMode))
    assert.ok(['quiet', 'fast', 'hyperv', 'unknown'].includes(info.desktopTarget))
  } finally {
    probe.dispose()
  }
})
