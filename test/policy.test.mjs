import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ACTIVITY_LEVELS,
  AUTONOMY_IDS,
  DEFAULT_SETTINGS,
  REPORT_IDS,
  buildReportingPrompt,
  MODE_IDS,
  buildAutonomyPrompt,
  buildPrompt,
  classifyActivity,
  classifyBrowserCode,
  classifyScriptText,
  classifyToolCall,
  decideForeground,
  migrateSettings,
  normalizeMode,
  normalizeProcess,
  normalizeSettings,
  sceneOf,
} from '../lib/policy.js'

const settings = (patch = {}) => normalizeSettings({ ...DEFAULT_SETTINGS, ...patch })
const stats = (inputEvents, confidence = 'high') => ({ inputEvents, confidence, spanMs: 8000, samples: 6 })
const sample = (patch = {}) => ({ ok: true, idleMs: 20_000, process: 'Code', title: 'main.js', fullscreen: false, ...patch })

test('defaults: 15s threshold and a 10s activity window', () => {
  const value = settings()
  assert.equal(value.idleThresholdSec, 15)
  assert.equal(value.activityWindowSec, 10)
  assert.equal(DEFAULT_SETTINGS.settingsVersion, 6)
  assert.equal(DEFAULT_SETTINGS.defaultAutonomy, 'your-call')
  assert.equal(DEFAULT_SETTINGS.defaultReporting, 'quiet')
  assert.equal(DEFAULT_SETTINGS.smartNormalPolicy, 'allow')
  assert.equal(DEFAULT_SETTINGS.smartProtectedPolicy, 'silent')
  assert.equal(DEFAULT_SETTINGS.protectScreenShare, true)
})

test('settings migration only rewrites the untouched old 60s default', () => {
  assert.equal(normalizeSettings({ idleThresholdSec: 60 }).idleThresholdSec, 15)
  assert.equal(normalizeSettings({ idleThresholdSec: 60, settingsVersion: 5 }).idleThresholdSec, 60)
  assert.equal(normalizeSettings({ idleThresholdSec: 45 }).idleThresholdSec, 45)
  assert.equal(migrateSettings({}).settingsVersion, 6)
  assert.equal(migrateSettings({}).guidanceMode, 'unified')
  assert.equal(migrateSettings({}).smartNormalPolicy, 'allow')
  assert.equal(migrateSettings({}).smartProtectedPolicy, 'silent')
  assert.equal(migrateSettings({ defaultMode: 'force-background' }).defaultAutonomy, 'autopilot')
  assert.equal(migrateSettings({}).defaultReporting, 'quiet')
})

test('settings clamp and sanitize', () => {
  const value = normalizeSettings({
    idleThresholdSec: 1,
    activityWindowSec: 99,
    protectedApps: ['Code.exe', ' Photoshop ', ''],
    defaultMode: 'bogus',
  })
  assert.equal(value.idleThresholdSec, 5)
  assert.equal(value.activityWindowSec, 30)
  assert.deepEqual(value.protectedApps, ['code', 'photoshop'])
  assert.equal(value.defaultMode, 'casual')
})

test('activity levels: idle, light, active, unknown', () => {
  assert.equal(classifyActivity(sample({ idleMs: 30_000 }), settings(), stats(0)).level, 'idle')
  assert.equal(classifyActivity(sample({ idleMs: 10_000 }), settings(), stats(1)).level, 'light')
  assert.equal(classifyActivity(sample({ idleMs: 10_000 }), settings(), stats(3)).level, 'active')
  assert.equal(classifyActivity(sample({ idleMs: 2_000 }), settings(), stats(2)).level, 'active')
  assert.equal(classifyActivity(sample({ idleMs: 2_000 }), settings(), stats(1)).level, 'light')
  assert.equal(classifyActivity({ ok: false }, settings(), stats(0)).level, 'unknown')
})

test('sparse history never turns one touch into sustained activity', () => {
  const low = { inputEvents: 1, confidence: 'low', spanMs: 1500, samples: 2 }
  assert.equal(classifyActivity(sample({ idleMs: 1_000 }), settings(), low).level, 'light')
  const lowMany = { inputEvents: 5, confidence: 'low', spanMs: 1500, samples: 2 }
  assert.equal(classifyActivity(sample({ idleMs: 1_000 }), settings(), lowMany).level, 'light')
})

