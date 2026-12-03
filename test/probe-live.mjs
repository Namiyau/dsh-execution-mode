/**
 * Live smoke test for the Windows activity probe and the v0.1.3 classifier.
 *
 * Read-only: starts the hidden helper, samples the foreground window once per
 * second for ~10 seconds, prints the five-level classification (no titles),
 * and exits. Run manually with `node test/probe-live.mjs`.
 */

import { createActivityHistory, createActivityProbe, createInputTracker, effectiveIdle } from '../lib/activity.js'
import { DEFAULT_SETTINGS, classifyActivity, normalizeSettings } from '../lib/policy.js'

const probe = createActivityProbe({ firstTimeoutMs: 20000 })
const tracker = createInputTracker()
const history = createActivityHistory({ windowMs: 10000 })
const settings = normalizeSettings({ ...DEFAULT_SETTINGS, defaultMode: 'smart' })

try {
  const startFirst = Date.now()
  const first = await probe.sample()
  const firstMs = Date.now() - startFirst
  console.log('first sample (%dms): ok=%s process=%s fullscreen=%s idle=%sms',
    firstMs, first.ok, first.process, first.fullscreen, first.idleMs)
  if (first.ok !== true) process.exitCode = 1

  let last = null
  for (let index = 0; index < 6; index++) {
    const sample = first.ok === true ? await probe.sample() : first
    const start = Date.now()
    const idle = effectiveIdle(sample, tracker)
    const normalized = { ...sample, idleMs: idle.idleMs }
    history.record(normalized, Date.now())
    const stats = history.stats()
    last = classifyActivity(normalized, settings, stats)
    console.log('t+%ds level=%s scene=%s events=%d confidence=%s idle=%ss (sample %dms)',
      index + 1, last.level, last.scene ?? '-', last.inputEvents, last.confidence,
      last.idleMs === null ? '?' : Math.round(last.idleMs / 1000), Date.now() - start)
    if (index < 5) await new Promise((resolve) => setTimeout(resolve, 1000))
  }

  if (!['idle', 'light', 'active', 'high', 'unknown'].includes(last.level)) {
    console.error('unexpected activity level')
    process.exitCode = 1
  }
} finally {
  probe.dispose()
  setTimeout(() => process.exit(process.exitCode ?? 0), 50).unref()
}
