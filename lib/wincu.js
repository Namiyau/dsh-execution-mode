/**
 * Read-only view of the installed Yu-tao-Li computer-use plugin.
 *
 * Execution Mode does not drive that plugin; it only needs to know which
 * execution channel its calls will use. The work mode ("quiet", "fast",
 * "hyperv") changes whether the backend may activate a window or stays on an
 * isolated VM desktop, so classification must not assume one mode.
 *
 * Every lookup is best effort: a missing package, a missing temp control
 * directory or a malformed settings file yields `available:false` and the
 * classifier falls back to per-call argument semantics.
 */

import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

const CONTROL_PREFIX = 'dsh-wcu-control-'
// Work-mode changes alter foreground routing, so policy reads must not reuse stale settings.
const SETTINGS_TTL_MS = 0
const VERSION_TTL_MS = 60000

function safeReadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function findSettings({ tmp = os.tmpdir(), pid = process.pid } = {}) {
  // WCU's adapter uses `dsh-wcu-control-${process.pid}-<nonce>`. Ignore other
  // DSH processes; their newest settings are not this Host's active route.
  const prefix = `${CONTROL_PREFIX}${pid}-`
  let names = []
  try {
    names = fs.readdirSync(tmp, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(prefix))
      .map((entry) => path.join(tmp, entry.name))
  } catch {
    return null
  }
  let best = null
  for (const dir of names) {
    const file = path.join(dir, 'settings.json')
    try {
      const stat = fs.statSync(file)
      if (!best || stat.mtimeMs > best.mtimeMs) best = { dir, file, mtimeMs: stat.mtimeMs }
    } catch {
      // This process-scoped control directory has no settings yet.
    }
  }
  if (!best) return null
  const settings = safeReadJson(best.file)
  if (!settings || typeof settings !== 'object') return null
  return { ...best, settings }
}

function resolveProfileDir(env = process.env, cwd = process.cwd()) {
  for (const key of ['DSH_PROFILE_DIR', 'DSH_ACTIVE_PROFILE_DIR', 'DSH_PROFILE_PATH']) {
    const value = env?.[key]
    if (typeof value === 'string' && value.trim() && path.isAbsolute(value)) return path.resolve(value)
  }

  const home = typeof env?.DSH_HOME === 'string' && env.DSH_HOME.trim()
    ? env.DSH_HOME
    : path.join(os.homedir(), '.dsh')
  for (const key of ['DSH_PROFILE', 'DSH_PROFILE_NAME', 'DSH_ACTIVE_PROFILE']) {
    const value = env?.[key]
    if (typeof value === 'string' && value.trim()) {
      return path.isAbsolute(value)
        ? path.resolve(value)
        : path.join(home, 'profiles', value.trim())
    }
  }

  // Some Host launchers place the process inside its selected profile tree.
  const parts = path.resolve(cwd).split(path.sep)
  for (let i = parts.length - 2; i >= 0; i -= 1) {
    if (parts[i].toLowerCase() === 'profiles' && parts[i + 1]) {
      return path.join(...parts.slice(0, i + 2))
    }
  }
  return null
}

function findVersion(profileDir) {
  if (typeof profileDir !== 'string' || profileDir.length === 0) return null
  const file = path.join(profileDir, 'node_modules', 'dsh-computer-use-win', 'package.json')
  try {
    const stat = fs.statSync(file)
    const pkg = safeReadJson(file)
    if (!pkg || typeof pkg.version !== 'string') return null
    return { version: pkg.version, file, profile: path.basename(profileDir), mtimeMs: stat.mtimeMs }
  } catch {
    return null
  }
}

function workModeOf(target) {
  if (target === 'hyperv') return 'hyperv'
  if (target === 'fast') return 'fast'
  if (target === 'quiet') return 'quiet'
  return 'unknown'
}

/** Create one cached probe per Host activation. */
export function createWincuProbe(options = {}) {
  const settingsTtl = options.settingsTtlMs ?? SETTINGS_TTL_MS
  const versionTtl = options.versionTtlMs ?? VERSION_TTL_MS
  const pid = Number.isSafeInteger(options.pid) ? options.pid : process.pid
  const tmp = options.tmp ?? os.tmpdir()
  const env = options.env ?? process.env
  const cwd = options.cwd ?? process.cwd()
  const profileDir = options.profileDir ?? resolveProfileDir(env, cwd)
  let settingsCache = null
  let settingsLoaded = false
  let settingsAt = 0
  let versionCache = null
  let versionLoaded = false
  let versionAt = 0

  function readSettings() {
    const now = Date.now()
    if (settingsLoaded && now - settingsAt < settingsTtl) return settingsCache
    settingsCache = findSettings({ tmp, pid })
    settingsLoaded = true
    settingsAt = now
    return settingsCache
  }

  function readVersion() {
    const now = Date.now()
    if (versionLoaded && now - versionAt < versionTtl) return versionCache
    versionCache = findVersion(profileDir)
    versionLoaded = true
    versionAt = now
    return versionCache
  }

  return {
    info() {
      // Test hook: a plain object replaces the local probe.
      const override = globalThis.__dshExecutionModeWincu
      if (override && typeof override === 'object') {
        const target = typeof override.desktopTarget === 'string' ? override.desktopTarget : 'unknown'
        return {
          available: override.available !== false,
          version: typeof override.version === 'string' ? override.version : null,
          profile: typeof override.profile === 'string' ? override.profile : null,
          processId: pid,
          desktopTarget: target,
          workMode: workModeOf(target),
          vmBackend: typeof override.vmBackend === 'string' ? override.vmBackend : '',
          browserFirst: override.browserFirst === true,
          browserEnabled: override.browserEnabled !== false,
          computerUseEnabled: override.computerUseEnabled !== false,
          source: 'test',
        }
      }
      const found = readSettings()
      const version = readVersion()
      const settings = found?.settings ?? {}
      const target = typeof settings.desktopTarget === 'string' ? settings.desktopTarget : 'unknown'
      return {
        available: found !== null,
        version: version?.version ?? null,
        profile: version?.profile ?? (profileDir ? path.basename(profileDir) : null),
        processId: pid,
        desktopTarget: target,
        workMode: workModeOf(target),
        vmBackend: typeof settings.vmBackend === 'string' ? settings.vmBackend : '',
        browserFirst: settings.browserFirst === true,
        browserEnabled: settings.browserEnabled !== false,
        computerUseEnabled: settings.computerUseEnabled !== false,
        source: found ? 'settings.json' : 'unavailable',
      }
    },
    dispose() {
      settingsCache = null
      settingsLoaded = false
      versionCache = null
      versionLoaded = false
    },
  }
}
