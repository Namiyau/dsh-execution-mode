/**
 * Small JSON-backed state store for dsh-execution-mode v0.4.0.
 *
 * Holds autonomy/reporting settings, per-session overrides, the decision
 * ledger and a bounded diagnostic log. Writes are debounced and atomic.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'
import {
  AUTONOMY_FROM_MODE,
  AUTONOMY_IDS,
  DEFAULT_SETTINGS,
  REPORT_IDS,
  migrateSettings,
  normalizeSettings,
} from './policy.js'

const STATE_VERSION = 3
const WRITE_DELAY_MS = 800
const BACKUP_NAME = 'state.v0.4.1.json'

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

/**
 * v0.3.0 sessions required `mode`. v0.4.0 keeps explicit autonomy/reporting,
 * deriving autonomy only from legacy mode when no explicit value existed.
 */
function normalizeSessionEntry(value) {
  if (typeof value === 'string') {
    return { autonomy: AUTONOMY_FROM_MODE[value] ?? 'your-call', autonomySource: 'migrate', reporting: 'quiet', reportingSource: 'migrate' }
  }
  if (!isRecord(value)) return undefined
  const hasAutonomy = AUTONOMY_IDS.includes(value.autonomy)
  const reporting = REPORT_IDS.includes(value.reporting) ? value.reporting : 'quiet'
  return {
    autonomy: hasAutonomy ? value.autonomy : (AUTONOMY_FROM_MODE[value.mode] ?? DEFAULT_SETTINGS.defaultAutonomy),
    autonomySource: hasAutonomy
      ? (value.autonomySource === 'inherit' ? 'inherit' : 'user')
      : (value.mode ? 'migrate' : 'user'),
    reporting,
    reportingSource: value.reportingSource === 'inherit' ? 'inherit' : (isRecord(value) && 'reporting' in value ? 'user' : 'migrate'),
  }
}

function resolveDataDir() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  return path.join(home, 'plugin-data', 'dsh-execution-mode')
}