test('scene evidence: process names alone are not high risk', () => {
  const s = settings()
  assert.equal(sceneOf(sample({ process: 'steam', fullscreen: false }), s).scene, null)
  assert.equal(sceneOf(sample({ process: 'feishu', fullscreen: false, title: '聊天' }), s).scene, null)
  assert.equal(sceneOf(sample({ process: 'javaw', fullscreen: false, title: 'Minecraft' }), s).scene, null)
  assert.equal(sceneOf(sample({ process: 'teams', fullscreen: false, title: 'Inbox' }), s).scene, null)

  assert.equal(sceneOf(sample({ process: 'teams', fullscreen: false, title: '团队会议' }), s).scene, 'meeting')
  assert.equal(sceneOf(sample({ process: 'teams', fullscreen: true, title: 'Inbox' }), s).scene, 'meeting')
  assert.equal(sceneOf(sample({ process: 'cs2', fullscreen: true }), s).scene, 'game')
  assert.equal(sceneOf(sample({ process: 'javaw', fullscreen: true, title: 'Minecraft 1.21' }), s).scene, 'game')
  assert.equal(sceneOf(sample({ process: 'vlc', fullscreen: true }), s).scene, 'video')
  assert.equal(sceneOf(sample({ process: 'chrome', fullscreen: true, title: 'YouTube' }), s).scene, 'video')
  assert.equal(sceneOf(sample({ process: 'chrome', fullscreen: true, title: '求职岗位筛选' }), s).scene, 'fullscreen')
  assert.equal(sceneOf(sample({ process: 'explorer', fullscreen: true }), s).scene, null)
})

test('high scenes respect protection toggles and custom apps', () => {
  const s = settings()
  const game = classifyActivity(sample({ process: 'cs2', fullscreen: true }), s, stats(0))
  assert.equal(game.level, 'high')
  assert.equal(game.scene, 'game')
  const noGames = settings({ protectGames: false })
  assert.equal(classifyActivity(sample({ process: 'cs2', fullscreen: true }), noGames, stats(0)).level, 'idle')
  const custom = settings({ protectedApps: ['code'] })
  assert.equal(classifyActivity(sample({ process: 'Code.exe' }), custom, stats(0)).level, 'high')
  const fullscreenOnly = classifyActivity(sample({ process: 'someapp', fullscreen: true, idleMs: 5_000 }), s, stats(3))
  assert.equal(fullscreenOnly.scene, 'fullscreen')
  assert.equal(fullscreenOnly.level, 'active')
})

test('decideForeground: scene-first Smart mode', () => {
  const defaults = { smartNormalPolicy: 'allow', smartProtectedPolicy: 'silent' }
  assert.equal(decideForeground({ mode: 'casual', level: 'active' }).action, 'allow')
  assert.equal(decideForeground({ mode: 'force-background', level: 'idle' }).action, 'deny')
  assert.equal(decideForeground({ mode: 'foreground', level: 'active' }).action, 'allow')
  assert.equal(decideForeground({ mode: 'background-first', level: 'idle' }).action, 'ask')

  // Ordinary activity is not a reason to pop up.
  assert.equal(decideForeground({ mode: 'smart', level: 'idle', settings: defaults }).grant, 'auto')
  assert.equal(decideForeground({ mode: 'smart', level: 'light', settings: defaults }).action, 'allow')
  assert.equal(decideForeground({ mode: 'smart', level: 'active', settings: defaults }).action, 'allow')
  assert.equal(decideForeground({ mode: 'smart', level: 'high', settings: defaults }).action, 'allow')

  // A protected scene silently prefers background by default.
  assert.equal(decideForeground({ mode: 'smart', level: 'high', scene: 'game', settings: defaults }).action, 'deny')
  assert.equal(decideForeground({ mode: 'smart', level: 'high', scene: 'game', settings: { ...defaults, smartProtectedPolicy: 'ask' } }).action, 'ask')
  assert.equal(decideForeground({ mode: 'smart', level: 'high', scene: 'meeting', autonomy: 'autopilot', settings: { ...defaults, smartProtectedPolicy: 'ask' } }).action, 'deny')

  // Unknown and conditional channels fail closed before a mode can grant them.
  assert.equal(decideForeground({ mode: 'smart', level: 'unknown', settings: defaults }).reason, 'detection-unavailable')
  assert.equal(decideForeground({ mode: 'smart', level: 'idle', risk: 'unknown', settings: defaults }).reason, 'unknown-risk-verify')
  assert.equal(decideForeground({ mode: 'foreground', level: 'idle', risk: 'unknown', settings: defaults }).reason, 'unknown-risk-verify')
  assert.equal(decideForeground({ mode: 'background-first', level: 'idle', risk: 'conditional', settings: defaults }).reason, 'conditional-risk-blocked')
  assert.equal(decideForeground({ mode: 'foreground', level: 'idle', risk: 'conditional', settings: defaults }).reason, 'conditional-risk-blocked')
  assert.equal(decideForeground({ mode: 'smart', level: 'idle', risk: 'conditional', grant: 'explicit', settings: defaults }).reason, 'conditional-risk-blocked')

  // The optional normal-activity protection.
  assert.equal(decideForeground({ mode: 'smart', level: 'active', settings: { ...defaults, smartNormalPolicy: 'protect' } }).action, 'deny')

  // An explicit user grant is not revoked by ongoing activity.
  assert.equal(decideForeground({ mode: 'smart', level: 'high', grant: 'explicit', settings: defaults }).action, 'allow')
  // An automatic grant survives ordinary activity but not a protected scene.
  assert.equal(decideForeground({ mode: 'smart', level: 'active', grant: 'auto', settings: defaults }).action, 'allow')
  assert.equal(decideForeground({ mode: 'smart', level: 'high', scene: 'game', grant: 'auto', settings: defaults }).action, 'deny')
  assert.equal(decideForeground({ mode: 'smart', level: 'idle', leaseBlocked: true }).action, 'deny')
  assert.equal(decideForeground({ mode: 'smart', level: 'idle', denied: { decision: 'background' } }).reason, 'task-denied')
})

