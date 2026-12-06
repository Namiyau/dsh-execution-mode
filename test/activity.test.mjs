import test from 'node:test'
import assert from 'node:assert/strict'

import {
  createActivityHistory,
  createActivityProbe,
  createInputTracker,
  effectiveIdle,
  endAgentInput,
  markAgentInput,
  resetAgentInput,
} from '../lib/activity.js'

test('agent input is tracked per session and never counted as user activity', () => {
  const tracker = createInputTracker()
  const now = 1_000_000
  const sample = { ok: true, idleMs: 5000 }
  markAgentInput(tracker, sample, now, 'session-a')

  const own = effectiveIdle(sample, tracker, now + 1000, 'session-a')
  assert.equal(own.source, 'agent-masked')
  assert.ok(own.idleMs >= 5000)

  const other = effectiveIdle(sample, tracker, now + 1000, 'session-b')
  assert.equal(other.source, 'agent-other-masked')
  assert.ok(other.idleMs >= 5000, 'another session is not the active user')

  endAgentInput(tracker, 'session-a', now + 1200)
  const ended = effectiveIdle(sample, tracker, now + 1500, 'session-a')
  assert.equal(ended.source, 'agent-masked')

  resetAgentInput(tracker)
  assert.equal(effectiveIdle(sample, tracker, now + 2000, 'session-a').source, 'os')
})

test('newer user input wins over the agent baseline and resets bursts', () => {
  const tracker = createInputTracker()
  const now = 2_000_000
  markAgentInput(tracker, { ok: true, idleMs: 3000 }, now, 'session-a')
  // The OS idle is far smaller than the time since our input: the user typed.
  const user = effectiveIdle({ ok: true, idleMs: 100 }, tracker, now + 2000, 'session-a')
  assert.equal(user.source, 'os-user')
  assert.equal(user.idleMs, 100)
  assert.equal(tracker.sessions.size, 0)
  assert.equal(tracker.globalLastAt, 0)
})

test('activity history uses the configured window and can be re-windowed', () => {
  const history = createActivityHistory({ windowMs: 5000 })
  const base = 3_000_000
  for (let index = 0; index < 6; index++) {
    history.record({ ok: true, idleMs: 1000 }, base + index * 1000)
  }
  assert.equal(history.stats(base + 5000).samples, 6)
  history.setWindowMs(2000)
  const trimmed = history.stats(base + 5000)
  assert.ok(trimmed.samples < 6, 'older samples are dropped after re-windowing')
  assert.ok(trimmed.samples >= 1)
})

test('Windows probe reports bounded scene metadata and serializes requests', { skip: process.platform !== 'win32' }, async () => {
  const probe = createActivityProbe()
  try {
    const samples = await Promise.all([probe.sample(), probe.sample(), probe.sample()])
    for (const sample of samples) {
      assert.equal(sample.ok, true)
      assert.ok(sample.monitorCount >= 1)
      assert.ok(sample.coverRatio >= 0 && sample.coverRatio <= 1)
      assert.equal(typeof sample.media.playing, 'boolean')
      assert.equal(typeof sample.mediaSupported, 'boolean')
      assert.ok(Array.isArray(sample.micApps))
      assert.ok(Array.isArray(sample.camApps))
      assert.equal(typeof sample.micInUse, 'boolean')
      assert.equal(typeof sample.camInUse, 'boolean')
    }
  } finally {
    probe.dispose()
  }
})
