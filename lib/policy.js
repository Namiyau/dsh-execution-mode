/**
 * Pure decision logic for the execution-mode plugin.
 *
 * Side-effect free: mode normalisation, activity classification (with a
 * short input-frequency window), tool-call risk classification from real
 * parameter semantics, and the front-desk decision. Kept dependency free so a
 * locally linked bundle loads without resolving `@deepseek-ai/*`.
 */

/** The five execution modes, in menu order. */
export const MODE_IDS = ['casual', 'smart', 'foreground', 'background-first', 'force-background']

/** The four autonomy modes, in menu order. */
export const AUTONOMY_IDS = ['native', 'collaborative', 'your-call', 'autopilot']

/** The two reporting modes, in toggle order. */
export const REPORT_IDS = ['quiet', 'talkative']

/** Reporting metadata used by the prompt, locale fallbacks and the settings page. */
export const REPORT_MODES = {
  quiet: {
    zh: '寡言',
    en: 'Quiet',
    summaryZh: '减少非必要文字汇报，专注完成任务；重要风险与最终交付仍会说明。',
    summaryEn: 'Fewer progress messages; focus on the work while still reporting risks and delivery.',
  },
  talkative: {
    zh: '话痨',
    en: 'Talkative',
    summaryZh: '边工作边简洁汇报进度，重要阶段主动说明，然后继续。',
    summaryEn: 'Brief progress updates at milestones while continuing the work.',
  },
}

/** Autonomy metadata used by the prompt, locale fallbacks and the settings page. */
export const AUTONOMY_MODES = {
  native: {
    zh: '原生',
    en: 'Native',
    summaryZh: '不干预 DSH 原有的提问策略。',
    summaryEn: 'Leave DSH question policy untouched.',
  },
  collaborative: {
    zh: '商量着来',
    en: 'Collaborative',
    summaryZh: '允许有价值的需求讨论和重要设计决策，禁止无意义的流程性审批。',
    summaryEn: 'Allow valuable requirement discussion and important design decisions; forbid process approvals.',
  },
  'your-call': {
    zh: '你看着办',
    en: 'Your Call',
    summaryZh: '普通技术决策自主处理，仅真正必要时询问。',
    summaryEn: 'Decide ordinary technical questions autonomously; ask only when truly necessary.',
  },
  autopilot: {
    zh: '我是智障',
    en: 'Autopilot',
    summaryZh: '面向无人值守，最大程度自主推进；非关键阻塞跳过并继续其他工作。',
    summaryEn: 'Unattended: push forward autonomously; skip non-critical blockers and continue.',
  },
}

/**
 * Migration map from the old (v0.1.6) execution-mode autonomy to the new
 * independent autonomy axis. It preserves the behaviour an existing session
 * had before the split.
 */
export const AUTONOMY_FROM_MODE = {
  casual: 'native',
  smart: 'your-call',
  foreground: 'collaborative',
  'background-first': 'your-call',
  'force-background': 'autopilot',
}

/** Activity levels. `light` is deliberately allowed by Smart mode: a single
 * mouse move or a glance at DSH must not block foreground work. */
export const ACTIVITY_LEVELS = ['idle', 'light', 'active', 'high', 'unknown']

/** Human metadata used by prompts, locale fallbacks, and the settings page. */
export const MODES = {
  casual: {
    zh: '随意',
    en: 'Casual',
    summaryZh: '完全保持 DSH 原生行为，不注入提示词、不限制工具、不检测活动。',
    summaryEn: 'Native DSH behaviour: no injected prompt, no tool limits, no activity detection.',
  },
  smart: {
    zh: '智能',
    en: 'Smart',
    summaryZh: '能后台就后台；用户空闲或轻度活动时前台可直接执行，持续活跃或高干扰时先评估后台，仍不行才询问。',
    summaryEn: 'Prefer background. Foreground is direct while the user is idle or lightly active; sustained activity triggers a background re-evaluation, then a question.',
  },
  foreground: {
    zh: '前台',
    en: 'Foreground',
    summaryZh: '确需前台时直接执行、不额外询问；不需要前台时仍走后台。',
    summaryEn: 'Use the foreground whenever it is needed, without asking; otherwise stay in the background.',
  },
  'background-first': {
    zh: '后台优先',
    en: 'Background first',
    summaryZh: '尽可能后台；确需前台时，无论用户是否空闲都先询问并取得本次许可。',
    summaryEn: 'Background where possible; always ask before a needed foreground step.',
  },
  'force-background': {
    zh: '强制后台',
    en: 'Force background',
    summaryZh: '禁止抢占前台、焦点与真实键鼠；无法确认安全的前台或 GUI 脚本直接拒绝，无法后台完成的部分跳过并说明。',
    summaryEn: 'Never take the foreground, focus, or real input; deny unconfirmable foreground/GUI work, skip what cannot run in the background and report it.',
  },
}

/** Defaults for every tunable, also used to seed the persisted settings file. */
export const DEFAULT_SETTINGS = {
  settingsVersion: 5,
  defaultMode: 'casual',
  defaultAutonomy: 'your-call',
  defaultReporting: 'quiet',
  idleThresholdSec: 15,
  activityWindowSec: 10,
  protectGames: true,
  protectVideo: true,
  protectMeetings: true,
  protectPresentations: true,
  protectScreenShare: true,
  smartNormalPolicy: 'allow',
  smartProtectedPolicy: 'silent',
  protectedApps: [],
  leaseMs: 120000,
  sampleCacheMs: 1200,
  monitorIntervalMs: 1500,
  mutexWaitMs: 2000,
  singleForegroundLease: true,
  logSize: 120,
}

/** Coerce arbitrary persisted input to a known execution mode id. */
export function normalizeMode(value, fallback = 'casual') {
  return typeof value === 'string' && MODE_IDS.includes(value) ? value : fallback
}

/** Coerce arbitrary persisted input to a known autonomy id. */
export function normalizeAutonomy(value, fallback = 'your-call') {
  return typeof value === 'string' && AUTONOMY_IDS.includes(value) ? value : fallback
}

/** Coerce arbitrary persisted input to a known reporting id. */
export function normalizeReporting(value, fallback = 'quiet') {
  return typeof value === 'string' && REPORT_IDS.includes(value) ? value : fallback
}

/** Normalize a process name for list comparison. */
export function normalizeProcess(name) {
  return String(name ?? '').trim().toLowerCase().replace(/\.exe$/u, '')
}

/**
 * One-time v0.1.2 -> v0.1.3 settings migration. An untouched old default of 60s
 * becomes the new 15s default; an explicit other value is preserved.
 */
export function migrateSettings(raw) {
  const source = raw && typeof raw === 'object' ? { ...raw } : {}
  const version = Number.isFinite(source.settingsVersion) ? source.settingsVersion : 1
  if (version < 2) {
    if (source.idleThresholdSec === 60) source.idleThresholdSec = DEFAULT_SETTINGS.idleThresholdSec
    source.settingsVersion = 2
  }
  if (version < 3) {
    // v0.1.6 baked autonomy into the execution mode. Existing installs keep
    // that behaviour by deriving the default from their old default mode; a
    // brand-new install has no state file and keeps `your-call`.
    if (source.defaultAutonomy === undefined) {
      source.defaultAutonomy = AUTONOMY_FROM_MODE[normalizeMode(source.defaultMode)] ?? 'native'
    }
    source.settingsVersion = 3
  }
  if (version < 4) {
    if (source.defaultReporting === undefined) source.defaultReporting = 'quiet'
    source.settingsVersion = 4
  }
  if (version < 5) {
    if (source.smartNormalPolicy === undefined) source.smartNormalPolicy = 'allow'
    if (source.smartProtectedPolicy === undefined) source.smartProtectedPolicy = 'silent'
    if (source.protectScreenShare === undefined) source.protectScreenShare = true
    source.settingsVersion = 5
  }
  return source
}