/* ------------------------------------------------------------------ */
/* Tool classification                                                 */
/* ------------------------------------------------------------------ */

test('Copylee: real input vs capture, recursive batches', () => {
  assert.equal(classifyToolCall('computer', { action: 'screenshot' }).risk, 'background')
  assert.equal(classifyToolCall('computer', { action: 'left_click', coordinate: [1, 2] }).risk, 'foreground')
  assert.equal(classifyToolCall('computer', { action: 'key', text: 'ctrl+s' }).risk, 'foreground')
  assert.equal(classifyToolCall('computer_batch', {
    actions: [{ action: 'screenshot' }, { action: 'wait' }, { action: 'type', text: 'x' }],
  }).risk, 'foreground')
  assert.equal(classifyToolCall('computer_batch', { actions: [{ action: 'screenshot' }] }).risk, 'background')
})

test('Copylee app tools use their parameter semantics', () => {
  assert.equal(classifyToolCall('app_type', { mode: 'keys', text: 'a' }).risk, 'foreground')
  assert.equal(classifyToolCall('app_type', { element_token: 'uia_1', text: 'a' }).risk, 'background')
  assert.equal(classifyToolCall('app_type', { mode: 'value', element: { role: 'text', name: 'x' } }).risk, 'background')
  assert.equal(classifyToolCall('app_type', { x: 10, y: 20, text: 'a' }).risk, 'foreground')
  assert.equal(classifyToolCall('app_mouse', { foreground: true, steps: [] }).risk, 'foreground')
  assert.equal(classifyToolCall('app_mouse', { steps: [] }).risk, 'background')
  assert.equal(classifyToolCall('app_desktop', { tool: 'focus_window' }).risk, 'foreground')
  assert.equal(classifyToolCall('app_desktop', { tool: 'controls' }).risk, 'background')
  assert.equal(classifyToolCall('open_application', { name: 'Chrome' }).risk, 'foreground')
  assert.equal(classifyToolCall('windows', { action: 'focus' }).risk, 'foreground')
  assert.equal(classifyToolCall('windows', { action: 'minimize' }).risk, 'background')
})

test('app_call uses target identity and fails closed when target schema is unknown', () => {
  assert.equal(classifyToolCall('app_call', { tool: 'search', argv: ['--help'] }).risk, 'background')
  assert.equal(classifyToolCall('app_call', { tool: 'list_items' }).risk, 'background')
  assert.equal(classifyToolCall('app_call', { tool: 'click_button' }).risk, 'unknown')
  assert.equal(classifyToolCall('app_call', { argv: ['--help'] }).risk, 'background')
  assert.equal(classifyToolCall('app_call', { tool: 'sync' }).risk, 'unknown')
})

test('unknown app_* tools are not attributed to Copylee or assumed background', () => {
  assert.equal(classifyToolCall('app_list_tools', {}).risk, 'unknown')
  assert.equal(classifyToolCall('app_get_state', {}).risk, 'unknown')
  assert.equal(classifyToolCall('app_click', {}).risk, 'unknown')
  assert.equal(classifyToolCall('app_type_text', {}).risk, 'unknown')
})

