import test from 'node:test'
import assert from 'node:assert/strict'

import {
  ACTIVITY_LEVELS,
  AUTONOMY_IDS,
  DEFAULT_SETTINGS,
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
  assert.equal(DEFAULT_SETTINGS.settingsVersion, 3)
  assert.equal(DEFAULT_SETTINGS.defaultAutonomy, 'your-call')
})

test('settings migration only rewrites the untouched old 60s default', () => {
  assert.equal(normalizeSettings({ idleThresholdSec: 60 }).idleThresholdSec, 15)
  assert.equal(normalizeSettings({ idleThresholdSec: 60, settingsVersion: 3 }).idleThresholdSec, 60)
  assert.equal(normalizeSettings({ idleThresholdSec: 45 }).idleThresholdSec, 45)
  assert.equal(migrateSettings({}).settingsVersion, 3)
  assert.equal(migrateSettings({ defaultMode: 'force-background' }).defaultAutonomy, 'autopilot')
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

test('decideForeground: modes and grants', () => {
  assert.equal(decideForeground({ mode: 'casual', level: 'active' }).action, 'allow')
  assert.equal(decideForeground({ mode: 'force-background', level: 'idle' }).action, 'deny')
  assert.equal(decideForeground({ mode: 'foreground', level: 'active' }).action, 'allow')
  assert.equal(decideForeground({ mode: 'background-first', level: 'idle' }).action, 'ask')
  assert.equal(decideForeground({ mode: 'smart', level: 'idle' }).grant, 'auto')
  assert.equal(decideForeground({ mode: 'smart', level: 'light' }).action, 'allow')
  assert.equal(decideForeground({ mode: 'smart', level: 'active' }).action, 'ask')
  assert.equal(decideForeground({ mode: 'smart', level: 'high' }).action, 'ask')
  assert.equal(decideForeground({ mode: 'smart', level: 'unknown' }).action, 'ask')
  assert.equal(decideForeground({ mode: 'smart', level: 'idle', risk: 'unknown' }).action, 'ask')
  // An explicit user grant is not revoked by ongoing activity.
  assert.equal(decideForeground({ mode: 'smart', level: 'high', grant: 'explicit' }).action, 'allow')
  // An automatic grant is re-evaluated.
  assert.equal(decideForeground({ mode: 'smart', level: 'active', grant: 'auto' }).action, 'ask')
  assert.equal(decideForeground({ mode: 'smart', level: 'light', grant: 'auto' }).action, 'allow')
  assert.equal(decideForeground({ mode: 'smart', level: 'idle', leaseBlocked: true }).action, 'deny')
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

test('app_call is classified by its target, not always foreground', () => {
  assert.equal(classifyToolCall('app_call', { tool: 'search', argv: ['--help'] }).risk, 'background')
  assert.equal(classifyToolCall('app_call', { tool: 'list_items' }).risk, 'background')
  assert.equal(classifyToolCall('app_call', { tool: 'click_button' }).risk, 'foreground')
  assert.equal(classifyToolCall('app_call', { argv: ['--help'] }).risk, 'background')
  assert.equal(classifyToolCall('app_call', { tool: 'sync' }).risk, 'unknown')
})

test('unknown app_* tools are not attributed to Copylee', () => {
  assert.equal(classifyToolCall('app_list_tools', {}).risk, 'background')
  assert.equal(classifyToolCall('app_get_state', {}).risk, 'background')
  assert.equal(classifyToolCall('app_click', {}).risk, 'unknown')
  assert.equal(classifyToolCall('app_type_text', {}).risk, 'unknown')
})

test('Wincu: element vs screen coordinates, browserTab, UIA fallback', () => {
  const P = (name, args) => classifyToolCall(`mcp__wincu__windows_computer_use_${name}`, args).risk
  assert.equal(P('screenshot', {}), 'background')
  assert.equal(P('screenshot', { activate: true }), 'foreground')
  assert.equal(P('click', { elementId: 'uia-3' }), 'background')
  assert.equal(P('click', { x: 10, y: 20 }), 'foreground')
  assert.equal(P('click', { elementId: 'uia-3', activate: true }), 'foreground')
  assert.equal(P('click', { browserTab: 'tab-1', elementId: 'e1' }), 'background')
  assert.equal(P('click', { dispatch: 'foreground', elementId: 'uia-3' }), 'foreground')
  assert.equal(P('double_click', { elementId: 'uia-3' }), 'unknown')
  assert.equal(P('double_click', { x: 10, y: 20 }), 'foreground')
  assert.equal(P('type_text', { text: 'a', method: 'sendinput' }), 'foreground')
  assert.equal(P('type_text', { text: 'a', method: 'background' }), 'background')
  assert.equal(P('type_text', { text: 'a', browserTab: 'tab-1' }), 'background')
  assert.equal(P('type_text', { text: 'a' }), 'unknown')
  assert.equal(P('invoke', { elementId: 'uia-3', fallbackClick: false }), 'background')
  assert.equal(P('invoke', { elementId: 'uia-3' }), 'unknown')
  assert.equal(P('invoke', { elementId: 'uia-3', activate: true }), 'foreground')
  assert.equal(P('set_value', { elementId: 'uia-3', value: 'x' }), 'background')
  assert.equal(P('scroll', { elementId: 'uia-3' }), 'background')
  assert.equal(P('scroll', { deltaY: 300 }), 'foreground')
  assert.equal(P('focus', { hwnd: 1 }), 'foreground')
  assert.equal(P('launch_app', { target: 'notepad' }), 'foreground')
  assert.equal(P('launch_app', { target: 'notepad', desktop: 'current' }), 'foreground')
  assert.equal(P('launch_app', { target: 'notepad', desktop: 'background' }), 'background')
  assert.equal(P('move', { x: 1, y: 2 }), 'foreground')
})

test('Wincu: browserTab page coordinates are not desktop pointer input', () => {
  const P = (name, args) => classifyToolCall(`mcp__wincu__windows_computer_use_${name}`, args).risk
  assert.equal(P('click', { browserTab: 'tab-1', x: 10, y: 20 }), 'background')
  assert.equal(P('click', { browserTab: 'desktop', x: 10, y: 20 }), 'foreground')
  assert.equal(P('double_click', { browserTab: 'tab-1', x: 10, y: 20 }), 'background')
  assert.equal(P('move', { browserTab: 'tab-1', x: 10, y: 20 }), 'background')
  assert.equal(P('scroll', { browserTab: 'tab-1', x: 10, y: 20 }), 'background')
  assert.equal(P('click', { elementId: 't1abcd:node-7' }), 'background')
  assert.equal(P('click', { elementId: 'web:t1abcd:node-7' }), 'background')
  assert.equal(P('click', { browserTab: 'tab-1', elementId: 'node-7' }), 'background')
  assert.equal(P('invoke', { browserTab: 'tab-1', elementId: 'node-7' }), 'background')
  assert.equal(P('type_text', { browserTab: 'tab-1', text: 'hello' }), 'background')
  assert.equal(P('batch', { browserTab: 'tab-1', steps: [{ action: 'click', name: 'a' }] }), 'background')
})

test('Wincu batch/testCase is inspected recursively', () => {
  const P = (args) => classifyToolCall('mcp__wincu__windows_computer_use_batch', args).risk
  assert.equal(P({ testCase: { operation: 'list' } }), 'background')
  assert.equal(P({ testCase: { operation: 'save', name: 'x' } }), 'background')
  assert.equal(P({ testCase: { operation: 'run', name: 'x' } }), 'unknown')
  assert.equal(P({ steps: [{ action: 'set_value', name: 'a' }, { action: 'expect', name: 'b' }] }), 'background')
  assert.equal(P({ steps: [{ action: 'click', name: 'a' }] }), 'unknown')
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
  assert.equal(classifyToolCall('mcp__playwright__browser_run_code_unsafe', {
    code: 'async (page) => page.title()',
  }).risk, 'background')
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

test('unknown MCP: no blanket rule; desktop params and GUI text raise risk', () => {
  assert.equal(classifyToolCall('mcp__github__search_repositories', { query: 'x' }).risk, 'background')
  assert.equal(classifyToolCall('mcp__unknown__act', { x: 10, y: 20 }).risk, 'unknown')
  assert.equal(classifyToolCall('mcp__unknown__act', { command: '--headed' }).risk, 'foreground')
  assert.equal(classifyToolCall('mcp__unknown__browser_click', { target: 'e1' }).risk, 'unknown')
  assert.equal(classifyToolCall('mcp__unknown__page_list', {}).risk, 'unknown')
  assert.equal(classifyToolCall('mcp__unknown__tab', { browserTab: 't1' }).risk, 'unknown')
  assert.equal(classifyToolCall('read', { file_path: 'a' }).risk, 'background')
})

test('scripts: headless vs headed vs ordinary development', () => {
  assert.equal(classifyScriptText('git status').risk, 'background')
  assert.equal(classifyScriptText('npm run build').risk, 'background')
  assert.equal(classifyScriptText('node --test test/').risk, 'background')
  assert.equal(classifyScriptText('python script.py').risk, 'background')
  assert.equal(classifyScriptText('playwright test').risk, 'background')
  assert.equal(classifyScriptText('playwright test --headed').risk, 'foreground')
  assert.equal(classifyScriptText('node -e "playwright.chromium.launch({ headless: false })"').risk, 'foreground')
  assert.equal(classifyScriptText('node -e "playwright.chromium.launch({ headless: true })"').risk, 'background')
  assert.equal(classifyScriptText('Start-Process notepad').risk, 'foreground')
  assert.equal(classifyScriptText('Start-Process foo -WindowStyle Hidden').risk, 'background')
  assert.equal(classifyScriptText('start notepad').risk, 'foreground')
  assert.equal(classifyScriptText('wscript hello.vbs').risk, 'foreground')
  assert.equal(classifyScriptText('python -c "import pyautogui"').risk, 'foreground')
  assert.equal(classifyScriptText('selenium-side-runner test.side').risk, 'foreground')
  assert.equal(classifyScriptText('selenium-side-runner --headless test.side').risk, 'background')
  assert.equal(classifyScriptText('').risk, 'background')

  assert.equal(classifyToolCall('pwsh', { command: 'git status' }).risk, 'background')
  assert.equal(classifyToolCall('pwsh', { command: 'python -c "import pyautogui"' }).risk, 'foreground')
})

test('browser code helper distinguishes page-only and headed', () => {
  assert.equal(classifyBrowserCode('async (page) => page.title()').risk, 'background')
  assert.equal(classifyBrowserCode('async () => launch({ headless: false })').risk, 'foreground')
  assert.equal(classifyBrowserCode('async () => page.bringToFront()').risk, 'foreground')
  assert.equal(classifyBrowserCode('').risk, 'unknown')
})

test('prompt: task-suitability routing, no blanket Yu-tao-Li preference', () => {
  assert.equal(buildPrompt('casual'), '')
  const smart = buildPrompt('smart')
  assert.ok(smart.includes('Playwright Extension'))
  assert.ok(smart.includes('Puppeteer'))
  assert.ok(smart.includes('Yu-tao-Li'))
  assert.ok(smart.includes('不是所有浏览器任务的首选'))
  assert.ok(smart.indexOf('Playwright Extension') < smart.indexOf('Yu-tao-Li'))
  assert.ok(smart.includes('browserFirst'))
  assert.ok(smart.includes('轻度活动'))
  assert.ok(smart.includes('接管已经打开的标签页'))
  assert.ok(smart.includes('新建标签页、常规网页操作'))
  assert.ok(smart.includes('不要把 app_* 固定归入 Copylee'))
  assert.ok(smart.includes('browserTab + 页面坐标'))
  assert.ok(smart.indexOf('接管已经打开的标签页') < smart.indexOf('Yu-tao-Li'))
  assert.ok(buildPrompt('force-background').includes('UIA'))
  assert.ok(buildPrompt('background-first').includes('无论用户是否空闲'))
  for (const mode of MODE_IDS.filter((id) => id !== 'casual')) assert.ok(buildPrompt(mode).includes('工具选择'))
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

test('execution and autonomy prompts are independent for all 20 combinations', () => {
  for (const mode of MODE_IDS) {
    for (const autonomy of AUTONOMY_IDS) {
      const execution = buildPrompt(mode)
      const autonomyPrompt = buildAutonomyPrompt(autonomy)
      if (mode === 'casual') assert.equal(execution, '', mode + '+' + autonomy + ' execution is transparent')
      else assert.ok(execution.includes('## 执行模式'), mode + '+' + autonomy + ' has an execution section')
      if (autonomy === 'native') assert.equal(autonomyPrompt, '', mode + '+native has no autonomy section')
      else assert.ok(autonomyPrompt.includes('## 自主模式'), mode + '+' + autonomy + ' has an autonomy section')
      assert.ok(!execution.includes('## 自主模式'), 'execution prompt never carries autonomy')
    }
  }
  assert.equal(buildPrompt('casual') + buildAutonomyPrompt('native'), '', 'casual + native is fully transparent')
})

test('normalize helpers', () => {
  assert.equal(normalizeMode('smart'), 'smart')
  assert.equal(normalizeMode('nope'), 'casual')
  assert.equal(normalizeProcess('Chrome.EXE'), 'chrome')
  assert.deepEqual(ACTIVITY_LEVELS, ['idle', 'light', 'active', 'high', 'unknown'])
})
