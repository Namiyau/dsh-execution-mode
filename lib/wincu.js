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
const SETTINGS_TTL_MS = 15000
const VERSION_TTL_MS = 60000

function safeReadJson(file) {
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'))
  } catch {
    return null
  }
}

function findSettings() {
  const tmp = os.tmpdir()
  let names = []
  try {
    names = fs.readdirSync(tmp, { withFileTypes: true })
      .filter((entry) => entry.isDirectory() && entry.name.startsWith(CONTROL_PREFIX))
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
      // This control directory has no settings yet.
    }
  }
  if (!best) return null
  const settings = safeReadJson(best.file)
  if (!settings || typeof settings !== 'object') return null
  return { ...best, settings }
}

function findVersion() {
  const home = process.env.DSH_HOME || path.join(os.homedir(), '.dsh')
  const profiles = path.join(home, 'profiles')
  let names = []
  try {
    names = fs.readdirSync(profiles, { withFileTypes: true })
      .filter((entry) => entry.isDirectory())
      .map((entry) => entry.name)
  } catch {
    return null
  }
  let best = null
  for (const name of names) {
    const file = path.join(profiles, name, 'node_modules', 'dsh-computer-use-win', 'package.json')
    try {
      const stat = fs.statSync(file)
      const pkg = safeReadJson(file)
      if (!pkg || typeof pkg.version !== 'string') continue
      if (!best || stat.mtimeMs > best.mtimeMs) best = { version: pkg.version, file, mtimeMs: stat.mtimeMs }
    } catch {
      // Profile does not have the plugin.
    }
  }
  return best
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
  let settingsCache = null
  let settingsAt = 0
  let versionCache = null
  let versionAt = 0

  function readSettings() {
    const now = Date.now()
    if (settingsCache && now - settingsAt < settingsTtl) return settingsCache
    const found = findSettings()
    settingsCache = found
    settingsAt = now
    return found
  }

  function readVersion() {
    const now = Date.now()
    if (versionCache && now - versionAt < versionTtl) return versionCache
    versionCache = findVersion()
    versionAt = now
    return versionCache
  }

  return {
    info() {
      // Test hook: a plain object replaces the local probe.
      const override = globalThis.__dshExecutionModeWincu
      if (override && typeof override === 'object') {
        const target = typeof override.desktopTarget === 'string' ? override.desktopTarget : 'quiet'
        return {
          available: override.available !== false,
          version: typeof override.version === 'string' ? override.version : null,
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
      versionCache = null
    },
  }
}