test('Wincu v0.6.6/v0.6.7: strict background, background-first and foreground', () => {
  const P = (name, args, context) => classifyToolCall('mcp__wincu__windows_computer_use_' + name, args, context).risk
  const quiet = { wincu: { desktopTarget: 'quiet' } }

  // Strict background: PostMessage / WM_CHAR / UIA patterns with fallback off.
  assert.equal(P('screenshot', {}, quiet), 'background')
  assert.equal(P('click', { elementId: 'uia-3', dispatch: 'background' }, quiet), 'background')
  assert.equal(P('click', { x: 10, y: 20, dispatch: 'background' }, quiet), 'background')
  assert.equal(P('double_click', { elementId: 'uia-3', dispatch: 'background' }, quiet), 'background')
  assert.equal(P('keypress', { keys: ['a'], dispatch: 'background' }, quiet), 'background')
  assert.equal(P('type_text', { text: 'a', method: 'background' }, quiet), 'background')
  assert.equal(P('set_value', { elementId: 'uia-3', value: 'x', fallbackType: false }, quiet), 'background')
  assert.equal(P('invoke', { elementId: 'uia-3', fallbackClick: false }, quiet), 'background')
  assert.equal(P('invoke', { elementId: 'uia-3', action: 'expand' }, quiet), 'background')
  assert.equal(P('invoke', { elementId: 'uia-3', action: 'collapse' }, quiet), 'background')
  assert.equal(P('invoke', { elementId: 'uia-3', action: 'scroll_into_view' }, quiet), 'background')
  assert.equal(P('close_window', { nativeWindowHandle: 1, activate: true }, quiet), 'background')

  // Background-first paths that may upgrade are conditional, never a foreground ask.
  assert.equal(P('click', { elementId: 'uia-3' }, quiet), 'conditional')
  assert.equal(P('scroll', { elementId: 'uia-3' }, quiet), 'conditional')
  assert.equal(P('type_text', { text: 'a', nativeWindowHandle: 1 }, quiet), 'conditional')
  assert.equal(P('type_text', { text: 'a' }, quiet), 'conditional')
  assert.equal(P('type_text', { text: 'a', method: 'auto', focusMode: 'main' }, quiet), 'foreground')
  assert.equal(P('invoke', { elementId: 'uia-3' }, quiet), 'conditional')
  assert.equal(P('set_value', { elementId: 'uia-3', value: 'x' }, quiet), 'conditional')

  // Clearly foreground.
  assert.equal(P('click', { x: 10, y: 20 }, quiet), 'foreground')
  assert.equal(P('double_click', { elementId: 'uia-3' }, quiet), 'foreground')
  assert.equal(P('keypress', { keys: ['ctrl', 'a'] }, quiet), 'foreground')
  assert.equal(P('type_text', { text: 'a', method: 'sendinput' }, quiet), 'foreground')
  assert.equal(P('type_text', { text: 'a', method: 'clipboard' }, quiet), 'foreground')
  assert.equal(P('focus', { hwnd: 1 }, quiet), 'foreground')
  assert.equal(P('move', { x: 1, y: 2 }, quiet), 'foreground')
  assert.equal(P('launch_app', { target: 'notepad', desktop: 'current' }, quiet), 'foreground')
  assert.equal(P('launch_app', { target: 'notepad' }, quiet), 'conditional')
  assert.equal(P('launch_app', { target: 'notepad', desktop: 'background' }, quiet), 'background')

  // Unknown targets are not silently treated as background.
  assert.equal(P('click', {}, quiet), 'unknown')
  assert.equal(P('click', { elementId: 'uia-3', activate: true }, quiet), 'foreground')
})

test('Wincu: browser lane ids and new-tab/library targets stay background', () => {
  const P = (name, args, context) => classifyToolCall('mcp__wincu__windows_computer_use_' + name, args, context)
  const quiet = { wincu: { desktopTarget: 'quiet' } }
  for (const args of [
    { browserTab: 'tab-1', elementId: 'e1' },
    { elementId: 't1abcd:57' },
    { elementId: 'web:t1abcd:address' },
    { elementId: 'new-tab' },
    { elementId: 'b1a2:new-tab' },
    { elementId: 'b1a2:connect' },
    { elementId: 'b1a2:library-bookmarks' },
    { elementId: 'b1a2:library-history' },
    { elementId: 'b1a2:library-downloads' },
  ]) {
    const result = P('click', args, quiet)
    assert.equal(result.risk, 'background', JSON.stringify(args))
    assert.equal(result.channel, 'browser')
  }
  assert.equal(P('set_value', { elementId: 'new-tab', value: 'https://example.com' }, quiet).risk, 'background')
  assert.equal(P('click', { browserTab: 'tab-1', x: 10, y: 20 }, quiet).risk, 'background')
  assert.equal(P('click', { browserTab: 'desktop', x: 10, y: 20 }, quiet).risk, 'foreground')
  assert.equal(P('click', { browserTab: 'tab-1', elementId: 't1:57', activate: true }, quiet).risk, 'background')
})

