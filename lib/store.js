/**
 * Small JSON-backed state store for the execution-mode plugin.
 *
 * Holds the user settings, the per-session mode overrides, and the routing
 * diagnostics ring. Writes are debounced and atomic (tmp + rename); a missing
 * or corrupt file falls back to defaults instead of blocking activation.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import { AUTONOMY_FROM_MODE, AUTONOMY_IDS, DEFAULT_SETTINGS, MODE_IDS, REPORT_IDS, migrateSettings, normalizeAutonomy, normalizeReporting, normalizeSettings } from './policy.js'

const STATE_VERSION = 1
const WRITE_DELAY_MS = 800

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * v0.1.2 stored a bare mode string; v0.1.3 stores `{mode, source}`; v0.2.0 adds
 * an independent `autonomy` axis. Entries written before v0.2.0 derive their
 * autonomy from the old execution mode so existing sessions keep their
 * behaviour; `autonomySource: 'migrate'` marks that derivation.
 */
function normalizeSessionEntry(value) {
  if (typeof value === 'string' && MODE_IDS.includes(value)) {
    return {
      mode: value,
      source: 'user',
      autonomy: AUTONOMY_FROM_MODE[value] ?? DEFAULT_SETTINGS.defaultAutonomy,
      autonomySource: 'migrate',
      reporting: DEFAULT_SETTINGS.defaultReporting,
      reportingSource: 'migrate',
    }
  }
  if (isRecord(value) && MODE_IDS.includes(value.mode)) {
    const hasAutonomy = AUTONOMY_IDS.includes(value.autonomy)
    return {
      mode: value.mode,
      source: value.source === 'inherit' ? 'inherit' : 'user',
      autonomy: hasAutonomy ? value.autonomy : (AUTONOMY_FROM_MODE[value.mode] ?? DEFAULT_SETTINGS.defaultAutonomy),
      autonomySource: hasAutonomy
        ? (value.autonomySource === 'inherit' ? 'inherit' : 'user')
        : 'migrate',
      reporting: REPORT_IDS.includes(value.reporting) ? value.reporting : DEFAULT_SETTINGS.defaultReporting,
      reportingSource: REPORT_IDS.includes(value.reporting)
        ? (value.reportingSource === 'inherit' ? 'inherit' : 'user')
        : 'migrate',
    }
  }
  return undefined
}

function resolveDataDir() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'plugin-data', 'dsh-execution-mode')
}