export function createStore(config = {}) {
  const dir = resolveDataDir()
  const file = path.join(dir, 'state.json')
  let writing = false
  let writeAgain = false
  let state = {
    version: STATE_VERSION,
    settings: normalizeSettings({ ...DEFAULT_SETTINGS, ...pickConfig(config) }),
    sessions: {},
    tasks: {},
    ledger: { decisions: [], blockers: [] },
    log: [],
  }
  let timer = null
  let disposed = false
  let lastWriteError = ''

  try {
    const raw = JSON.parse(fs.readFileSync(file, 'utf8'))
    if (raw && typeof raw === 'object') {
      if ((raw.version ?? 1) < STATE_VERSION) {
        try { fs.copyFileSync(file, path.join(dir, BACKUP_NAME)) } catch { /* backup is best effort */ }
      }
      const sessions = {}
      if (raw.sessions && typeof raw.sessions === 'object') {
        for (const [id, value] of Object.entries(raw.sessions)) {
          const entry = normalizeSessionEntry(value)
          if (entry !== undefined) sessions[id] = entry
        }
      }
      const rawLedger = isRecord(raw.ledger) ? raw.ledger : {}
      const decisions = Array.isArray(rawLedger.decisions) ? rawLedger.decisions.slice(-500) : []
      for (const entry of decisions) {
        if (isRecord(entry) && !entry.rootId) entry.rootId = typeof entry.sessionId === 'string' ? entry.sessionId : (typeof entry.taskId === 'string' ? entry.taskId.split(':')[0] : '')
      }
      const blockers = Array.isArray(rawLedger.blockers) ? rawLedger.blockers.slice(-500) : []
      for (const entry of blockers) {
        if (isRecord(entry) && !entry.rootId) entry.rootId = typeof entry.sessionId === 'string' ? entry.sessionId : (typeof entry.taskId === 'string' ? entry.taskId.split(':')[0] : '')
      }
      state = {
        version: STATE_VERSION,
        settings: normalizeSettings({
          ...state.settings,
          ...(isRecord(raw.settings) ? migrateSettings(raw.settings) : {}),
        }),
        sessions,
        tasks: isRecord(raw.tasks) ? raw.tasks : {},
        ledger: { decisions, blockers },
        log: Array.isArray(raw.log) ? raw.log.slice(0, 200) : [],
      }
    }
  } catch {
    // Missing or unreadable state is normal on first run.
  }

  const schedule = () => {
    if (disposed || timer !== null) return
    timer = setTimeout(() => {
      timer = null
      flush()
    }, WRITE_DELAY_MS)
    if (typeof timer.unref === 'function') timer.unref()
  }

  const flush = () => {
    if (disposed) return false
    if (writing) { writeAgain = true; return !lastWriteError }
    writing = true
    let ok = true
    do {
      writeAgain = false
      try {
        fs.mkdirSync(dir, { recursive: true })
        const tmp = `${file}.tmp`
        fs.writeFileSync(tmp, `${JSON.stringify(state, null, 2)}\n`, 'utf8')
        fs.renameSync(tmp, file)
        lastWriteError = ''
        ok = true
      } catch {
        lastWriteError = 'state-write-failed'
        ok = false
      }
    } while (writeAgain)
    writing = false
    return ok
  }

  return {
    get settings() { return state.settings },
    setSettings(patch) {
      state.settings = normalizeSettings({ ...state.settings, ...patch })
      schedule()
      return state.settings
    },
    get ledger() { return state.ledger },
    setLedger(snapshot) {
      state.ledger = {
        decisions: Array.isArray(snapshot?.decisions) ? snapshot.decisions.slice(-500) : [],
        blockers: Array.isArray(snapshot?.blockers) ? snapshot.blockers.slice(-500) : [],
      }
      schedule()
    },
    get tasks() { return state.tasks },
    setTask(task) {
      if (!task || typeof task.id !== 'string' || !task.id) return
      state.tasks[task.id] = { ...task }
      schedule()
    },
    getTask(id) { return typeof id === 'string' ? state.tasks[id] : undefined },
    pruneTasks(liveIds) {
      let changed = false
      const live = liveIds instanceof Set ? liveIds : new Set(liveIds)
      for (const id of Object.keys(state.tasks)) {
        if (state.tasks[id].status === 'active' && !live.has(id)) { state.tasks[id] = { ...state.tasks[id], status: 'abandoned', endedAt: Date.now() }; changed = true }
      }
      if (changed) schedule()
    },
    sessionOverride(sessionId) {
      if (typeof sessionId !== 'string') return undefined
      const entry = state.sessions[sessionId]
      return entry === undefined ? undefined : { ...entry }
    },
    setSessionAutonomy(sessionId, autonomy, source = 'user') {
      if (typeof sessionId !== 'string' || !sessionId || !AUTONOMY_IDS.includes(autonomy)) return
      const previous = state.sessions[sessionId]
      state.sessions[sessionId] = {
        autonomy,
        autonomySource: source === 'inherit' ? 'inherit' : 'user',
        reporting: previous?.reporting ?? state.settings.defaultReporting,
        reportingSource: previous?.reportingSource ?? 'migrate',
      }
      schedule()
    },
    setSessionReporting(sessionId, reporting, source = 'user') {
      if (typeof sessionId !== 'string' || !sessionId || !REPORT_IDS.includes(reporting)) return
      const previous = state.sessions[sessionId]
      state.sessions[sessionId] = {
        autonomy: previous?.autonomy ?? state.settings.defaultAutonomy,
        autonomySource: previous?.autonomySource ?? 'migrate',
        reporting,
        reportingSource: source === 'inherit' ? 'inherit' : 'user',
      }
      schedule()
    },
    clearSession(sessionId) {
      if (typeof sessionId === 'string' && delete state.sessions[sessionId]) schedule()
    },
    pruneSessions(liveIds) {
      let changed = false
      const live = liveIds instanceof Set ? liveIds : new Set(liveIds)
      for (const id of Object.keys(state.sessions)) {
        if (!live.has(id)) { delete state.sessions[id]; changed = true }
      }
      if (changed) schedule()
    },
    log(entry) {
      state.log.unshift({ ts: new Date().toISOString(), ...entry })
      const limit = state.settings.ledgerLimit
      if (state.log.length > limit) state.log.length = limit
      schedule()
    },
    getLog(limit = 30) { return state.log.slice(0, Math.max(1, Math.min(200, Math.round(limit)))) },
    clearLog() { state.log = []; schedule() },
    stats() { return { sessions: Object.keys(state.sessions).length, log: state.log.length, decisions: state.ledger.decisions.length, blockers: state.ledger.blockers.length, file, backup: path.join(dir, BACKUP_NAME) } },
    get lastWriteError() { return lastWriteError },
    flush,
    dispose() {
      if (timer !== null) { clearTimeout(timer); timer = null }
      flush()
      disposed = true
    },
  }
}

function pickConfig(config) {
  const source = config && typeof config === 'object' ? config : {}
  const picked = {}
  for (const key of Object.keys(DEFAULT_SETTINGS)) {
    if (key !== 'settingsVersion' && source[key] !== undefined) picked[key] = source[key]
  }
  return picked
}