/** Coerce one persisted settings object over the defaults, keeping only known keys. */
export function normalizeSettings(raw) {
  const source = migrateSettings(raw)
  const settings = { ...DEFAULT_SETTINGS }
  settings.defaultMode = normalizeMode(source.defaultMode, DEFAULT_SETTINGS.defaultMode)
  settings.defaultAutonomy = normalizeAutonomy(source.defaultAutonomy, DEFAULT_SETTINGS.defaultAutonomy)
  settings.defaultReporting = normalizeReporting(source.defaultReporting, DEFAULT_SETTINGS.defaultReporting)
  settings.smartNormalPolicy = source.smartNormalPolicy === 'protect' ? 'protect' : 'allow'
  settings.smartProtectedPolicy = source.smartProtectedPolicy === 'ask' ? 'ask' : 'silent'
  settings.protectScreenShare = source.protectScreenShare !== false
  if (Number.isFinite(source.idleThresholdSec)) {
    settings.idleThresholdSec = Math.min(3600, Math.max(5, Math.round(source.idleThresholdSec)))
  }
  if (Number.isFinite(source.activityWindowSec)) {
    settings.activityWindowSec = Math.min(30, Math.max(5, Math.round(source.activityWindowSec)))
  }
  for (const flag of ['protectGames', 'protectVideo', 'protectMeetings', 'protectPresentations', 'singleForegroundLease']) {
    if (typeof source[flag] === 'boolean') settings[flag] = source[flag]
  }
  for (const key of ['leaseMs', 'sampleCacheMs', 'monitorIntervalMs', 'mutexWaitMs']) {
    const min = key === 'leaseMs' ? 10000 : key === 'monitorIntervalMs' ? 1000 : 500
    const max = key === 'leaseMs' ? 3600000 : key === 'monitorIntervalMs' ? 10000 : 15000
    if (Number.isFinite(source[key])) settings[key] = Math.min(max, Math.max(min, Math.round(source[key])))
  }
  if (Number.isFinite(source.logSize)) settings.logSize = Math.min(1000, Math.max(20, Math.round(source.logSize)))
  if (Array.isArray(source.protectedApps)) {
    settings.protectedApps = source.protectedApps
      .filter((item) => typeof item === 'string')
      .map((item) => normalizeProcess(item))
      .filter((item) => item.length > 0)
      .slice(0, 100)
  }
  return settings
}

/* ------------------------------------------------------------------ */
/* Activity scenes                                                     */
/* ------------------------------------------------------------------ */

/** Actual games, not launchers. A launcher (Steam, Battle.net) is not a game. */
export const GAME_PROCESSES = [
  'cs2', 'csgo', 'valorant', 'league of legends', 'leagueclient', 'leagueclientux',
  'dota2', 'overwatch', 'pubg', 'tslgame', 'apex_legends', 'r5apex',
  'genshinimpact', 'yuanshen', 'starrail', 'zenlesszonezero',
  'eldenring', 'gta5', 'rdr2', 'cyberpunk2077', 'baldursgate3',
  'stardew valley', 'terraria', 'osu', 'wow', 'wowclassic', 'hearthstone',
]

/** Dedicated video players. A browser is handled through its title hint. */
export const VIDEO_PROCESSES = [
  'vlc', 'potplayer', 'potplayermini64', 'potplayermini', 'mpv', 'mpc-hc', 'mpc-hc64',
  'bilibili', 'iqiyi', 'qyclient', 'youku', 'qqlive', 'wmplayer', 'kmplayer',
]

/** Meeting clients. Process name alone is NOT enough; see `sceneOf`. */
export const MEETING_PROCESSES = [
  'zoom', 'zoom.us', 'teams', 'ms-teams', 'wemeetapp', 'wemeet', 'tencentmeeting',
  'dingtalk', 'dingtalkapp', 'feishu', 'lark', 'webex', 'gotomeeting', 'bluejeans',
  'slack', 'discord', 'voov', 'tencentmeeting', 'welink', 'msteams', 'zulip',
]

/** Presentation surfaces; full screen is required. */
export const PRESENTATION_PROCESSES = ['powerpnt', 'wpp', 'wps', 'keynote']

/** Browser processes; a full-screen browser is only high risk with a video/game title hint. */
export const BROWSER_PROCESSES = ['chrome', 'msedge', 'firefox', 'brave', 'opera', 'vivaldi', 'arc']

/** Shells; a full-screen shell is the desktop, not an app. */
const SHELL_PROCESSES = new Set(['explorer', 'progman', 'workerw', 'shellexperiencehost', 'searchhost', 'startmenuexperiencehost', 'textinputhost', 'dwm'])

const MEETING_TITLE = /(会议|通话|共享屏幕|共享中|正在共享|视频会议|meeting|call|presenting|screen\s*shar)/iu
const SHARE_TITLE = /(共享屏幕|屏幕共享|共享中|正在共享|screen\s*shar|sharing|presenting)/iu
const MEDIA_BROWSER = /(chrome|msedge|edge|firefox|brave|opera|vivaldi)/iu
const MEDIA_PLAYER = /(vlc|potplayer|mpv|wmplayer|kmplayer|bilibili|iqiyi|youku|qqlive)/iu
const VIDEO_TITLE = /(youtube|bilibili|netflix|prime\s*video|视频|播放|在线观看|爱奇艺|优酷|腾讯视频|niconico)/iu
const GAME_TITLE = /(minecraft|原神|genshin|starrail|绝区零|游戏|game)/iu

/** Truncate a window title for in-memory classification only. Never persisted. */
export function shortTitle(title) {
  const text = String(title ?? '').replace(/\s+/gu, ' ').trim()
  return text.length > 120 ? text.slice(0, 119) : text
}

/**
 * Determine a protected scene from corroborated evidence.
 * Process names alone never create `high` risk (except user-configured apps).
 * @returns {{scene:string|null, evidence:string}}
 */
function appsInclude(apps, list) {
  if (!Array.isArray(apps)) return false
  return apps.some((app) => {
    const name = normalizeProcess(String(app ?? '').split(/[\\/]/u).pop())
    return list.some((entry) => name === entry || name.includes(entry) || entry.includes(name))
  })
}

function mediaKind(app) {
  const name = String(app ?? '')
  if (MEDIA_BROWSER.test(name)) return 'browser'
  if (MEDIA_PLAYER.test(name)) return 'player'
  return null
}

/** Scenes that mean "do not disturb" rather than a neutral full-screen app. */
export const PROTECTED_SCENES = new Set(['game', 'video', 'meeting', 'presentation', 'share', 'custom'])

export function isProtectedScene(scene) {
  return typeof scene === 'string' && PROTECTED_SCENES.has(scene)
}

/**
 * Determine a protected scene from corroborated evidence.
 * Process names alone never create a protected scene (except user-configured apps).
 * @returns {{scene:string|null, evidence:string, confidence:'high'|'medium'|'low'}}
 */
