import test from 'node:test'
import assert from 'node:assert/strict'

import { createActivityHistory, createInputTracker, effectiveIdle, markAgentInput } from '../lib/activity.js'

test('effectiveIdle trusts the OS value without an Agent burst', () => {
  const tracker = createInputTracker()
  const result = effectiveIdle({ ok: true, idleMs: 42_000 }, tracker, 1_000_000)
  assert.equal(result.idleMs, 42_000)
  assert.equal(result.source, 'os')
})

test('effectiveIdle masks the Agent own input and grows from the baseline', () => {
  const tracker = createInputTracker()
  const now = 1_000_000
  markAgentInput(tracker, { ok: true, idleMs: 90_000 }, now)
  const result = effectiveIdle({ ok: true, idleMs: 300 }, tracker, now + 300)
  assert.equal(result.source, 'agent-masked')
  assert.ok(result.idleMs >= 90_000)
})

test('effectiveIdle detects newer real user input after our action', () => {
  const tracker = createInputTracker()
  const now = 1_000_000
  markAgentInput(tracker, { ok: true, idleMs: 90_000 }, now)
  const result = effectiveIdle({ ok: true, idleMs: 400 }, tracker, now + 5_000)
  assert.equal(result.source, 'os-user')
  assert.equal(result.idleMs, 400)
})

test('effectiveIdle reports unavailable for failed samples', () => {
  const result = effectiveIdle({ ok: false }, createInputTracker(), 1)
  assert.equal(result.idleMs, null)
  assert.equal(result.source, 'unavailable')
})

test('history counts input resets and becomes confident over 10 seconds', () => {
  const history = createActivityHistory({ windowMs: 10000 })
  const base = 1_000_000
  for (let index = 0; index < 6; index++) {
    history.record({ ok: true, idleMs: 500 }, base + index * 2000)
  }
  const stats = history.stats(base + 10_000)
  assert.ok(stats.inputEvents >= 3)
  assert.equal(stats.confidence, 'high')
  assert.equal(stats.samples, 6)
})

test('history ignores a long gap of no input', () => {
  const history = createActivityHistory({ windowMs: 10000 })
  const base = 1_000_000
  history.record({ ok: true, idleMs: 1000 }, base)
  history.record({ ok: true, idleMs: 3000 }, base + 2000)
  history.record({ ok: true, idleMs: 5000 }, base + 4000)
  history.record({ ok: true, idleMs: 7000 }, base + 6000)
  const stats = history.stats(base + 6000)
  assert.equal(stats.inputEvents, 0)
  assert.equal(stats.confidence, 'high')
})

test('history stays low-confidence with sparse samples', () => {
  const history = createActivityHistory({ windowMs: 10000 })
  history.record({ ok: true, idleMs: 1000 }, 1000)
  const stats = history.stats(2000)
  assert.equal(stats.confidence, 'low')
  assert.equal(stats.samples, 1)
})

test('history prunes samples outside the window', () => {
  const history = createActivityHistory({ windowMs: 10000 })
  const base = 1_000_000
  history.record({ ok: true, idleMs: 1000 }, base)
  history.record({ ok: true, idleMs: 500 }, base + 20_000)
  const stats = history.stats(base + 20_500)
  assert.equal(stats.samples, 1)
  assert.equal(stats.confidence, 'low')
})