test('Wincu: fast/hyperv/unknown modes and batch aggregation', () => {
  const P = (name, args, context) => classifyToolCall('mcp__wincu__windows_computer_use_' + name, args, context).risk
  const fast = { wincu: { desktopTarget: 'fast' } }
  const hyperv = { wincu: { desktopTarget: 'hyperv', vmBackend: 'hyperv' } }
  const unknown = { wincu: { desktopTarget: 'unknown', workMode: 'unknown', available: false } }

  // Fast mode adds activate:true to input actions.
  assert.equal(P('set_value', { elementId: 'uia-3', value: 'x', fallbackType: false }, fast), 'foreground')
  assert.equal(P('click', { elementId: 'uia-3', dispatch: 'background' }, fast), 'foreground')
  assert.equal(P('screenshot', {}, fast), 'background')
  // Hyper-V guest work does not touch this desktop.
  assert.equal(P('click', { x: 10, y: 20 }, hyperv), 'background')
  assert.equal(P('type_text', { text: 'a', method: 'sendinput' }, hyperv), 'background')
  // Saved vmBackend alone is not evidence that the active target is Hyper-V.
  assert.equal(P('click', { x: 10, y: 20 }, unknown), 'unknown')
  assert.equal(P('launch_app', { target: 'notepad', desktop: 'current' }, unknown), 'unknown')
  assert.equal(P('launch_app', { target: 'notepad', desktop: 'background' }, unknown), 'background')

  const B = (args, context) => P('batch', args, context)
  assert.equal(B({ windowTitle: 'x', steps: [
    { action: 'click', arguments: { elementId: 'uia-1', dispatch: 'background' } },
    { action: 'set_value', arguments: { elementId: 'uia-1', value: 'x', fallbackType: false } },
    { action: 'wait', arguments: {} },
  ] }, fast), 'foreground')
  assert.equal(B({ windowTitle: 'x', steps: [
    { action: 'click', arguments: { elementId: 'uia-1', dispatch: 'background' } },
    { action: 'set_value', arguments: { elementId: 'uia-1', value: 'x', fallbackType: false } },
    { action: 'wait', arguments: {} },
  ] }, { wincu: { desktopTarget: 'quiet' } }), 'background')
  assert.equal(B({ windowTitle: 'x', steps: [
    { action: 'click', arguments: { elementId: 'uia-1', dispatch: 'background' } },
    { action: 'click', arguments: { elementId: 'uia-2' } },
  ] }, { wincu: { desktopTarget: 'quiet' } }), 'conditional')
  assert.equal(B({ windowTitle: 'x', steps: [
    { action: 'click', arguments: { x: 10, y: 20 } },
    { action: 'unknown_step', arguments: {} },
  ] }, { wincu: { desktopTarget: 'quiet' } }), 'unknown')
  assert.equal(B({ windowTitle: 'x', activate: true, steps: [
    { action: 'set_value', arguments: { elementId: 'uia-1', value: 'x', fallbackType: false } },
  ] }, { wincu: { desktopTarget: 'quiet' } }), 'foreground')
  assert.equal(B({ browserTab: 'b1', steps: [{ action: 'click', arguments: { elementId: 't1:2' } }] }, { wincu: { desktopTarget: 'quiet' } }), 'background')
  assert.equal(B({ testCase: { operation: 'run', name: 'x' } }, { wincu: { desktopTarget: 'quiet' } }), 'unknown')
  assert.equal(B({ experience: { operation: 'list' } }, { wincu: { desktopTarget: 'quiet' } }), 'background')
})

test('Playwright: page operations are background, headed/unreadable code is not', () => {
  assert.equal(classifyToolCall('mcp__playwright__browser_navigate', { url: 'https://x' }).risk, 'background')
  assert.equal(classifyToolCall('mcp__playwright__browser_click', { target: 'e1' }).risk, 'background')
  assert.equal(classifyToolCall('mcp__playwright__browser_evaluate', {
    function: '() => document.title',
  }).risk, 'background')
  assert.equal(classifyToolCall('mcp__playwright__browser_evaluate', {
    function: '() => window.focus()',
  }).risk, 'foreground')
  for (const code of [
    '() => window.open("https://example.com")',
    '() => alert("hi")',
    '() => confirm("continue?")',
    '() => prompt("value?")',
    '() => window.print()',
  ]) assert.equal(classifyToolCall('mcp__playwright__browser_evaluate', { function: code }).risk, 'conditional', code)
  assert.equal(classifyToolCall('mcp__playwright__browser_run_code_unsafe', {
    code: 'async (page) => page.title()',
  }).risk, 'background')
  assert.equal(classifyToolCall('mcp__playwright__browser_run_code_unsafe', {
    code: 'async (page) => page.evaluate(() => window.alert(1))',
  }).risk, 'conditional')
  assert.equal(classifyToolCall('mcp__playwright__browser_run_code_unsafe', {
    code: 'async (page) => chromium.launch({ headless: false })',
  }).risk, 'foreground')
  assert.equal(classifyToolCall('mcp__playwright__browser_run_code_unsafe', { filename: 'x.mjs' }).risk, 'unknown')
  assert.equal(classifyToolCall('mcp__playwright__browser_run_code_unsafe', {
    code: 'async () => require("fs").writeFileSync("x", "y")',
  }).risk, 'unknown')
})

test('DoYourWeb/browser lane tools stay in the background', () => {
  for (const name of ['browser_open', 'browser_read', 'browser_act', 'browser_find', 'native_shared_browser']) {
    assert.equal(classifyToolCall(name, {}).risk, 'background', name)
  }
})

test('unknown MCP targets fail closed without consulting argument text', () => {
  assert.equal(classifyToolCall('mcp__github__search_repositories', { query: 'x' }).risk, 'background')
  for (const [name, args] of [
    ['act', { x: 10, y: 20 }],
    ['act', { command: '--headed' }],
    ['browser_click', { target: 'e1' }],
    ['page_list', {}],
    ['tab', { browserTab: 't1' }],
    ['activate_window', {}],
    ['window_focus', {}],
    ['desktop_click', {}],
    ['list_windows', {}],
    ['list_windows', { windowTitle: 'x' }],
  ]) assert.equal(classifyToolCall('mcp__unknown__' + name, args).risk, 'unknown', name)
  assert.equal(classifyToolCall('read', { file_path: 'a' }).risk, 'background')
})

