/**
 * v0.3.0 Tool Adapters: version-aware, read-only interpretation of the two
 * overlapping Windows computer-use plugins and the browser lanes.
 *
 * Adapters never modify other plugins, global settings or private memory.
 */

const WCU_MODES = new Set(['quiet', 'fast', 'hyperv', 'unknown'])
const COPYLEE_MODES = new Set(['collab', 'efficient', 'quiet', 'background'])

export function normalizeWcuMode(value) {
  return WCU_MODES.has(value) ? value : 'unknown'
}

export function normalizeCopyleeMode(value) {
  return COPYLEE_MODES.has(value) ? value : 'quiet'
}

/** Known strict-background arguments from installed WCU 0.6.6 / 0.6.7 source. */
export function wcuAdapter(name, args = {}, context = {}) {
  const a = args && typeof args === 'object' ? args : {}
  const action = String(a.action ?? name ?? '').replace(/^windows_computer_use_/u, '')
  const target = context?.wincu ?? {}
  const mode = normalizeWcuMode(target.desktopTarget)
  const page = typeof a.browserTab === 'string' && a.browserTab.length > 0 && a.browserTab !== 'desktop'
  const strict = (action === 'click' || action === 'double_click') && a.dispatch === 'background'
    || action === 'keypress' && a.dispatch === 'background'
    || action === 'type_text' && a.method === 'background'
    || action === 'set_value' && a.fallbackType === false
    || action === 'invoke' && a.fallbackClick === false
    || action === 'launch_app' && a.desktop === 'background'
  if (strict) {
    return { plugin: 'wincu', version: target.version ?? 'unknown', mode, channel: page ? 'browser' : mode === 'hyperv' ? 'vm' : 'uia', foreground: false, automaticFallback: false, evidence: 'wcu:strict-background' }
  }
  return {
    plugin: 'wincu', version: target.version ?? 'unknown', mode,
    channel: page ? 'browser' : mode === 'hyperv' ? 'vm' : (mode === 'fast' ? 'desktop' : 'uia'),
    foreground: null, automaticFallback: mode === 'quiet', evidence: 'wcu:route-requires-classifier',
  }
}

/** Copylee 1.2.5 work-mode semantics; config is read from the caller only. */
export function copyleeAdapter(name, args = {}, context = {}) {
  const a = args && typeof args === 'object' ? args : {}
  const workMode = normalizeCopyleeMode(context?.copylee?.workMode)
  const action = String(a.action ?? name ?? '')
  const uiAction = action === 'ui_action' || String(name ?? '') === 'ui_action'
  const browser = /^browser(?:\s|$)/iu.test(action)
  const hidden = action === 'open_application' && workMode === 'background'
  const looksForeground = a.foreground === true || action === 'browser_show' || (browser && a.visible === true)
  const backgroundCapable = uiAction || hidden || (browser && !looksForeground)
  if (looksForeground) {
    return { plugin: 'copylee', version: context?.copylee?.version ?? 'unknown', mode: workMode, channel: 'desktop', foreground: true, automaticFallback: false, evidence: 'copylee:explicit-foreground' }
  }
  if (backgroundCapable) {
    return { plugin: 'copylee', version: context?.copylee?.version ?? 'unknown', mode: workMode, channel: hidden ? 'hidden' : browser ? 'browser' : 'uia', foreground: false, automaticFallback: workMode === 'quiet', evidence: 'copylee:background-route' }
  }
  return { plugin: 'copylee', version: context?.copylee?.version ?? 'unknown', mode: workMode, channel: 'unknown', foreground: null, automaticFallback: workMode === 'quiet', evidence: 'copylee:needs-runtime-route' }
}

export function browserLaneAdapter(name) {
  const n = String(name ?? '')
  if (n.startsWith('mcp__playwright__')) return { lane: 'playwright-mcp', foreground: false, evidence: 'mcp-page' }
  if (n.startsWith('browser_')) return { lane: 'doyourweb', foreground: false, evidence: 'extension-page' }
  if (n === 'native_shared_browser') return { lane: 'native-shared-browser', foreground: false, evidence: 'embedded-preview' }
  return { lane: 'unknown', foreground: null, evidence: 'unclassified-browser' }
}

/** Explicitly report what can and cannot be coordinated before upstream adds hooks. */
export const FOREGROUND_COORDINATION = Object.freeze([
  { plugin: 'wincu', status: 'adapter', capability: 'strict-background args; quiet auto-fallback is conditional; no external permission hook' },
  { plugin: 'copylee', status: 'adapter', capability: 'workMode-aware; request_access owns native turn grant; no external permission hook' },
  { plugin: 'doyourweb', status: 'adapter', capability: 'page tools use CDP background; browserTabs.focus occupies foreground outside tool schema' },
  { plugin: 'playwright-mcp', status: 'adapter', capability: '--background avoids tab activation; arbitrary code or dialogs need classifier review' },
  { plugin: 'native-shared-browser', status: 'observer', capability: 'embedded preview; no known foreground promotion hook' },
])