/** Persisted shape. `log` is newest first. */
export function createStore(config = {}) {
  const dir = resolveDataDir()
  const file = path.join(dir, 'state.json')
  let state = {
    version: STATE_VERSION,
    settings: normalizeSettings({ ...DEFAULT_SETTINGS, ...pickConfig(config) }),
    sessions: {},
    log: [],
  }
  let timer = null
  let disposed = false

  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (raw && typeof raw === 'object') {
      const sessions = {}
      if (raw.sessions && typeof raw.sessions === 'object') {
        for (const [id, value] of Object.entries(raw.sessions)) {
          const entry = normalizeSessionEntry(value)
          if (entry !== undefined) sessions[id] = entry
        }
      }
      state = {
        version: STATE_VERSION,
        settings: normalizeSettings({
          ...state.settings,
          ...(raw.settings && typeof raw.settings === 'object' ? migrateSettings(raw.settings) : {}),
        }),
        sessions,
        log: Array.isArray(raw.log) ? raw.log.slice(0, 200) : [],
      }
    }
  } catch {
    // Missing or unreadable state is normal on first run.
  }

  const schedule = () => {
    if (disposed) return
    if (timer !== null) return
    timer = setTimeout(() => {
      timer = null
      flush()
    }, WRITE_DELAY_MS)
    if (typeof timer.unref === 'function') timer.unref()
  }

  const flush = () => {
    if (disposed) return
    const snapshot = {
      version: STATE_VERSION,
      settings: state.settings,
      sessions: state.sessions,
      log: state.log.slice(0, 200),
    }
    try {
      fs.mkdirSync(dir, { recursive: true })
      const tmp = `${file}.tmp`
      fs.writeFileSync(tmp, `${JSON.stringify(snapshot, null, 2)}\n`, 'utf8')
      fs.renameSync(tmp, file)
    } catch {
      // Persistence is best effort; the in-memory state remains authoritative.
    }
  }

  return {
    get settings() {
      return state.settings
    },
    /** Replace settings (already validated by normalizeSettings). */
    setSettings(patch) {
      state.settings = normalizeSettings({ ...state.settings, ...patch })
      schedule()
      return state.settings
    },
    /** Raw per-session override, or undefined. */
    sessionMode(sessionId) {
      if (typeof sessionId !== 'string') return undefined
      return state.sessions[sessionId]?.mode
    },
    /** `{mode, source}` for one session, or undefined. */
    sessionOverride(sessionId) {
      if (typeof sessionId !== 'string') return undefined
      const entry = state.sessions[sessionId]
      return entry === undefined ? undefined : { ...entry }
    },
    /** Raw per-session autonomy, or undefined. */
    sessionAutonomy(sessionId) {
      if (typeof sessionId !== 'string') return undefined
      return state.sessions[sessionId]?.autonomy
    },
    /** `{autonomy, source}` for one session, or undefined. */
    sessionAutonomyOverride(sessionId) {
      if (typeof sessionId !== 'string') return undefined
      const entry = state.sessions[sessionId]
      return entry === undefined ? undefined : { autonomy: entry.autonomy, source: entry.autonomySource }
    },
    /** Store an override; `source` is `user` (explicit) or `inherit` (follow parent). */
    setSessionMode(sessionId, mode, source = 'user') {
      if (typeof sessionId !== 'string' || sessionId.length === 0) return
      if (!MODE_IDS.includes(mode)) return
      const previous = state.sessions[sessionId]
      state.sessions[sessionId] = {
        mode,
        source: source === 'inherit' ? 'inherit' : 'user',
        autonomy: previous?.autonomy ?? state.settings.defaultAutonomy,
        autonomySource: previous?.autonomySource ?? 'user',
        reporting: previous?.reporting ?? state.settings.defaultReporting,
        reportingSource: previous?.reportingSource ?? 'user',
      }
      schedule()
    },
    /** Store an autonomy override without touching the execution mode. */
    setSessionAutonomy(sessionId, autonomy, source = 'user') {
      if (typeof sessionId !== 'string' || sessionId.length === 0) return
      if (!AUTONOMY_IDS.includes(autonomy)) return
      const previous = state.sessions[sessionId]
      state.sessions[sessionId] = {
        mode: previous?.mode ?? state.settings.defaultMode,
        source: previous?.source ?? 'user',
        autonomy,
        autonomySource: source === 'inherit' ? 'inherit' : 'user',
        reporting: previous?.reporting ?? state.settings.defaultReporting,
        reportingSource: previous?.reportingSource ?? 'user',
      }
      schedule()
    },
    /** Remove one session override. */
    clearSessionMode(sessionId) {
      if (typeof sessionId === 'string' && delete state.sessions[sessionId]) schedule()
    },
    /** Drop stored state for sessions that no longer exist (bounded housekeeping). */
    pruneSessions(liveIds) {
      let changed = false
      const live = liveIds instanceof Set ? liveIds : new Set(liveIds)
      for (const id of Object.keys(state.sessions)) {
        if (!live.has(id)) {
          delete state.sessions[id]
          changed = true
        }
      }
      if (changed) schedule()
    },
    /** Raw per-session reporting mode, or undefined. */
    sessionReporting(sessionId) {
      if (typeof sessionId !== 'string') return undefined
      return state.sessions[sessionId]?.reporting
    },
    /** `{reporting, source}` for one session, or undefined. */
    sessionReportingOverride(sessionId) {
      if (typeof sessionId !== 'string') return undefined
      const entry = state.sessions[sessionId]
      return entry === undefined ? undefined : { reporting: entry.reporting, source: entry.reportingSource }
    },
    /** Store a reporting override without touching the other two axes. */
    setSessionReporting(sessionId, reporting, source = 'user') {
      if (typeof sessionId !== 'string' || sessionId.length === 0) return
      if (!REPORT_IDS.includes(reporting)) return
      const previous = state.sessions[sessionId]
      state.sessions[sessionId] = {
        mode: previous?.mode ?? state.settings.defaultMode,
        source: previous?.source ?? 'user',
        autonomy: previous?.autonomy ?? state.settings.defaultAutonomy,
        autonomySource: previous?.autonomySource ?? 'user',
        reporting,
        reportingSource: source === 'inherit' ? 'inherit' : 'user',
      }
      schedule()
    },
    /** Append one routing diagnostic entry (newest first, bounded). */
    log(entry) {
      state.log.unshift({
        ts: new Date().toISOString(),
        ...entry,
      })
      const limit = state.settings.logSize
      if (state.log.length > limit) state.log.length = limit
      schedule()
    },
    getLog(limit = 30) {
      return state.log.slice(0, Math.max(1, Math.min(200, limit)))
    },
    clearLog() {
      state.log = []
      schedule()
    },
    stats() {
      return {
        sessions: Object.keys(state.sessions).length,
        log: state.log.length,
        file,
      }
    },
    flush,
    dispose() {
      if (timer !== null) {
        clearTimeout(timer)
        timer = null
      }
      // Write the final snapshot before sealing the store: `flush` refuses to
      // run after disposal.
      flush()
      disposed = true
    },
  }
}

/** Take only the tunables that the Cordis row may override. */
function pickConfig(config) {
  const source = config && typeof config === 'object' ? config : {}
  const picked = {}
  for (const key of ['defaultMode', 'defaultAutonomy', 'defaultReporting', 'idleThresholdSec', 'activityWindowSec', 'protectGames', 'protectVideo', 'protectMeetings', 'protectPresentations', 'protectScreenShare', 'smartNormalPolicy', 'smartProtectedPolicy', 'protectedApps', 'leaseMs', 'sampleCacheMs', 'monitorIntervalMs', 'mutexWaitMs', 'singleForegroundLease', 'logSize']) {
    if (source[key] !== undefined) picked[key] = source[key]
  }
  return picked
}