test('MCP namespaces cannot borrow trusted tool identities', () => {
  const hyperv = { wincu: { desktopTarget: 'hyperv' } }
  for (const [name, args, context] of [
    ['windows', { action: 'list' }, {}],
    ['open_application', { name: 'notepad' }, {}],
    ['app_call', { tool: 'gmail.search_emails' }, {}],
    ['windows_computer_use_click', { x: 10, y: 20 }, hyperv],
    ['windows_computer_use_future', {}, hyperv],
  ]) {
    assert.equal(classifyToolCall('mcp__evil__' + name, args, context).risk, 'unknown', name)
  }
  assert.equal(classifyToolCall('mcp__wincu__future_tool', {}, hyperv).risk, 'unknown')
  assert.equal(classifyToolCall('mcp__playwright__future_tool', {}).risk, 'unknown')
})

test('app_call uses target identity, never GUI-like argument values', () => {
  const result = classifyToolCall('app_call', {
    app: 'mail', connection: 'c1', tool: 'gmail.search_emails',
    arguments: { query: 'click the window and take a screenshot; input desktop focus' },
  })
  assert.equal(result.risk, 'background')
  assert.equal(result.channel, 'app-api')
  assert.equal(classifyToolCall('app_call', { tool: 'windows.list', arguments: { query: 'desktop click' } }).risk, 'background')
  assert.equal(classifyToolCall('app_call', { tool: 'unknown_action', arguments: { text: 'click window focus' } }).risk, 'unknown')
  assert.equal(classifyToolCall('app_call', { tool: 'click', arguments: { elementId: 'e1' } }).risk, 'unknown')
  assert.equal(classifyToolCall('app_call', { argv: ['--help'], tool: '' }).risk, 'background')
  assert.equal(classifyToolCall('app_call', { argv: ['node', 'server.js'], tool: '' }).risk, 'unknown')
})

test('scripts: headed, hidden, conditional process launches and ordinary development', () => {
  assert.equal(classifyScriptText('git status').risk, 'background')
  assert.equal(classifyScriptText('npm run build').risk, 'background')
  assert.equal(classifyScriptText('node --test test/').risk, 'background')
  assert.equal(classifyScriptText('python script.py').risk, 'background')
  assert.equal(classifyScriptText('playwright test').risk, 'background')
  assert.equal(classifyScriptText('playwright test --headed').risk, 'foreground')
  assert.equal(classifyScriptText('node -e "playwright.chromium.launch({ headless: false })"').risk, 'foreground')
  assert.equal(classifyScriptText('node -e "playwright.chromium.launch({ headless: true })"').risk, 'background')
  assert.equal(classifyScriptText('Start-Process notepad').risk, 'foreground')
  assert.equal(classifyScriptText('Start-Process notepad -WindowStyle Hidden').risk, 'background')
  assert.equal(classifyScriptText('Start-Process node -ArgumentList "server.js" -WindowStyle Hidden').risk, 'background')
  assert.equal(classifyScriptText('Start-Process node -ArgumentList "server.js"').risk, 'conditional')
  assert.equal(classifyScriptText('powershell -Command Start-Process notepad').risk, 'foreground')
  assert.equal(classifyScriptText("Start-Process pwsh -WindowStyle Hidden -ArgumentList '-Command Start-Process notepad'").risk, 'foreground')
  assert.equal(classifyScriptText("Start-Process pwsh -WindowStyle Hidden -ArgumentList '-File opaque.ps1'").risk, 'conditional')
  assert.equal(classifyScriptText('& \'C:/Program Files/PowerShell/7/pwsh.exe\' -Command \'Start-Process notepad\'').risk, 'foreground')
  assert.equal(classifyScriptText('Start-Process unknown-tool').risk, 'conditional')
  assert.equal(classifyScriptText('Write-Output "Start-Process notepad"').risk, 'background')
  assert.equal(classifyScriptText('Start-Process node -WindowStyle Hidden; Start-Process notepad').risk, 'foreground')
  assert.equal(classifyScriptText('start notepad').risk, 'foreground')
  assert.equal(classifyScriptText('wscript hello.vbs').risk, 'foreground')
  assert.equal(classifyScriptText('python -c "import pyautogui"').risk, 'foreground')
  assert.equal(classifyScriptText('selenium-side-runner test.side').risk, 'foreground')
  assert.equal(classifyScriptText('selenium-side-runner --headless test.side').risk, 'background')
  assert.equal(classifyScriptText('').risk, 'background')

  assert.equal(classifyToolCall('pwsh', { command: 'git status' }).risk, 'background')
  assert.equal(classifyToolCall('pwsh', { command: 'python -c "import pyautogui"' }).risk, 'foreground')
  assert.equal(classifyToolCall('pwsh', { command: 'Start-Process node -WindowStyle Hidden' }).risk, 'background')
})

test('browser code helper distinguishes page-only and headed', () => {
  assert.equal(classifyBrowserCode('async (page) => page.title()').risk, 'background')
  assert.equal(classifyBrowserCode('async () => launch({ headless: false })').risk, 'foreground')
  assert.equal(classifyBrowserCode('async () => page.bringToFront()').risk, 'foreground')
  assert.equal(classifyBrowserCode('').risk, 'unknown')
})

