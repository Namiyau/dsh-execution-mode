/**
 * Windows foreground activity probe.
 *
 * A single hidden PowerShell helper process is started on demand and kept warm
 * between requests. Each `sample` command returns one JSON line describing the
 * foreground window and the system last-input tick. No screen content, window
 * list, or key text is read.
 *
 * If the helper cannot start (missing PowerShell, policy block, timeout), the
 * probe reports `ok:false`; callers must treat that as `unknown`, never idle.
 */

import { spawn } from 'node:child_process'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = path.dirname(fileURLToPath(import.meta.url))
const SCRIPT = path.join(HERE, '..', 'scripts', 'activity.ps1')

const FIRST_TIMEOUT_MS = 12000
const REQUEST_TIMEOUT_MS = 3500
const IDLE_SHUTDOWN_MS = 10 * 60 * 1000

/** Heuristic window in which an OS idle timer is attributed to the Agent's own input. */
const AGENT_INPUT_SLACK_MS = 1200

/** Create the tracker used to separate Agent-simulated input from real user input. */
export function createInputTracker() {
  return {
    lastAgentInputAt: 0,
    burstStart: 0,
    baselineIdleMs: 0,
  }
}

/**
 * Record that the Agent is about to synthesize input. The idle value sampled
 * just before that action becomes the baseline the masked estimate grows from.
 */
export function markAgentInput(tracker, sample, now = Date.now()) {
  if (!tracker) return
  if (tracker.burstStart === 0) {
    tracker.burstStart = now
    tracker.baselineIdleMs = Number.isFinite(sample?.idleMs) ? Math.max(0, sample.idleMs) : 0
  }
  tracker.lastAgentInputAt = now
}

/**
 * Estimate the user's idle time while the Agent's own input resets the OS timer.
 *
 * If the OS idle value is smaller than the time since our last input (minus a
 * short slack), something else — the user — produced newer input; the burst is
 * reset and the raw value is trusted. Otherwise the raw timer is ours and the
 * estimate grows from the pre-action baseline.
 *
 * @returns {{idleMs:number|null, source:'os'|'agent-masked'|'os-user'|'unavailable'}}
 */
export function effectiveIdle(sample, tracker, now = Date.now()) {
  const raw = Number.isFinite(sample?.idleMs) ? Math.max(0, sample.idleMs) : null
  if (sample?.ok !== true || raw === null) return { idleMs: null, source: 'unavailable' }
  if (!tracker || tracker.lastAgentInputAt === 0 || now - tracker.lastAgentInputAt > 10000) {
    return { idleMs: raw, source: 'os' }
  }
  const sinceAgent = now - tracker.lastAgentInputAt
  if (raw + AGENT_INPUT_SLACK_MS < sinceAgent) {
    tracker.burstStart = 0
    tracker.lastAgentInputAt = 0
    return { idleMs: raw, source: 'os-user' }
  }
  const masked = Math.max(0, tracker.baselineIdleMs + (now - tracker.burstStart))
  return { idleMs: Math.min(masked, 24 * 60 * 60 * 1000), source: 'agent-masked' }
}

/** Build a 10-second input-frequency window from samples the Host already takes. */
export function createActivityHistory(options = {}) {
  const windowMs = options.windowMs ?? 10000
  const maxSamples = options.maxSamples ?? 24
  const samples = []
  return {
    record(sample, now = Date.now()) {
      if (sample?.ok !== true || !Number.isFinite(sample.idleMs)) return
      samples.push({ at: now, idleMs: Math.max(0, sample.idleMs) })
      while (samples.length > maxSamples) samples.shift()
      const cutoff = now - windowMs - 1000
      while (samples.length > 0 && samples[0].at < cutoff) samples.shift()
    },
    stats(now = Date.now()) {
      const cutoff = now - windowMs
      const recent = samples.filter((item) => item.at >= cutoff)
      let inputEvents = 0
      for (let index = 1; index < recent.length; index++) {
        const previous = recent[index - 1]
        const current = recent[index]
        const dt = current.at - previous.at
        if (dt <= 0) continue
        if (current.idleMs < previous.idleMs - 150) inputEvents += 1
        else if (current.idleMs < Math.min(1200, dt * 0.7)) inputEvents += 1
      }
      if (recent.length === 1 && recent[0].idleMs < Math.min(1200, windowMs * 0.5)) inputEvents = 1
      const spanMs = recent.length > 1 ? recent[recent.length - 1].at - recent[0].at : 0
      return {
        samples: recent.length,
        spanMs,
        inputEvents,
        confidence: spanMs >= 6000 && recent.length >= 3 ? 'high' : 'low',
        lastIdleMs: recent.length > 0 ? recent[recent.length - 1].idleMs : null,
      }
    },
    clear() {
      samples.length = 0
    },
    get size() {
      return samples.length
    },
  }
}