export function sceneOf(sample, settings) {
  if (!sample || sample.ok !== true) return { scene: null, evidence: 'no-sample', confidence: 'low' }
  const process = normalizeProcess(sample.process)
  const title = String(sample.title ?? '')
  const fullscreen = sample.fullscreen === true
  const coverRatio = Number.isFinite(sample.coverRatio) ? sample.coverRatio : (fullscreen ? 1 : 0)
  const mic = sample.micInUse === true
  const cam = sample.camInUse === true
  const media = sample.media && sample.media.playing === true ? sample.media : null
  const meetingApps = [...(Array.isArray(sample.micApps) ? sample.micApps : []), ...(Array.isArray(sample.camApps) ? sample.camApps : [])]
  const meetingApp = MEETING_PROCESSES.includes(process) || appsInclude(meetingApps, MEETING_PROCESSES)

  if ((settings.protectedApps ?? []).includes(process)) return { scene: 'custom', evidence: 'user-list', confidence: 'high' }

  if (settings.protectScreenShare && meetingApp && SHARE_TITLE.test(title)) {
    return { scene: 'share', evidence: 'app+share-title', confidence: 'medium' }
  }
  if (settings.protectMeetings && meetingApp) {
    if (cam) return { scene: 'meeting', evidence: 'cam-in-use+app', confidence: 'high' }
    if (mic) return { scene: 'meeting', evidence: 'mic-in-use+app', confidence: 'high' }
    if (MEETING_TITLE.test(title)) return { scene: 'meeting', evidence: 'app+title', confidence: 'high' }
    if (fullscreen) return { scene: 'meeting', evidence: 'app+fullscreen', confidence: 'medium' }
  }
  if (settings.protectMeetings && cam && MEETING_TITLE.test(title)) {
    return { scene: 'meeting', evidence: 'cam-in-use+title', confidence: 'high' }
  }
  if (settings.protectPresentations && PRESENTATION_PROCESSES.includes(process) && (fullscreen || sample.className === 'screenClass')) {
    return { scene: 'presentation', evidence: fullscreen ? 'process+fullscreen' : 'process+slideshow-class', confidence: 'high' }
  }
  if (settings.protectGames) {
    if (GAME_PROCESSES.includes(process) && (fullscreen || coverRatio >= 0.7)) {
      return { scene: 'game', evidence: fullscreen ? 'process+fullscreen' : 'process+large-window', confidence: 'high' }
    }
    if (fullscreen && GAME_TITLE.test(title)) return { scene: 'game', evidence: 'fullscreen+title', confidence: 'medium' }
  }
  if (settings.protectVideo) {
    if (media && mediaKind(media.app) !== null) {
      const kind = mediaKind(media.app)
      const foregroundFamily = kind === 'browser' ? BROWSER_PROCESSES.includes(process) : VIDEO_PROCESSES.includes(process)
      if (foregroundFamily || fullscreen || VIDEO_TITLE.test(title)) {
        return { scene: 'video', evidence: 'media-playing', confidence: 'high' }
      }
    }
    if (VIDEO_PROCESSES.includes(process) && (fullscreen || VIDEO_TITLE.test(title))) {
      return { scene: 'video', evidence: fullscreen ? 'process+fullscreen' : 'process+title', confidence: 'high' }
    }
    if (BROWSER_PROCESSES.includes(process) && fullscreen && VIDEO_TITLE.test(title)) {
      return { scene: 'video', evidence: 'browser+fullscreen+title', confidence: 'medium' }
    }
  }
  if (fullscreen && !SHELL_PROCESSES.has(process)) return { scene: 'fullscreen', evidence: 'fullscreen-only', confidence: 'low' }
  return { scene: null, evidence: 'none', confidence: 'high' }
}

/** Whether a mode benefits from a foreground-activity sample. */
export function samplesActivity(mode) {
  const normalized = normalizeMode(mode)
  return normalized === 'smart' || normalized === 'background-first' || normalized === 'foreground'
}

/**
 * Classify the machine's activity.
 *
 * A corroborated protected scene is high interference regardless of mouse or
 * keyboard frequency. Normal activity is only a fallback signal; Smart mode
 * uses it for the "protect on sustained activity" setting, not to pop up on
 * every click.
 */
export function classifyActivity(sample, settings, history = null) {
  const thresholdMs = settings.idleThresholdSec * 1000
  const idleMs = Number.isFinite(sample?.idleMs) ? Math.max(0, sample.idleMs) : null
  if (sample?.ok !== true || idleMs === null) {
    return {
      level: 'unknown', idleMs: null, inputEvents: 0, confidence: 'low',
      scene: null, evidence: 'no-sample', process: '', reason: 'sample-unavailable',
      protected: false, sceneConfidence: 'low',
    }
  }
  const sceneInfo = sceneOf(sample, settings)
  const process = normalizeProcess(sample.process)
  const stats = history && typeof history === 'object' ? history : null
  const events = Number.isFinite(stats?.inputEvents) ? Math.max(0, stats.inputEvents) : 0
  const confident = stats?.confidence === 'high'
  const base = {
    idleMs, inputEvents: events, confidence: confident ? 'high' : 'low',
    scene: sceneInfo.scene, evidence: sceneInfo.evidence, process,
    protected: isProtectedScene(sceneInfo.scene), sceneConfidence: sceneInfo.confidence,
  }
  if (base.protected) return { ...base, level: 'high', reason: `scene:${sceneInfo.scene}` }
  let level
  if (confident) {
    if (events >= 3 && idleMs < 8000) level = 'active'
    else if (idleMs < thresholdMs && events >= 2) level = 'active'
    else if (idleMs < thresholdMs) level = 'light'
    else if (events >= 4 && idleMs < thresholdMs + 5000) level = 'active'
    else level = 'idle'
  } else {
    // Sparse history: one recent touch is light, not sustained activity.
    level = idleMs < thresholdMs ? 'light' : 'idle'
  }
  return { ...base, level, reason: `${level}:${confident ? 'window' : 'idle-only'}` }
}

/* ------------------------------------------------------------------ */
/* Foreground decision                                                 */
/* ------------------------------------------------------------------ */

/**
 * Decide one foreground request.
 *
 * Scene-first: a protected scene silently prefers background; ordinary
 * activity no longer asks. Unknown risk or failed detection returns a denial
 * with guidance instead of a popup, so unattended work is not blocked.
 */
export function decideForeground({
  mode,
  level,
  risk = 'foreground',
  scene = null,
  grant = null,
  autonomy = 'your-call',
  settings = {},
  denied = null,
  leaseBlocked = false,
}) {
  const normalized = normalizeMode(mode)
  if (normalized === 'casual') return { action: 'allow', grant: null, reason: 'native' }
  if (normalized === 'force-background') return { action: 'deny', grant: null, reason: 'force-background' }
  if (denied) return { action: 'deny', grant: null, reason: 'task-denied' }
  if (leaseBlocked) return { action: 'deny', grant: null, reason: 'lease-busy' }
  if (grant === 'explicit') return { action: 'allow', grant: 'explicit', reason: 'user-grant' }
  if (normalized === 'foreground') return { action: 'allow', grant: 'auto', reason: 'foreground-mode' }
  if (normalized === 'background-first') return { action: 'ask', grant: null, reason: 'background-first' }
  if (normalized !== 'smart') return { action: 'allow', grant: 'auto', reason: 'grant' }

  const protectedScene = isProtectedScene(scene)
  const silent = autonomy === 'autopilot' || settings.smartProtectedPolicy !== 'ask'

  if (grant === 'auto') {
    if (protectedScene) return { action: 'deny', grant: null, reason: `protected-scene:${scene}` }
    return { action: 'allow', grant: 'auto', reason: 'grant' }
  }
  if (risk === 'unknown') return { action: 'deny', grant: null, reason: 'unknown-risk-verify' }
  if (protectedScene) {
    return silent
      ? { action: 'deny', grant: null, reason: `protected-scene:${scene}` }
      : { action: 'ask', grant: null, reason: `protected-scene:${scene}` }
  }
  if (level === 'unknown') return { action: 'deny', grant: null, reason: 'detection-unavailable' }
  if (settings.smartNormalPolicy === 'protect' && (level === 'active' || level === 'high')) {
    return silent
      ? { action: 'deny', grant: null, reason: 'normal-activity-protect' }
      : { action: 'ask', grant: null, reason: 'normal-activity-protect' }
  }
  if (scene === 'fullscreen' && (level === 'active' || level === 'high')) {
    return { action: 'allow', grant: 'auto', reason: 'smart-fullscreen-uncertain' }
  }
  return { action: 'allow', grant: 'auto', reason: `smart-${level}` }
}

/* ------------------------------------------------------------------ */
/* Tool-call risk                                                      */
/* ------------------------------------------------------------------ */

/** Actions of Copylee's `computer`/`computer_batch` that use the real pointer/keyboard. */
const REAL_INPUT_ACTIONS = new Set([
  'left_click', 'right_click', 'middle_click', 'double_click', 'triple_click',
  'mouse_move', 'left_click_drag', 'left_mouse_down', 'left_mouse_up',
  'scroll', 'type', 'key', 'hold_key',
])