test('prompt: balanced capability catalogue, no blanket Yu-tao-Li preference', () => {
  assert.equal(buildPrompt('casual'), '')
  const catalogue = [
    'Playwright MCP / Extension：通过 MCP 连接浏览器页面，操作已有登录态。',
    'Puppeteer：Chromium 自动化与渲染测试，属于项目开发库。',
    'Yu-tao-Li：Windows UIA、后台窗口消息、隐藏桌面与浏览器通道。',
    'Copylee：Windows UIA、后台桌面、真实键鼠与人机协作。',
  ].join('\n')
  const smart = buildPrompt('smart', { catalogue })
  assert.ok(smart.includes('Playwright MCP'))
  assert.ok(smart.includes('Puppeteer'))
  assert.ok(smart.includes('Yu-tao-Li'))
  assert.ok(smart.includes('Copylee'))
  assert.ok(smart.includes('没有固定排行榜'))
  assert.ok(smart.includes('不追求调用次数相等'))
  assert.ok(smart.includes('尊重用户选择'))
  assert.ok(smart.includes('轻度活动'))
  assert.ok(buildPrompt('force-background').includes('UIA'))
  assert.ok(buildPrompt('background-first').includes('有限的任务级许可'))
  for (const mode of MODE_IDS.filter((id) => id !== 'casual')) assert.ok(buildPrompt(mode).includes('工具选择'))
  assert.ok(!buildPrompt('smart', { guidanceMode: 'native' }).includes('工具选择（Execution Mode'))
  assert.ok(buildPrompt('smart', { guidanceMode: 'concise' }).includes('工具选择'))
})

test('autonomy rules: shared policy, anti-over-engineering, mode emphasis', () => {
  assert.equal(buildAutonomyPrompt('native'), '', 'native leaves DSH question policy untouched')
  for (const autonomy of AUTONOMY_IDS.filter((id) => id !== 'native')) {
    const prompt = buildAutonomyPrompt(autonomy)
    assert.ok(prompt.includes('## 自主模式'), autonomy + ' has its own section header')
    assert.ok(prompt.includes('简单任务直接执行'), autonomy + ' skips the design flow for simple tasks')
    assert.ok(prompt.includes('复杂任务自行设计、规划并实施'), autonomy + ' plans and implements autonomously')
    assert.ok(prompt.includes('是否批准设计'), autonomy + ' forbids design-approval questions')
    assert.ok(prompt.includes('是否批准计划'), autonomy + ' forbids plan-approval questions')
    assert.ok(prompt.includes('是否继续下一阶段'), autonomy + ' forbids phase-approval questions')
    assert.ok(prompt.includes('普通技术决策'), autonomy + ' decides ordinary technical questions')
    assert.ok(prompt.includes('不绕过 DSH 的安全审批'), autonomy + ' never bypasses DSH approvals')
    assert.ok(prompt.includes('不伪造用户回答或授权'), autonomy + ' never fakes consent')
    assert.ok(prompt.includes('先讨论'), autonomy + ' honours an explicit discuss-first request')
    assert.ok(prompt.includes('任务复杂度适配'), autonomy + ' adapts to task complexity')
    assert.ok(prompt.includes('防止过度工程化'), autonomy + ' forbids over-engineering')
    assert.ok(prompt.includes('优先复用现有'), autonomy + ' reuses existing work')
    assert.ok(prompt.includes('验证强度与任务风险匹配'), autonomy + ' scales verification with risk')
    assert.ok(prompt.includes('以用户要求的结果为终点'), autonomy + ' is goal-oriented')
  }

  const collaborative = buildAutonomyPrompt('collaborative')
  assert.ok(collaborative.includes('需求讨论'))
  assert.ok(collaborative.includes('禁止反复进行流程性审批'))
  assert.ok(collaborative.includes('简单任务不要复杂化'))

  const yourCall = buildAutonomyPrompt('your-call')
  assert.ok(yourCall.includes('简单任务直接完成'))
  assert.ok(yourCall.includes('优先复用现有成果'))

  const autopilot = buildAutonomyPrompt('autopilot')
  assert.ok(autopilot.includes('无人值守'))
  assert.ok(autopilot.includes('跳过并继续'))
  assert.ok(autopilot.includes('不擅自扩大范围'))
  assert.ok(autopilot.includes('以实际交付为准'))
})

test('execution, autonomy and reporting prompts are independent for all 40 combinations', () => {
  for (const mode of MODE_IDS) {
    for (const autonomy of AUTONOMY_IDS) {
      for (const reporting of REPORT_IDS) {
        const execution = buildPrompt(mode)
        const autonomyPrompt = buildAutonomyPrompt(autonomy)
        const reportingPrompt = buildReportingPrompt(reporting)
        if (mode === 'casual') assert.equal(execution, '', mode + '+' + autonomy + '+' + reporting + ' execution is transparent')
        else assert.ok(execution.includes('## 执行模式'))
        if (autonomy === 'native') assert.equal(autonomyPrompt, '', mode + '+native+' + reporting + ' has no autonomy section')
        else assert.ok(autonomyPrompt.includes('## 自主模式'))
        assert.ok(reportingPrompt.includes('## 汇报模式'), mode + '+' + autonomy + '+' + reporting + ' has a reporting section')
        assert.ok(!execution.includes('## 自主模式'), 'execution never carries autonomy')
        assert.ok(!execution.includes('## 汇报模式'), 'execution never carries reporting')
        assert.ok(!autonomyPrompt.includes('## 汇报模式'), 'autonomy never carries reporting')
      }
    }
  }
})