/** Build the probe. One instance per Host plugin activation. */
export function createActivityProbe(options = {}) {
  const scriptPath = options.scriptPath ?? SCRIPT
  const requestTimeoutMs = options.requestTimeoutMs ?? REQUEST_TIMEOUT_MS
  const firstTimeoutMs = options.firstTimeoutMs ?? FIRST_TIMEOUT_MS

  let child = null
  let ready = false
  let disposed = false
  let idleTimer = null
  let seq = 0
  let buffer = ''
  const pending = new Map()

  const clearIdle = () => {
    if (idleTimer !== null) {
      clearTimeout(idleTimer)
      idleTimer = null
    }
  }

  const scheduleIdleShutdown = () => {
    clearIdle()
    idleTimer = setTimeout(() => {
      idleTimer = null
      shutdown()
    }, IDLE_SHUTDOWN_MS)
    if (typeof idleTimer.unref === 'function') idleTimer.unref()
  }

  const failAll = (reason) => {
    for (const [, entry] of pending) {
      clearTimeout(entry.timer)
      entry.reject(new Error(reason))
    }
    pending.clear()
  }

  const cleanup = () => {
    clearIdle()
    const current = child
    child = null
    ready = false
    buffer = ''
    if (current) {
      try {
        current.kill()
      } catch {
        // The helper may already be gone.
      }
    }
  }

  function shutdown() {
    if (!child) return
    try {
      child.stdin.write('exit\n')
    } catch {
      // Ignore a closed pipe; the kill below is the backstop.
    }
    cleanup()
  }

  const onLine = (line) => {
    const text = line.trim()
    if (text.length === 0) return
    let parsed
    try {
      parsed = JSON.parse(text)
    } catch {
      return
    }
    // A warm-up pong is not a sample response.
    if (parsed && parsed.pong === true) return
    const key = [...pending.keys()][0]
    if (key === undefined) return
    const entry = pending.get(key)
    pending.delete(key)
    clearTimeout(entry.timer)
    entry.resolve(parsed)
  }

  const start = () => {
    if (child !== null) return child
    const ps = spawn('powershell.exe', [
      '-NoProfile',
      '-NonInteractive',
      '-ExecutionPolicy',
      'Bypass',
      '-WindowStyle',
      'Hidden',
      '-File',
      scriptPath,
    ], {
      windowsHide: true,
      stdio: ['pipe', 'pipe', 'pipe'],
    })
    child = ps
    ready = false
    ps.stdout.setEncoding('utf8')
    ps.stdout.on('data', (chunk) => {
      buffer += chunk
      let index = buffer.indexOf('\n')
      while (index >= 0) {
        const line = buffer.slice(0, index)
        buffer = buffer.slice(index + 1)
        onLine(line)
        index = buffer.indexOf('\n')
      }
    })
    ps.stderr.setEncoding('utf8')
    ps.stderr.on('data', () => {
      // Diagnostics are not needed; a fatal failure surfaces through timeouts.
    })
    ps.on('error', () => {
      failAll('activity helper failed to start')
      cleanup()
    })
    ps.on('exit', () => {
      failAll('activity helper exited')
      if (child === ps) cleanup()
    })
    ps.stdin.on('error', () => {
      // Writing after the helper died is reported by the request timeout.
    })
    return ps
  }

  /** Ask the helper for one sample. */
  function sample() {
    if (disposed) return Promise.reject(new Error('activity probe disposed'))
    const ps = start()
    const id = ++seq
    const timeout = ready ? requestTimeoutMs : firstTimeoutMs
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        pending.delete(id)
        reject(new Error(`activity sample timed out after ${timeout}ms`))
        // A hung helper is restarted on the next request.
        failAll('activity helper timed out')
        cleanup()
      }, timeout)
      if (typeof timer.unref === 'function') timer.unref()
      pending.set(id, { resolve: (value) => { ready = true; resolve(value) }, reject, timer })
      try {
        ps.stdin.write('sample\n')
      } catch (error) {
        pending.delete(id)
        clearTimeout(timer)
        reject(error instanceof Error ? error : new Error('cannot write to activity helper'))
        return
      }
      scheduleIdleShutdown()
    })
  }

  return {
    scriptPath,
    sample,
    /** Warm the helper so the first real foreground check is fast. */
    warm() {
      if (disposed || child) return
      const ps = start()
      scheduleIdleShutdown()
      try {
        ps.stdin.write('ping\n')
      } catch {
        // Ignore; the next sample restarts.
      }
    },
    dispose() {
      disposed = true
      shutdown()
    },
    get running() {
      return child !== null
    },
  }
}
