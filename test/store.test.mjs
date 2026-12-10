import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

import { createStore } from '../lib/store.js'

const tempHome = () => fs.mkdtempSync(path.join(os.tmpdir(), 'dem-store-'))

test('store persists settings, typed session overrides and a bounded log', () => {
  const home = tempHome()
  process.env.DSH_HOME = home
  const store = createStore({ defaultMode: 'smart', idleThresholdSec: 45 })
  assert.equal(store.settings.defaultMode, 'smart')
  assert.equal(store.settings.idleThresholdSec, 45)

  store.setSessionMode('session-a', 'force-background', 'user')
  store.setSessionMode('session-b', 'smart', 'inherit')
  assert.equal(store.sessionMode('session-a'), 'force-background')
  assert.deepEqual(store.sessionOverride('session-b'), { mode: 'smart', source: 'inherit', autonomy: 'your-call', autonomySource: 'user', reporting: 'quiet', reportingSource: 'user' })
  assert.equal(store.sessionMode('missing'), undefined)

  store.setSettings({ idleThresholdSec: 30 })
  assert.equal(store.settings.idleThresholdSec, 30)

  for (let index = 0; index < 10; index++) store.log({ decision: 'allow', tool: `t${index}` })
  assert.equal(store.getLog(3).length, 3)
  assert.equal(store.getLog(3)[0].tool, 't9')

  store.flush()
  const file = path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json')
  assert.ok(fs.existsSync(file))

  const reloaded = createStore({})
  assert.equal(reloaded.settings.idleThresholdSec, 30)
  assert.equal(reloaded.settings.defaultMode, 'smart')
  assert.equal(reloaded.sessionMode('session-a'), 'force-background')
  assert.equal(reloaded.sessionOverride('session-b').source, 'inherit')
  assert.equal(reloaded.getLog(1)[0].tool, 't9')

  store.dispose()
  reloaded.dispose()
})

test('store migrates v0.1.2 string sessions and the 60s default', () => {
  const home = tempHome()
  process.env.DSH_HOME = home
  const file = path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    settings: { idleThresholdSec: 60, defaultMode: 'smart' },
    sessions: { old: 'foreground' },
    log: [],
  }), 'utf8')
  const store = createStore({})
  assert.equal(store.settings.idleThresholdSec, 15)
  assert.equal(store.settings.settingsVersion, 6)
  assert.equal(store.settings.guidanceMode, 'unified')
  assert.equal(store.settings.defaultAutonomy, 'your-call')
  assert.equal(store.settings.defaultReporting, 'quiet')
  assert.equal(store.sessionReporting('old'), 'quiet')
  assert.equal(store.sessionAutonomy('old'), 'collaborative')
  assert.deepEqual(store.sessionOverride('old'), { mode: 'foreground', source: 'user', autonomy: 'collaborative', autonomySource: 'migrate', reporting: 'quiet', reportingSource: 'migrate' })
  store.dispose()
})

test('store keeps an explicitly customized 60s threshold on a versioned file', () => {
  const home = tempHome()
  process.env.DSH_HOME = home
  const file = path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, JSON.stringify({
    version: 1,
    settings: { idleThresholdSec: 60, settingsVersion: 2 },
    sessions: {},
    log: [],
  }), 'utf8')
  const store = createStore({})
  assert.equal(store.settings.idleThresholdSec, 60)
  store.dispose()
})

test('store tolerates a corrupt file', () => {
  const home = tempHome()
  process.env.DSH_HOME = home
  const file = path.join(home, 'plugin-data', 'dsh-execution-mode', 'state.json')
  fs.mkdirSync(path.dirname(file), { recursive: true })
  fs.writeFileSync(file, '{ not json', 'utf8')
  const store = createStore({})
  assert.equal(store.settings.defaultMode, 'casual')
  assert.equal(store.settings.idleThresholdSec, 15)
  store.dispose()
})

test('pruneSessions removes dead session overrides', () => {
  const home = tempHome()
  process.env.DSH_HOME = home
  const store = createStore({})
  store.setSessionMode('a', 'smart', 'user')
  store.setSessionMode('b', 'foreground', 'user')
  store.pruneSessions(['a'])
  assert.equal(store.sessionMode('a'), 'smart')
  assert.equal(store.sessionMode('b'), undefined)
  store.dispose()
})