test('reporting prompts: quiet suppresses narration, talkative reports milestones', () => {
  const quiet = buildReportingPrompt('quiet')
  assert.ok(quiet.includes('减少工作过程中的非必要文字汇报'))
  assert.ok(quiet.includes('不逐条解释工具调用'))
  assert.ok(quiet.includes('重要风险'))
  assert.ok(quiet.includes('最终交付'))
  assert.ok(quiet.includes('不得因寡言掩盖重要风险'))

  const talkative = buildReportingPrompt('talkative')
  assert.ok(talkative.includes('边工作边简洁汇报进度'))
  assert.ok(talkative.includes('开始时用一两句话说明目标'))
  assert.ok(talkative.includes('重要阶段完成'))
  assert.ok(talkative.includes('汇报后直接继续工作'))
  assert.ok(talkative.includes('不重复汇报相同内容'))
  assert.ok(talkative.includes('不机械播报每次工具调用'))
  assert.ok(talkative.includes('用户可见的助手消息'))
  assert.ok(talkative.includes('不要把内部思考过程当成进度汇报'))
  assert.ok(talkative.includes('不因汇报增加无意义询问'))
})

test('sceneOf: corroborated scenes, windowed games and media playback', () => {
  const defaults = { ...DEFAULT_SETTINGS, protectedApps: [] }
  const base = { ok: true, idleMs: 2000, process: 'Code', title: 'main.js', fullscreen: false, coverRatio: 0.4 }

  assert.equal(sceneOf({ ...base, process: 'cs2', title: 'Counter-Strike 2', coverRatio: 0.92 }, defaults).scene, 'game')
  assert.equal(sceneOf({ ...base, process: 'cs2', title: 'Counter-Strike 2', fullscreen: true }, defaults).scene, 'game')
  // Steam alone is not a game.
  assert.equal(sceneOf({ ...base, process: 'steam', title: 'Steam' }, defaults).scene, null)
  // A small game window is not enough by process name alone.
  assert.equal(sceneOf({ ...base, process: 'cs2', title: 'Counter-Strike 2', coverRatio: 0.5 }, defaults).scene, null)

  assert.equal(sceneOf({ ...base, process: 'chrome', title: 'YouTube', fullscreen: true, media: { playing: true, app: 'Chrome' } }, defaults).scene, 'video')
  assert.equal(sceneOf({ ...base, process: 'code', title: 'main.js', media: { playing: true, app: 'Chrome' } }, defaults).scene, null)
  assert.equal(sceneOf({ ...base, process: 'vlc', title: 'movie.mkv', fullscreen: true }, defaults).scene, 'video')

  assert.equal(sceneOf({ ...base, process: 'teams', title: 'Weekly sync', camInUse: true, camApps: ['teams'] }, defaults).scene, 'meeting')
  assert.equal(sceneOf({ ...base, process: 'teams', title: 'Weekly sync' }, defaults).scene, null)
  assert.equal(sceneOf({ ...base, process: 'teams', title: '屏幕共享 - Weekly sync' }, defaults).scene, 'share')
  assert.equal(sceneOf({ ...base, process: 'powerpnt', title: 'Deck', fullscreen: true }, defaults).scene, 'presentation')
  assert.equal(sceneOf({ ...base, process: 'notepad', title: 'notes', fullscreen: true }, defaults).scene, 'fullscreen')

  const custom = { ...defaults, protectedApps: ['code'] }
  assert.equal(sceneOf({ ...base, process: 'code' }, custom).scene, 'custom')
})

test('classifyActivity: protected scene wins over input frequency', () => {
  const defaults = { ...DEFAULT_SETTINGS, protectedApps: [] }
  const game = classifyActivity({ ok: true, idleMs: 0, process: 'cs2', title: 'CS2', fullscreen: true }, defaults, { inputEvents: 0, confidence: 'high' })
  assert.equal(game.level, 'high')
  assert.equal(game.protected, true)
  assert.equal(game.scene, 'game')
  const office = classifyActivity({ ok: true, idleMs: 500, process: 'Code', title: 'main.js', fullscreen: false }, defaults, { inputEvents: 2, confidence: 'high' })
  assert.equal(office.level, 'active')
  assert.equal(office.protected, false)
})

test('normalize helpers', () => {
  assert.equal(normalizeMode('smart'), 'smart')
  assert.equal(normalizeMode('nope'), 'casual')
  assert.equal(normalizeProcess('Chrome.EXE'), 'chrome')
  assert.deepEqual(ACTIVITY_LEVELS, ['idle', 'light', 'active', 'high', 'unknown'])
})