/** `windows` actions that raise/activate a window. */
const WINDOW_FOCUS_ACTIONS = new Set(['focus', 'maximize', 'restore'])

/** Wincu tools that only read; `activate` still promotes them to foreground. */
const WCU_READ = new Set(['screenshot', 'ocr', 'accessibility_tree', 'list_windows', 'element_info', 'find', 'snapshot', 'health', 'tools', 'wait', 'wait_for'])

/** Desktop-control parameter names; their presence on an unknown MCP tool is a risk signal. */
const DESKTOP_PARAM_KEYS = ['x', 'y', 'screenX', 'screenY', 'coordinate', 'hwnd', 'nativeWindowHandle', 'windowTitle', 'windowHandle', 'window', 'windowName', 'windowId', 'windowClass', 'processId', 'elementId', 'element_token', 'mouseX', 'mouseY', 'keyboard', 'browserTab', 'tabId', 'pageId', 'desktop', 'activate', 'foreground', 'bringToFront', 'focus', 'raise', 'restore', 'maximize', 'minimize', 'closeWindow', 'sendKeys', 'keypress', 'drag', 'drop', 'clipboard']

/** GUI-driving patterns in a shell command or code snippet. */
const GUI_PATTERNS = [
  { re: /\bpyautogui\b|\bpynput\b/iu, why: 'python-input' },
  { re: /\bSendKeys\s*\(|\bSendWait\s*\(/iu, why: 'sendkeys' },
  { re: /\bkeybd_event\b|\bmouse_event\b|\bSetCursorPos\b|\bSetForegroundWindow\b/iu, why: 'user32-input' },
  { re: /\bDllImport\s*\(\s*["']user32/iu, why: 'user32-pinvoke' },
  { re: /\bWScript\.Shell\b|\bwscript\.shell\b/iu, why: 'wscript-shell' },
  { re: /\bwscript(?:\.exe)?\b|\bmshta(?:\.exe)?\b/iu, why: 'script-host-gui' },
  { re: /\bInvoke-Item\b/iu, why: 'invoke-item' },
  { re: /(^|[;&|]\s*)(?:notepad|calc|mspaint|explorer)(?:\.exe)?(\s|$)/iu, why: 'gui-app-command' },
  { re: /\bstart\s+(?:["']?[a-z]:\\|["']?[\w.-]+\.exe|notepad|calc|mspaint|explorer|https?:)/iu, why: 'cmd-start' },
  { re: /\bpythonw?\b[\s\S]*\b(?:tkinter|pyqt|pyside|wxpython)\b/iu, why: 'python-gui' },
  { re: /\bStart-Process\b(?![\s\S]{0,80}-WindowStyle\s+Hidden)/iu, why: 'visible-start-process' },
  { re: /\bexplorer(?:\.exe)?\s+["']?(?:https?:|shell:|file:)/iu, why: 'shell-open' },
  { re: /\b(?:chrome|msedge|firefox|brave|opera)\.exe\b/iu, why: 'browser-launch' },
  { re: /\bmstsc(?:\.exe)?\b|\bosk\.exe\b|\bonboard\.exe\b/iu, why: 'remote-or-osk' },
  { re: /\bxdotool\b|\bwmctrl\b|\bAutoHotkey\b|\bsikuli\b|\brobotjs\b|\bnut\.js\b/iu, why: 'desktop-input' },
]

const HEADED = [
  { re: /\bheadless\s*[:=]\s*false\b|\bheadless\s*:\s*false\b/iu, why: 'headless-false' },
  { re: /--headed\b|--ui\b|\bcodegen\b|\bdevtools\s*:\s*true\b/iu, why: 'headed-browser' },
  { re: /\blaunch\s*\([^)]*\bslowMo\b/iu, why: 'headed-launch' },
]

const HEADLESS = [
  { re: /\bheadless\s*[:=]\s*true\b|\bheadless\s*:\s*true\b/iu, why: 'headless-true' },
  { re: /--headless\b|\bheadless\s*:\s*['"]new['"]/iu, why: 'headless-browser' },
  { re: /\boptions\.add_argument\s*\(\s*['"]--headless/iu, why: 'selenium-headless' },
]

const BROWSER_AUTOMATION = /\b(playwright|puppeteer|selenium|webdriver)\b/iu

function isRecord(value) {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function asRecord(value) {
  return isRecord(value) ? value : {}
}

function toolBaseName(name) {
  return String(name ?? '').replace(/^mcp__[a-z0-9_-]+__/iu, '')
}

function gatherText(args) {
  if (typeof args === 'string') return args
  if (!isRecord(args)) return ''
  const parts = []
  for (const key of ['command', 'script', 'code', 'cmd', 'source', 'input', 'function']) {
    if (typeof args[key] === 'string') parts.push(args[key])
  }
  for (const key of ['argv']) {
    if (Array.isArray(args[key])) parts.push(args[key].filter((item) => typeof item === 'string').join(' '))
  }
  if (isRecord(args.arguments)) parts.push(JSON.stringify(args.arguments))
  return parts.join('\n')
}

function hasDesktopParams(args) {
  if (!isRecord(args)) return false
  return DESKTOP_PARAM_KEYS.some((key) => Object.hasOwn(args, key))
}

/** Find the first matching pattern. */
function matchPattern(text, patterns) {
  for (const pattern of patterns) if (pattern.re.test(text)) return pattern.why
  return null
}

/**
 * Classify a shell command or code snippet.
 * Default direction for browser automation without an explicit headed flag is
 * background, because Playwright/Puppeteer launch headless by default; Selenium
 * launches a visible browser by default.
 * @returns {{risk:'background'|'foreground'|'unknown', evidence:string}}
 */
export function classifyScriptText(text) {
  const command = String(text ?? '')
  if (command.trim().length === 0) return { risk: 'background', evidence: 'empty' }
  const gui = matchPattern(command, GUI_PATTERNS)
  if (gui !== null) return { risk: 'foreground', evidence: `script:${gui}` }
  const headed = matchPattern(command, HEADED)
  if (headed !== null) return { risk: 'foreground', evidence: `script:${headed}` }
  const headless = matchPattern(command, HEADLESS)
  if (headless !== null) return { risk: 'background', evidence: `script:${headless}` }
  if (/\bselenium\b|\bwebdriver\.(chrome|firefox|edge)\b/iu.test(command)) {
    return { risk: 'foreground', evidence: 'selenium-visible-default' }
  }
  if (BROWSER_AUTOMATION.test(command)) return { risk: 'background', evidence: 'browser-automation-headless-default' }
  return { risk: 'background', evidence: 'script-no-gui-evidence' }
}

/** Classify a Playwright code snippet passed to an MCP/CLI runner. */
export function classifyBrowserCode(text) {
  const code = String(text ?? '')
  if (code.trim().length === 0) return { risk: 'unknown', evidence: 'no-code' }
  const headed = matchPattern(code, HEADED)
  if (headed !== null) return { risk: 'foreground', evidence: `browser-code:${headed}` }
  if (/\bbringToFront\s*\(|\bwindow\.focus\s*\(|\brequestFullscreen\b/iu.test(code)) {
    return { risk: 'foreground', evidence: 'browser-code:focus' }
  }
  const headless = matchPattern(code, HEADLESS)
  if (headless !== null) return { risk: 'background', evidence: `browser-code:${headless}` }
  if (/\bpage\.|\blocator\s*\(|\bgetByRole\s*\(|\bgoto\s*\(/iu.test(code) && !/\blaunch\s*\(|\bnewContext\s*\(/iu.test(code)) {
    return { risk: 'background', evidence: 'browser-code:page-only' }
  }
  return { risk: 'unknown', evidence: 'browser-code:unclear' }
}

function classifyComputerActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0) return { risk: 'unknown', evidence: 'no-actions' }
  let unknown = false
  for (const action of actions) {
    if (!isRecord(action)) continue
    const name = String(action.action ?? '')
    if (REAL_INPUT_ACTIONS.has(name)) return { risk: 'foreground', evidence: `real-input:${name}` }
    if (name === 'left_click_drag' || name === 'hold_key') return { risk: 'foreground', evidence: `real-input:${name}` }
    if (name === 'screenshot' || name === 'wait' || name === 'zoom' || name === 'cursor_position') continue
    unknown = true
  }
  return unknown ? { risk: 'unknown', evidence: 'batch-unclassified' } : { risk: 'background', evidence: 'batch-read-only' }
}

/* ---------------------------------------------------------------- */
/* Yu-tao-Li computer-use compatibility                              */
/* ---------------------------------------------------------------- */

// v0.6.6/v0.6.7 element-id grammar. The library targets were added in v0.6.7;
// accepting them on v0.6.6 is harmless (the backend rejects unknown ids).
const WCU_PAGE_ELEMENT = /^(?:web:)?t[0-9a-z]+:(?:\d+|address)$/iu
const WCU_NEW_TAB = /^(?:(?:b[0-9a-z]+):)?new-tab$/iu
const WCU_USER_CONNECT = /^(?:b[0-9a-z]+):connect$/iu
const WCU_LIBRARY_TARGET = /^(?:b[0-9a-z]+):library-(?:bookmarks|history|sessions|topSites|downloads|result)$/iu
const WCU_FAST_FRONT = new Set(['click', 'double_click', 'move', 'drag', 'scroll', 'type_text', 'keypress', 'focus', 'invoke', 'set_value', 'launch_app'])
const WCU_INVOKE_ACTIONS = new Set(['expand', 'collapse', 'scroll_into_view'])

function wcuPageTarget(a) {
  const tab = typeof a.browserTab === 'string' ? a.browserTab.trim().toLowerCase() : ''
  if (tab.length > 0 && tab !== 'desktop') return true
  const element = String(a.elementId ?? '')
  return WCU_PAGE_ELEMENT.test(element) || WCU_NEW_TAB.test(element)
    || WCU_USER_CONNECT.test(element) || WCU_LIBRARY_TARGET.test(element)
}

function wcuModeOf(context) {
  const target = context?.wincu?.desktopTarget
  if (target === 'hyperv') return 'hyperv'
  if (target === 'fast') return 'fast'
  return 'quiet'
}

function classifyWcu(base, args, context = {}) {
  const action = base.replace(/^windows_computer_use_/u, '')
  const a = asRecord(args)
  const mode = wcuModeOf(context)

  // Browser page lane: page ids, address navigation, new tabs and library
  // targets are handled inside the browser. They do not take the OS pointer or
  // keyboard, even when a page coordinate looks like a desktop coordinate.
  if (wcuPageTarget(a)) {
    return { risk: 'background', evidence: 'wcu:page-' + action, channel: 'browser', fallback: 'none' }
  }

  // Hyper-V / Windows Sandbox / WinRM: the backend works inside the guest, not
  // on this desktop. The plugin does not fall back to local input.
  if (mode === 'hyperv') {
    return { risk: 'background', evidence: 'wcu:vm-isolated', channel: 'vm', fallback: 'none' }
  }

  // Read-only tools never take input, unless activate raises the window.
  if (WCU_READ.has(action)) {
    if (a.activate === true) return { risk: 'foreground', evidence: 'wcu:activate', channel: 'desktop', fallback: 'none' }
    return { risk: 'background', evidence: 'wcu:' + action, channel: 'desktop', fallback: 'none' }
  }

  // WM_CLOSE / SetWindowPos: the shared activate flag is ignored.
  if (action === 'close_window' || action === 'move_window') {
    return { risk: 'background', evidence: 'wcu:' + action, channel: 'desktop', fallback: 'none' }
  }

  if (action === 'launch_app') {
    if (a.desktop === 'background') {
      return { risk: 'background', evidence: 'wcu:launch-hidden-desktop', channel: 'hidden', fallback: 'none' }
    }
    if (a.desktop === 'current') {
      return { risk: 'foreground', evidence: 'wcu:launch-user-desktop', channel: 'desktop', fallback: 'none' }
    }
    // Quiet mode first tries the hidden desktop, then silently falls back to the
    // user's desktop when that desktop is unavailable. Treat it as foreground.
    return { risk: 'foreground', evidence: 'wcu:launch-may-fallback', channel: 'desktop', fallback: 'possible' }
  }

  // An explicit activation always brings the window forward, even for an
  // otherwise background action.
  if (a.activate === true) {
    return { risk: 'foreground', evidence: 'wcu:activate', channel: 'desktop', fallback: 'none' }
  }
  if (a.dispatch === 'foreground') {
    return { risk: 'foreground', evidence: 'wcu:dispatch-foreground', channel: 'desktop', fallback: 'none' }
  }
  // Fast mode adds activate:true to input actions (modeArgs), so an otherwise
  // strict UIA call may raise the window.
  if (mode === 'fast' && WCU_FAST_FRONT.has(action)) {
    return { risk: 'foreground', evidence: 'wcu:fast-mode-activate', channel: 'desktop', fallback: 'possible' }
  }

  // Strict background paths confirmed in windows-uia.ps1.
  if ((action === 'click' || action === 'double_click') && a.dispatch === 'background') {
    return { risk: 'background', evidence: 'wcu:postmessage', channel: 'desktop', fallback: 'none' }
  }
  if (action === 'keypress' && a.dispatch === 'background') {
    // Only a single printable character is accepted; invalid chords fail with
    // background_unavailable and are never upgraded by the backend.
    return { risk: 'background', evidence: 'wcu:wm-char', channel: 'desktop', fallback: 'none' }
  }
  if (action === 'type_text' && a.method === 'background') {
    return { risk: 'background', evidence: 'wcu:wm-char', channel: 'desktop', fallback: 'none' }
  }
  if (action === 'set_value' && a.fallbackType === false) {
    return { risk: 'background', evidence: 'wcu:value-pattern', channel: 'desktop', fallback: 'none' }
  }
  if (action === 'invoke' && (a.fallbackClick === false || WCU_INVOKE_ACTIONS.has(String(a.action ?? 'default')))) {
    return { risk: 'background', evidence: 'wcu:uia-pattern', channel: 'desktop', fallback: 'none' }
  }

  const hasPoint = Number.isFinite(a.x) && Number.isFinite(a.y)
  if (hasPoint) return { risk: 'foreground', evidence: 'wcu:desktop-pointer', channel: 'desktop', fallback: 'none' }

  if (action === 'click') {
    if (a.elementId !== undefined) {
      // dispatch:auto on a left element click tries UIA first, then upgrades to
      // SendInput when no background pattern exists.
      return { risk: 'foreground', evidence: 'wcu:click-auto-upgrade', channel: 'desktop', fallback: 'possible' }
    }
    return { risk: 'unknown', evidence: 'wcu:click-no-target', channel: 'desktop', fallback: 'unknown' }
  }
  if (action === 'double_click') {
    // Only dispatch:background is posted; the default is SendInput.
    return { risk: 'foreground', evidence: 'wcu:double-click-sendinput', channel: 'desktop', fallback: 'none' }
  }
  if (action === 'scroll') {
    // An element scroll tries ScrollPattern, then Assert-InputAllowed upgrades
    // to the real wheel; coordinates always use the wheel.
    return { risk: 'foreground', evidence: a.elementId !== undefined ? 'wcu:scroll-may-upgrade' : 'wcu:scroll-pointer', channel: 'desktop', fallback: a.elementId !== undefined ? 'possible' : 'none' }
  }
  if (action === 'type_text') {
    // auto: Win32 edit background, otherwise clipboard paste with the window
    // borrowed; clipboard/sendinput are foreground.
    return { risk: 'foreground', evidence: a.method === 'auto' ? 'wcu:type-auto-may-borrow' : 'wcu:type-foreground', channel: 'desktop', fallback: a.method === 'auto' ? 'possible' : 'none' }
  }
  if (action === 'keypress') return { risk: 'foreground', evidence: 'wcu:keypress-sendinput', channel: 'desktop', fallback: 'none' }
  if (action === 'invoke') {
    return { risk: 'foreground', evidence: 'wcu:invoke-fallback-click', channel: 'desktop', fallback: 'possible' }
  }
  if (action === 'set_value') {
    return { risk: 'foreground', evidence: 'wcu:set-value-fallback', channel: 'desktop', fallback: 'possible' }
  }
  if (action === 'focus' || action === 'activate_window' || action === 'move' || action === 'drag') {
    return { risk: 'foreground', evidence: 'wcu:' + action, channel: 'desktop', fallback: 'none' }
  }
  if (action === 'batch') return classifyWcuBatch(a, context)
  return { risk: 'unknown', evidence: 'wcu:' + action + '-unclassified', channel: 'desktop', fallback: 'unknown' }
}

function classifyWcuBatch(a, context = {}) {
  const testCase = asRecord(a.testCase)
  if (typeof testCase.operation === 'string') {
    if (testCase.operation === 'list' || testCase.operation === 'show' || testCase.operation === 'save') {
      return { risk: 'background', evidence: 'wcu:testcase-' + testCase.operation, channel: 'workflow', fallback: 'none' }
    }
    // A saved workflow can contain foreground steps; its definition is local
    // Markdown and is not visible to this classifier.
    if (testCase.operation === 'run') return { risk: 'unknown', evidence: 'wcu:testcase-run', channel: 'workflow', fallback: 'unknown' }
  }
  const experience = asRecord(a.experience)
  if (typeof experience.operation === 'string') {
    if (['list', 'save', 'forget'].includes(experience.operation)) {
      return { risk: 'background', evidence: 'wcu:experience-' + experience.operation, channel: 'workflow', fallback: 'none' }
    }
    return { risk: 'unknown', evidence: 'wcu:experience-unclear', channel: 'workflow', fallback: 'unknown' }
  }

  const tab = typeof a.browserTab === 'string' ? a.browserTab.trim().toLowerCase() : ''
  if (tab.length > 0 && tab !== 'desktop') {
    return { risk: 'background', evidence: 'wcu:page-batch', channel: 'browser', fallback: 'none' }
  }
  const steps = Array.isArray(a.steps) ? a.steps : []
  if (steps.length === 0) return { risk: 'unknown', evidence: 'wcu:batch-empty', channel: 'desktop', fallback: 'unknown' }

  const target = {
    browserTab: a.browserTab,
    windowTitle: a.windowTitle,
    processId: a.processId,
    nativeWindowHandle: a.nativeWindowHandle,
    activate: a.activate,
  }
  let risk = 'background'
  let fallback = 'none'
  let channel = 'desktop'
  for (const step of steps) {
    if (!isRecord(step)) return { risk: 'unknown', evidence: 'wcu:batch-unverifiable', channel, fallback: 'unknown' }
    const action = String(step.action ?? '')
    if (action === 'wait') continue
    const stepArgs = asRecord(step.arguments)
    // The backend merges the top-level target into each step, and step arguments
    // win. Classify the merged call, not the step name alone.
    const merged = { ...target, ...stepArgs }
    const stepElement = String(stepArgs.elementId ?? '')
    if (WCU_PAGE_ELEMENT.test(stepElement) || WCU_NEW_TAB.test(stepElement) || WCU_USER_CONNECT.test(stepElement) || WCU_LIBRARY_TARGET.test(stepElement)) {
      // A desktop batch cannot contain page targets; the backend rejects it.
      return { risk: 'unknown', evidence: 'wcu:batch-page-in-desktop', channel, fallback: 'unknown' }
    }
    if (merged.browserTab !== undefined && merged.browserTab !== 'desktop' && tab === '') {
      // A desktop batch may not contain page targets; the backend rejects it.
      return { risk: 'unknown', evidence: 'wcu:batch-mixed-target', channel, fallback: 'unknown' }
    }
    const cls = classifyWcu('windows_computer_use_' + action, merged, context)
    channel = cls.channel ?? channel
    if (cls.risk === 'foreground') {
      risk = 'foreground'
      fallback = cls.fallback ?? 'none'
    } else if (cls.risk === 'unknown' && risk !== 'foreground') {
      risk = 'unknown'
      fallback = 'unknown'
    }
  }
  return { risk, evidence: 'wcu:batch-' + risk, channel, fallback }
}
/** Analyze an `app_call` target (application MCP tool or CLI) instead of assuming GUI. */
function classifyAppCall(args) {
  const a = asRecord(args)
  const tool = typeof a.tool === 'string' ? a.tool : ''
  const argv = Array.isArray(a.argv) ? a.argv.filter((item) => typeof item === 'string') : []
  const text = [tool, ...argv, isRecord(a.arguments) ? JSON.stringify(a.arguments) : ''].join(' ')
  if (text.trim().length === 0) return { risk: 'unknown', evidence: 'app-call-empty' }
  if (/\b(click|dbl?click|type|keypress|mouse|drag|scroll|window|focus|activate|launch|input|desktop|computer|screenshot|ui_)/iu.test(text)) {
    return { risk: 'foreground', evidence: 'app-call:gui-target' }
  }
  if (/(^|\s)(--help|help|list|get|read|search|query|status|version|show|inspect|describe|find)([-_.\s]|$)/iu.test(text)) {
    return { risk: 'background', evidence: 'app-call:read-only-target' }
  }
  return { risk: 'unknown', evidence: 'app-call:unclear-target' }
}

function classifyUnknownMcp(base, rawName, args) {
  const text = gatherText(args)
  if (hasDesktopParams(args)) return { risk: 'unknown', evidence: 'mcp:desktop-params' }
  const names = `${base} ${rawName}`
  // A window/desktop verb in an unknown MCP name is never safe to call background:
  // activation, focus, mouse and keyboard tools take the real foreground even
  // when their arguments carry no coordinates.
  const readOnlyName = /^(?:list|get|read|search|query|status|show|inspect|describe|find|count)(?:[_-]|$)/iu.test(base)
  if (/(?:^|[_-])(?:window|activate|foreground|focus|desktop|mouse|keyboard|click|dblclick|double_click|type|keypress|drag|scroll|input|sendkeys)(?:[_-]|$)/iu.test(names)) {
    return readOnlyName
      ? { risk: 'background', evidence: 'mcp:read-only-desktop-name' }
      : { risk: 'unknown', evidence: 'mcp:desktop-verb' }
  }
  if (/\bbrowser\b|\bpage\b|\btab\b|browser|page|tab/iu.test(names)) return { risk: 'unknown', evidence: 'mcp:browser-unclear' }
  if (GUI_PATTERNS.some((pattern) => pattern.re.test(text))) return { risk: 'foreground', evidence: 'mcp:gui-text' }
  if (HEADED.some((pattern) => pattern.re.test(text))) return { risk: 'foreground', evidence: 'mcp:headed-text' }
  return { risk: 'background', evidence: 'mcp:api-no-desktop-params' }
}

/**
 * Classify one tool call from its actual parameters.
 * @returns {{risk:'background'|'foreground'|'unknown', evidence:string}}
 */
export function classifyToolCall(name, args, context = {}) {
  const raw = String(name ?? '')
  const base = toolBaseName(raw)
  const a = asRecord(args)

  if (raw.startsWith('mcp__wincu__') || raw.startsWith('wincu__') || base.startsWith('windows_computer_use_')) {
    return classifyWcu(base, args, context)
  }

  if (base === 'computer' || base === 'computer_batch') {
    const actions = Array.isArray(a.actions) ? a.actions : [a]
    return classifyComputerActions(actions)
  }

  if (base === 'app_call') return classifyAppCall(args)
  if (base === 'open_application') return { risk: 'foreground', evidence: 'opens-window' }
  if (base === 'windows') {
    return WINDOW_FOCUS_ACTIONS.has(String(a.action ?? 'list'))
      ? { risk: 'foreground', evidence: `window:${a.action}` }
      : { risk: 'background', evidence: `window:${a.action ?? 'list'}` }
  }
  if (base === 'app_mouse') {
    return a.foreground === true ? { risk: 'foreground', evidence: 'app-mouse:foreground' } : { risk: 'background', evidence: 'app-mouse:background' }
  }
  if (base === 'app_desktop') {
    if (a.foreground === true || a.tool === 'focus_window') return { risk: 'foreground', evidence: 'app-desktop:present' }
    return { risk: 'background', evidence: 'app-desktop:read' }
  }
  if (base === 'app_type') {
    if (a.mode === 'keys') return { risk: 'foreground', evidence: 'app-type:keys' }
    if (a.mode === 'value') return { risk: 'background', evidence: 'app-type:value' }
    if (a.element !== undefined || a.element_token !== undefined || a.element_index !== undefined) {
      return { risk: 'background', evidence: 'app-type:uia' }
    }
    if (a.x !== undefined || a.y !== undefined || a.mode === 'auto') return { risk: 'foreground', evidence: 'app-type:keys-default' }
    return { risk: 'foreground', evidence: 'app-type:keys' }
  }
  if (/^(app_find|app_discover|app_connect|app_skill|ui_elements|clipboard|switch_display|list_granted_applications|request_access|execution_mode)$/u.test(base)) {
    return { risk: 'background', evidence: 'read-or-metadata' }
  }
  if (base.startsWith('app_')) {
    // Safety net for app_* tools from other plugins (for example DoYourWeb):
    // never attribute ownership, and never let a GUI-shaped name pass as
    // background. Metadata/read-like names stay background.
    if (/click|type|key|mouse|drag|scroll|window|focus|activate|launch|open|input|desktop|computer|ui/iu.test(base)) {
      return { risk: 'unknown', evidence: 'app:gui-like-name' }
    }
    return { risk: 'background', evidence: 'app:metadata' }
  }

  if (raw.startsWith('mcp__playwright__')) {
    if (base === 'browser_run_code_unsafe') {
      if (typeof a.code === 'string' && a.code.trim().length > 0) return classifyBrowserCode(a.code)
      return { risk: 'unknown', evidence: 'playwright:code-file-unreadable' }
    }
    if (base === 'browser_evaluate') {
      const code = typeof a.function === 'string' ? a.function : typeof a.code === 'string' ? a.code : ''
      if (/\bbringToFront\s*\(|\bwindow\.focus\s*\(|\brequestFullscreen\b/iu.test(code)) {
        return { risk: 'foreground', evidence: 'playwright:evaluate-focus' }
      }
      return { risk: 'background', evidence: 'playwright:page-evaluate' }
    }
    return { risk: 'background', evidence: 'playwright:cdp-page' }
  }

  if (!raw.startsWith('mcp__') && /^(browser_|native_shared_browser$)/u.test(base)) {
    if (base === 'browser_act') {
      const ops = Array.isArray(a.steps)
        ? a.steps.map((step) => (isRecord(step) ? String(step.op ?? '') : '')).filter(Boolean)
        : []
      const text = `${ops.join(' ')}\n${gatherText(args)}`
      if (GUI_PATTERNS.some((pattern) => pattern.re.test(text))) return { risk: 'foreground', evidence: 'browser-act:gui' }
      return { risk: 'background', evidence: `browser-lane:${ops.slice(0, 4).join('+') || 'read'}` }
    }
    return { risk: 'background', evidence: 'browser-lane' }
  }

  if (/^(pwsh|bash|sh|run_code|cua_run_code|terminal_send|job_start)$/u.test(base)) {
    return classifyScriptText(gatherText(args))
  }

  if (raw.startsWith('mcp__')) return classifyUnknownMcp(base, raw, args)

  if (base === 'workflow' || base === 'subagent' || base === 'subagent_fork' || base === 'send_message' || base === 'wait_agent') {
    return { risk: 'background', evidence: 'agent-orchestration' }
  }

  return { risk: 'background', evidence: 'not-gui' }
}

/** One-line description for a prompt/log entry. */
export function describeToolCall(name, args) {
  const base = toolBaseName(name)
  if (base === 'computer' || base === 'computer_batch') {
    const actions = Array.isArray(args?.actions) ? args.actions : [args]
    const names = actions.map((action) => action?.action).filter(Boolean).slice(0, 5)
    return `${rawName(name)}(${names.join(',') || '?'})`
  }
  if (base === 'windows') return `${rawName(name)}(action=${String(args?.action ?? 'list')})`
  if (base === 'app_call') return `${rawName(name)}(tool=${String(args?.tool ?? '?')})`
  return rawName(name)
}

function rawName(name) {
  return String(name ?? '')
}

/* ------------------------------------------------------------------ */
/* Prompt                                                              */
/* ------------------------------------------------------------------ */

const TOOL_ROUTING = `工具选择（按任务适用性、连接状态和实际权限选择，不机械绑定某个插件）：
- 新建标签页、常规网页操作、前后台验收：Playwright Extension（mcp__playwright__*）优先，并尊重现有 Token 与 Background 连接配置。
- 接管已经打开的标签页：DoYourWeb（browser_*）优先；DoYourWeb 不可用或需要新的独立页面时用 Playwright。DoYourWeb 的应用 MCP/CLI（app_*）按目标能力判断，不要把 app_* 固定归入 Copylee：读取/查询类走后台，GUI 操作类遵守当前模式。
- 项目自动化测试、Three.js/WebGL、独立 Headless 浏览器、截图和交互验收：Puppeteer、Playwright Core / CLI。
- Windows 软件的后台操作，以及后台浏览器的备用通道：Yu-tao-Li（mcp__wincu__*）。它不是所有浏览器任务的首选；“少打扰模式”不等于绝对后台。注意目标语义：browserTab + 页面坐标/页面元素是浏览器通道；省略 browserTab 或 browserTab:"desktop" 的 x/y 才是真实屏幕坐标；launch_app 的 desktop:"background" 是隐藏桌面。需要严格后台时显式 fallbackClick:false，或改用 set_value/元素读取。
- 前台软件操作及可视化人机协作：Copylee（computer / 前台点击键入 / 窗口可视化），不把 app_* 当作 Copylee 的固定归属。
- DSH 内嵌可见预览和共同调试：Native Shared Browser。
- 其他工具及脚本（PowerShell、Node.js、Python 等）：按实际前台副作用遵守当前模式。
现有技能或插件说明里的偏好（例如 chrome-playwright-preferred、Yu-tao-Li 的 browserFirst）与任务适用性冲突时，以任务适用性和当前模式为准；不要为了使用某个插件而改变任务路径。`

const MODE_RULES = {
  smart: `智能模式综合三件事：任务是否真的需要前台、当前执行模式、最新用户活动。空闲或轻度活动（偶尔移动鼠标、查看 DSH 输出）可以直接使用前台；持续活跃、高干扰或未知状态先重新评估后台替代方案，确实无法替代才询问用户。执行中发现用户开始持续活动时，停止派发新的前台动作并重新路由。`,
  foreground: `确需前台时直接执行，无需额外询问；不需要前台时仍然使用后台。`,
  'background-first': `尽可能使用后台。确实需要前台时，无论用户是否空闲，都必须先询问并获得本次许可；没有许可就不要派发前台动作。`,
  'force-background': `禁止主动抢占前台、窗口焦点及真实鼠标键盘。只尝试后台替代方案；无法后台完成的部分直接跳过，并在最终交付时逐项说明跳过了什么、为什么。无法确认安全性的 GUI 自动化脚本、未知 MCP 桌面参数、可能回退到真实键鼠的 UIA 操作，按拒绝处理；普通编译、文件处理、Git 和代码开发不受影响。`,
}

/**
 * Shared autonomy rules for every non-native autonomy mode. They reduce
 * process questioning through the prompt only: `ask_user_question` stays
 * available and DSH safety approvals are never bypassed.
 */
const AUTONOMY_RULES = `- 简单任务直接执行，不要强行进入设计、计划或逐项评审流程。
- 复杂任务自行设计、规划并实施；不要等待用户逐项批准设计、计划、阶段或下一步。
- 禁止询问“是否批准设计”“是否批准计划”“是否开始执行”“是否继续下一阶段”这类流程性问题，也不要把它们包装成选项让用户确认。
- 普通技术决策（目录结构、命名、依赖、实现顺序、测试方式、重构范围）自行判断并说明理由，不要逐项征求同意。
- 遇到错误自行排查、修复并尝试替代方案；不要因为一次失败就停下来询问。
- 非关键不确定性按合理假设推进，并在交付时说明假设；不要因此暂停整个任务。
- 仅在缺少无法自行获取的必要信息、必须由用户本人授权或操作、存在重大且不可逆风险、或确实无法继续且没有安全替代方案时询问。
- 用户明确要求“先讨论”“暂不实施”“等我确认”时严格遵守，不要擅自开始实施。
- 需要询问时一次问清关键问题，优先给出推荐方案与默认选项，避免连续追问。
- 任务复杂度适配：简单任务（打包 ZIP、整理文件、改一处代码、跑一条命令）直接完成，不要写设计文档、实施计划、规格说明或额外工具；复杂任务才自主拆解、规划和实施。
- 目标导向：以用户要求的结果为终点，优先实际交付；不要为了展示过程而增加步骤、文档或中间产物。
- 执行效率：优先复用现有代码、脚本、依赖和成熟工具；不要重复造轮子，不要为一次性任务开发框架或通用平台。
- 防止过度工程化：不擅自扩大任务范围，不增加用户未要求的抽象、配置层、兼容层或测试矩阵；验证强度与任务风险匹配，简单任务做一次有效验证即可。
- 自主模式越高，越强调独立决策、简单可靠、持续推进和实际成果；但不得牺牲必要质量、安全、授权要求和用户明确指定的约束。
- 自主执行不等于跳过验证：完成前仍要运行与风险匹配的测试与验证，交付时区分实际结果、模拟结果和未验证部分。
- 不绕过 DSH 的安全审批，不伪造用户回答或授权；需要审批时如实发起，不要用脚本或替代路径规避。`

/** Autonomy-specific emphasis; `native` has no prompt at all. */
const AUTONOMY_MODE_RULES = {
  collaborative: `允许有价值的需求讨论、重要设计偏好和体验取舍；但禁止反复进行流程性审批，简单任务不要复杂化，讨论只围绕真正影响结果的选择。`,
  'your-call': `简单任务直接完成；复杂任务自主规划并实施；普通技术决策自主处理，优先复用现有成果，只有真正必要时才询问。`,
  autopilot: `面向无人值守：简单任务直接完成，复杂任务自主拆解并持续推进；优先复用现有代码与成熟工具；不擅自扩大范围；非关键不确定性做合理假设；局部受阻时跳过并继续其他可推进的工作，最后汇总说明；验证与风险匹配，以实际交付为准；只有缺少必要信息、必须人工授权或重大不可逆风险才停下。`,
}

/**
 * Build the independent autonomy prompt section. `native` returns '' so DSH's
 * own question policy is untouched.
 */
export function buildAutonomyPrompt(autonomy) {
  const normalized = normalizeAutonomy(autonomy)
  if (normalized === 'native') return ''
  const meta = AUTONOMY_MODES[normalized]
  return [
    `## 自主模式：${meta.zh}（${meta.en}）`,
    meta.summaryZh,
    AUTONOMY_RULES,
    AUTONOMY_MODE_RULES[normalized],
  ].join('\n')
}

/** Foreground-confirmation wording must match what each mode actually does. */
const FOREGROUND_CONFIRMATION = {
  smart: '前台确认：智能模式在空闲或轻度活动时可直接使用前台；持续活跃、高干扰或未知状态可能请求确认。该确认只针对真实屏幕/键鼠占用，不代表设计或计划审批；被拒绝时改用后台或跳过，不要重复请求。',
  foreground: '前台确认：前台模式对确需前台的受管操作直接放行，不额外询问；仍可能遇到 DSH 自身的安全审批。',
  'background-first': '前台确认：后台优先模式在派发前台动作前会请求本次许可；该确认只针对真实屏幕/键鼠占用，不代表设计或计划审批。被拒绝时改用后台或跳过，不要重复请求。',
  'force-background': '前台确认：强制后台模式拒绝前台动作，不存在前台确认；仍可能遇到 DSH 自身的安全审批。',
}

/** Build the dynamic system-prompt section for one mode. Empty for casual. */
export function buildPrompt(mode) {
  const normalized = normalizeMode(mode)
  if (normalized === 'casual') return ''
  const meta = MODES[normalized]
  return [
    `## 执行模式：${meta.zh}（${meta.en}）`,
    meta.summaryZh,
    MODE_RULES[normalized],
    '',
    TOOL_ROUTING,
    '',
    '前台必要性：只有必须看到或操作真实屏幕/窗口时才需要前台（登录/验证码弹窗、仅前台可用的原生对话框、必须人工目视的验收）。先尝试后台替代：UIA 元素操作、CDP/Playwright 后台、headless、截图+OCR、后台文件处理。',
    FOREGROUND_CONFIRMATION[normalized],
    '脚本：显式 headless:false / --headed / --ui 视为前台；没有显式标志的 Playwright/Puppeteer 默认 headless；Selenium 默认可见，需显式 --headless。普通编译、文件处理、Git 和代码开发不受影响。',
    '子 Agent 同步受父会话当前模式的约束；普通代码修改、文件操作、编译、Git、网络搜索等不干扰前台的工作不受影响。',
    '边界：插件只能拦截可识别的受管工具与有明显证据的 GUI 脚本，不具备系统级沙箱能力；不要试图绕过。',
  ].join('\n')
}

/** Compact one-line mode summary used in UI and tool output. */
export function modeSummary(mode) {
  const meta = MODES[normalizeMode(mode)]
  return `${meta.zh} / ${meta.en}`
}

/** Reporting prompt: quiet suppresses narration; talkative adds milestone updates. */
export function buildReportingPrompt(reporting) {
  const normalized = normalizeReporting(reporting)
  const meta = REPORT_MODES[normalized]
  const body = normalized === 'quiet'
    ? [
      '- 减少工作过程中的非必要文字汇报，专注完成任务。',
      '- 简单任务直接执行；复杂任务自主规划和推进。',
      '- 不反复描述即将进行的操作，不逐条解释工具调用，不播报内部思考。',
      '- 只在重要风险、真正阻塞、必须用户授权以及最终交付时说明。',
      '- 最终交付完整说明做了什么、验证结果和未验证部分；不得因寡言掩盖重要风险。',
    ]
    : [
      '- 参考 Codex 的工作体验，边工作边简洁汇报进度。',
      '- 开始时用一两句话说明目标和执行方向。',
      '- 在重要阶段完成、发现问题、修复错误、测试和验收时主动汇报。',
      '- 汇报后直接继续工作，不等待用户回复。',
      '- 不重复汇报相同内容，不机械播报每次工具调用，不为汇报中断任务。',
      '- 使用用户可见的助手消息汇报，不要把内部思考过程当成进度汇报。',
      '- 不因汇报增加无意义询问；重要风险、阻塞和最终交付仍要明确说明。',
    ]
  return [`## 汇报模式：${meta.zh}（${meta.en}）`, meta.summaryZh, ...body].join('\n')
}

/** Compact one-line autonomy summary used in UI and tool output. */
export function autonomySummary(autonomy) {
  const meta = AUTONOMY_MODES[normalizeAutonomy(autonomy)]
  return `${meta.zh} / ${meta.en}`
}

/** Compact one-line reporting summary used in UI and tool output. */
export function reportingSummary(reporting) {
  const meta = REPORT_MODES[normalizeReporting(reporting)]
  return `${meta.zh} / ${meta.en}`
}
