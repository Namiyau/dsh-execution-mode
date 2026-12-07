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
    summaryZh: '优先后台；明确前台调用按用户活动、受保护场景、策略设置与自主模式处理；conditional 与 unknown 风险始终在派发前阻止。',
    summaryEn: 'Prefer background. Explicit foreground calls follow activity, protected-scene, policy, and autonomy settings; conditional and unknown risks are blocked before dispatch.',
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
  // Conditional fallbacks and unknown schemas are never promoted to a foreground
  // confirmation or silently covered by a mode/lease. Only an exact front route
  // reaches the mode-specific foreground policy below.
  if (risk === 'conditional') return { action: 'deny', grant: null, reason: 'conditional-risk-blocked' }
  if (risk !== 'foreground') return { action: 'deny', grant: null, reason: 'unknown-risk-verify' }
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
  return String(name ?? '').replace(/^(?:mcp__[a-z0-9_-]+__|wincu__)/iu, '')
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

const START_PROCESS_BOUNDARY = /(?:^|[\r\n;|&{}=])\s*(?:&\s*)?Start-Process\b/giu
const START_PROCESS_SWITCHES = new Set(['loaduserprofile', 'nonewwindow', 'passthru', 'useNewEnvironment'.toLowerCase(), 'wait'])
const START_PROCESS_VALUE_PARAMS = new Set([
  'argumentlist', 'credential', 'environment', 'filepath', 'redirectstandarderror',
  'redirectstandardinput', 'redirectstandardoutput', 'verb', 'windowstyle', 'workingdirectory',
])
const GUI_PROCESS_NAMES = new Set([
  'notepad', 'calc', 'mspaint', 'explorer', 'chrome', 'msedge', 'firefox', 'brave', 'opera',
  'code', 'devenv', 'winword', 'excel', 'powerpnt', 'outlook', 'teams', 'ms-teams',
  'taskmgr', 'control', 'mmc', 'mstsc', 'osk', 'notepad++',
])
const POWERSHELL_PROCESS_NAMES = new Set(['powershell', 'pwsh', 'powershell_ise'])
const POWERSHELL_LAUNCH_BOUNDARY = /(?:^|[\r\n;|&{}])\s*(?:&\s*)?(?<executable>"[^"\r\n]*(?:powershell|pwsh)(?:\.exe)?"|'[^'\r\n]*(?:powershell|pwsh)(?:\.exe)?'|(?:[a-z]:)?[^\s"'|;&{}]*[\\/](?:powershell|pwsh)(?:\.exe)?|(?:powershell|pwsh)(?:\.exe)?)(?=\s|$)/giu
const MAX_NESTED_SCRIPT_DEPTH = 5

function splitPowerShellTokens(statement) {
  const tokens = []
  let token = ''
  let quote = ''
  for (let i = 0; i < statement.length; i += 1) {
    const ch = statement[i]
    if (quote) {
      if (ch === '`' && quote === '"' && i + 1 < statement.length) {
        token += statement[i + 1]
        i += 1
      } else if (ch === quote) {
        if (quote === "'" && statement[i + 1] === "'") {
          token += "'"
          i += 1
        } else quote = ''
      } else token += ch
    } else if (ch === '"' || ch === "'") {
      quote = ch
    } else if (/\s/u.test(ch)) {
      if (token) tokens.push(token)
      token = ''
    } else token += ch
  }
  if (token) tokens.push(token)
  return tokens
}

function classifyPowerShellArguments(tokens, start, depth) {
  for (let i = start; i < tokens.length; i += 1) {
    const match = /^-(command|c|file|encodedcommand)(?::(.*))?$/iu.exec(tokens[i])
    if (!match) continue
    if (match[1].toLowerCase() === 'file' || match[1].toLowerCase() === 'encodedcommand') {
      return { risk: 'conditional', evidence: 'script:powershell-script-unreadable', channel: 'process', fallback: 'possible' }
    }
    const script = match[2] || tokens.slice(i + 1).join(' ')
    if (!script.trim()) return { risk: 'conditional', evidence: 'script:powershell-command-empty', channel: 'process', fallback: 'possible' }
    return classifyScriptText(script, depth + 1)
  }
  return null
}

function classifyPowerShellLaunches(text, depth) {
  const matches = [...String(text).matchAll(POWERSHELL_LAUNCH_BOUNDARY)]
  let uncertain = null
  for (const match of matches) {
    const executable = match.groups?.executable
    if (typeof executable !== 'string') continue
    const start = match.index + match[0].indexOf(executable)
    const tokens = splitPowerShellTokens(text.slice(start, statementEnd(text, start)))
    const result = classifyPowerShellArguments(tokens, 1, depth)
    if (result?.risk === 'foreground') return result
    if (result && result.risk !== 'background') uncertain ??= result
  }
  return uncertain
}

function statementEnd(text, start) {
  let quote = ''
  for (let i = start; i < text.length; i += 1) {
    const ch = text[i]
    if (quote) {
      if (ch === '`' && quote === '"') { i += 1; continue }
      if (ch === quote) {
        if (quote === "'" && text[i + 1] === "'") { i += 1; continue }
        quote = ''
      }
    } else if (ch === '"' || ch === "'") quote = ch
    else if (/[\r\n;|&{}]/u.test(ch)) return i
  }
  return text.length
}

function classifyStartProcesses(text, depth = 0) {
  if (depth > MAX_NESTED_SCRIPT_DEPTH) return { risk: 'unknown', evidence: 'script:nested-launch-depth', channel: 'unknown', fallback: 'unknown' }
  const matches = [...String(text).matchAll(START_PROCESS_BOUNDARY)]
  if (matches.length === 0) return null
  let conditional = false
  for (const match of matches) {
    const commandStart = match.index + match[0].toLowerCase().lastIndexOf('start-process')
    const tokens = splitPowerShellTokens(text.slice(commandStart, statementEnd(text, commandStart)))
    let target = ''
    let hidden = false
    const argumentLists = []
    for (let i = 1; i < tokens.length; i += 1) {
      const token = tokens[i]
      if (!token.startsWith('-')) {
        if (!target) target = token
        continue
      }
      const colon = token.indexOf(':')
      const parameter = token.slice(1, colon < 0 ? undefined : colon).toLowerCase()
      const inlineValue = colon < 0 ? null : token.slice(colon + 1)
      let value = inlineValue
      if (START_PROCESS_VALUE_PARAMS.has(parameter) && value === null && tokens[i + 1] !== undefined) {
        value = tokens[i + 1]
        i += 1
      } else if (!START_PROCESS_SWITCHES.has(parameter) && value === null && tokens[i + 1] && !tokens[i + 1].startsWith('-')) {
        value = tokens[i + 1]
        i += 1
      }
      if (parameter === 'filepath' && value && !target) target = value
      if (parameter === 'windowstyle' && String(value ?? '').toLowerCase() === 'hidden') hidden = true
      if (parameter === 'argumentlist' && typeof value === 'string') argumentLists.push(value)
    }
    const base = String(target).split(/[\\/]/u).pop()?.replace(/\.(?:exe|com|lnk)$/iu, '').toLowerCase() ?? ''
    if (POWERSHELL_PROCESS_NAMES.has(base) && argumentLists.length > 0) {
      for (const argumentList of argumentLists) {
        const nested = classifyPowerShellArguments(splitPowerShellTokens(argumentList), 0, depth)
        if (nested?.risk === 'foreground') return nested
        if (nested && nested.risk !== 'background') conditional = true
      }
    }
    if (hidden) continue
    if (GUI_PROCESS_NAMES.has(base)) {
      return { risk: 'foreground', evidence: 'script:start-process-visible-gui', channel: 'desktop', fallback: 'none' }
    }
    conditional = true
  }
  return conditional
    ? { risk: 'conditional', evidence: 'script:start-process-may-show-window', channel: 'desktop', fallback: 'possible' }
    : { risk: 'background', evidence: 'script:start-process-hidden', channel: 'process', fallback: 'none' }
}

/**
 * Classify a shell command or code snippet.
 * Default direction for browser automation without an explicit headed flag is
 * background, because Playwright/Puppeteer launch headless by default; Selenium
 * launches a visible browser by default.
 * @returns {{risk:'background'|'conditional'|'foreground'|'unknown', evidence:string, channel?:string, fallback?:string}}
 */
export function classifyScriptText(text, depth = 0) {
  const command = String(text ?? '')
  if (command.trim().length === 0) return { risk: 'background', evidence: 'empty', channel: 'process', fallback: 'none' }
  if (depth > MAX_NESTED_SCRIPT_DEPTH) return { risk: 'unknown', evidence: 'script:nested-launch-depth', channel: 'unknown', fallback: 'unknown' }
  const startProcess = classifyStartProcesses(command, depth)
  if (startProcess?.risk === 'foreground') return startProcess
  const powerShell = classifyPowerShellLaunches(command, depth)
  if (powerShell?.risk === 'foreground') return powerShell
  const gui = matchPattern(command, GUI_PATTERNS)
  if (gui !== null) return { risk: 'foreground', evidence: `script:${gui}`, channel: 'desktop', fallback: 'none' }
  if (startProcess?.risk === 'unknown') return startProcess
  if (startProcess?.risk === 'conditional') return startProcess
  if (powerShell && powerShell.risk !== 'background') return powerShell
  const headed = matchPattern(command, HEADED)
  if (headed !== null) return { risk: 'foreground', evidence: `script:${headed}`, channel: 'browser', fallback: 'none' }
  const headless = matchPattern(command, HEADLESS)
  if (headless !== null) return { risk: 'background', evidence: `script:${headless}`, channel: 'browser', fallback: 'none' }
  if (/\bselenium\b|\bwebdriver\.(chrome|firefox|edge)\b/iu.test(command)) {
    return { risk: 'foreground', evidence: 'selenium-visible-default', channel: 'browser', fallback: 'none' }
  }
  if (BROWSER_AUTOMATION.test(command)) return { risk: 'background', evidence: 'browser-automation-headless-default', channel: 'browser', fallback: 'none' }
  if (startProcess?.risk === 'background') return startProcess
  return { risk: 'background', evidence: 'script-no-gui-evidence', channel: 'process', fallback: 'none' }
}

/** Classify a Playwright code snippet passed to an MCP/CLI runner. */
export function classifyBrowserCode(text) {
  const code = String(text ?? '')
  if (code.trim().length === 0) return { risk: 'unknown', evidence: 'no-code', channel: 'unknown', fallback: 'unknown' }
  const headed = matchPattern(code, HEADED)
  if (headed !== null) return { risk: 'foreground', evidence: `browser-code:${headed}`, channel: 'browser', fallback: 'none' }
  if (/\bbringToFront\s*\(|\bwindow\.focus\s*\(|\brequestFullscreen\b/iu.test(code)) {
    return { risk: 'foreground', evidence: 'browser-code:focus', channel: 'browser', fallback: 'none' }
  }
  if (/\bwindow\s*\.\s*open\s*\(|\b(?:window\s*\.\s*)?(?:alert|confirm|prompt|print)\s*\(/iu.test(code)) {
    return { risk: 'conditional', evidence: 'browser-code-may-open-dialog', channel: 'browser', fallback: 'possible' }
  }
  const headless = matchPattern(code, HEADLESS)
  if (headless !== null) return { risk: 'background', evidence: `browser-code:${headless}`, channel: 'browser', fallback: 'none' }
  if (/\bpage\.|\blocator\s*\(|\bgetByRole\s*\(|\bgoto\s*\(/iu.test(code) && !/\blaunch\s*\(|\bnewContext\s*\(/iu.test(code)) {
    return { risk: 'background', evidence: 'browser-code:page-only', channel: 'browser', fallback: 'none' }
  }
  return { risk: 'unknown', evidence: 'browser-code:unclear', channel: 'unknown', fallback: 'unknown' }
}

function classifyComputerActions(actions) {
  if (!Array.isArray(actions) || actions.length === 0) return { risk: 'unknown', evidence: 'no-actions', channel: 'unknown', fallback: 'unknown' }
  let unknown = false
  let foreground = ''
  for (const action of actions) {
    if (!isRecord(action)) { unknown = true; continue }
    const name = String(action.action ?? '')
    if (REAL_INPUT_ACTIONS.has(name)) { foreground ||= name; continue }
    if (name === 'screenshot' || name === 'wait' || name === 'zoom' || name === 'cursor_position') continue
    unknown = true
  }
  if (unknown) return { risk: 'unknown', evidence: 'batch-unclassified', channel: 'unknown', fallback: 'unknown' }
  if (foreground) return { risk: 'foreground', evidence: `real-input:${foreground}`, channel: 'desktop', fallback: 'none' }
  return { risk: 'background', evidence: 'batch-read-only', channel: 'desktop', fallback: 'none' }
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
  if (target === 'quiet') return 'quiet'
  return 'unknown'
}

function classifyWcu(base, args, context = {}) {
  const action = base.replace(/^windows_computer_use_/u, '')
  const a = asRecord(args)
  const mode = wcuModeOf(context)
  const channel = mode === 'unknown' ? 'unknown' : 'desktop'

  // Browser page lane: page ids, address navigation, new tabs and library
  // targets are handled inside the browser and never take the OS pointer.
  if (wcuPageTarget(a)) {
    return { risk: 'background', evidence: 'wcu:page-' + action, channel: 'browser', fallback: 'none' }
  }
  if (mode === 'hyperv') {
    return { risk: 'background', evidence: 'wcu:vm-isolated', channel: 'vm', fallback: 'none' }
  }

  if (WCU_READ.has(action)) {
    if (a.activate === true) return { risk: mode === 'unknown' ? 'unknown' : 'foreground', evidence: 'wcu:activate', channel, fallback: mode === 'unknown' ? 'unknown' : 'none' }
    return { risk: 'background', evidence: 'wcu:' + action, channel, fallback: 'none' }
  }
  // WM_CLOSE / SetWindowPos do not activate a window; they are foreground-neutral.
  if (action === 'close_window' || action === 'move_window') {
    return { risk: 'background', evidence: 'wcu:' + action, channel, fallback: 'none' }
  }
  if (action === 'launch_app') {
    if (a.desktop === 'background') return { risk: 'background', evidence: 'wcu:launch-hidden-desktop', channel: 'hidden', fallback: 'none' }
    if (mode === 'unknown') return { risk: 'unknown', evidence: 'wcu:launch-target-unknown', channel, fallback: 'unknown' }
    if (a.desktop === 'current' || mode === 'fast') return { risk: 'foreground', evidence: 'wcu:launch-user-desktop', channel: 'desktop', fallback: 'none' }
    // Quiet/default launch attempts the hidden desktop and can fall back to current.
    return { risk: 'conditional', evidence: 'wcu:launch-may-fallback', channel: 'desktop', fallback: 'possible' }
  }
  if (action === 'batch') return classifyWcuBatch(a, context)
  if (mode === 'fast' && WCU_FAST_FRONT.has(action)) {
    return { risk: 'foreground', evidence: 'wcu:fast-mode-activate', channel: 'desktop', fallback: 'possible' }
  }
  if (a.activate === true) return { risk: mode === 'unknown' ? 'unknown' : 'foreground', evidence: 'wcu:activate', channel, fallback: mode === 'unknown' ? 'unknown' : 'none' }
  if (a.dispatch === 'foreground') return { risk: mode === 'unknown' ? 'unknown' : 'foreground', evidence: 'wcu:dispatch-foreground', channel, fallback: mode === 'unknown' ? 'unknown' : 'none' }

  // Strict routes are safe regardless of saved/unknown work-mode metadata.
  if ((action === 'click' || action === 'double_click') && a.dispatch === 'background') {
    return { risk: 'background', evidence: 'wcu:postmessage', channel, fallback: 'none' }
  }
  if (action === 'keypress' && a.dispatch === 'background') {
    return { risk: 'background', evidence: 'wcu:wm-char', channel, fallback: 'none' }
  }
  if (action === 'type_text' && a.method === 'background') {
    return { risk: 'background', evidence: 'wcu:wm-char', channel, fallback: 'none' }
  }
  if (action === 'set_value' && a.fallbackType === false) {
    return { risk: 'background', evidence: 'wcu:value-pattern', channel, fallback: 'none' }
  }
  if (action === 'invoke' && (a.fallbackClick === false || WCU_INVOKE_ACTIONS.has(String(a.action ?? 'default')))) {
    return { risk: 'background', evidence: 'wcu:uia-pattern', channel, fallback: 'none' }
  }

  // Without live desktopTarget, don't infer a local/VM destination from a saved
  // vmBackend field or from the package version. Unknown route fails closed.
  if (mode === 'unknown') return { risk: 'unknown', evidence: 'wcu:desktop-target-unknown', channel, fallback: 'unknown' }

  const hasPoint = Number.isFinite(a.x) && Number.isFinite(a.y)
  if (hasPoint) return { risk: 'foreground', evidence: 'wcu:desktop-pointer', channel: 'desktop', fallback: 'none' }
  if (action === 'click') {
    if (a.elementId !== undefined) return { risk: 'conditional', evidence: 'wcu:click-auto-upgrade', channel: 'desktop', fallback: 'possible' }
    return { risk: 'unknown', evidence: 'wcu:click-no-target', channel, fallback: 'unknown' }
  }
  if (action === 'double_click') return { risk: 'foreground', evidence: 'wcu:double-click-sendinput', channel: 'desktop', fallback: 'none' }
  if (action === 'scroll') {
    return a.elementId !== undefined
      ? { risk: 'conditional', evidence: 'wcu:scroll-may-upgrade', channel: 'desktop', fallback: 'possible' }
      : { risk: 'foreground', evidence: 'wcu:scroll-pointer', channel: 'desktop', fallback: 'none' }
  }
  if (action === 'type_text') {
    if (a.method === 'auto' && a.focusMode === 'main') return { risk: 'foreground', evidence: 'wcu:type-focused-input', channel: 'desktop', fallback: 'none' }
    if (a.method === undefined || a.method === 'auto') return { risk: 'conditional', evidence: 'wcu:type-auto-may-borrow', channel: 'desktop', fallback: 'possible' }
    if (a.method === 'clipboard' || a.method === 'sendinput') return { risk: 'foreground', evidence: 'wcu:type-foreground', channel: 'desktop', fallback: 'none' }
    return { risk: 'unknown', evidence: 'wcu:type-method-unclassified', channel, fallback: 'unknown' }
  }
  if (action === 'keypress') return { risk: 'foreground', evidence: 'wcu:keypress-sendinput', channel: 'desktop', fallback: 'none' }
  if (action === 'invoke') return { risk: 'conditional', evidence: 'wcu:invoke-fallback-click', channel: 'desktop', fallback: 'possible' }
  if (action === 'set_value') return { risk: 'conditional', evidence: 'wcu:set-value-fallback', channel: 'desktop', fallback: 'possible' }
  if (action === 'focus' || action === 'activate_window' || action === 'move' || action === 'drag') {
    return { risk: 'foreground', evidence: 'wcu:' + action, channel: 'desktop', fallback: 'none' }
  }
  return { risk: 'unknown', evidence: 'wcu:' + action + '-unclassified', channel, fallback: 'unknown' }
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
  let hasConditional = false
  let hasForeground = false
  let hasUnknown = false
  let fallback = 'none'
  let channel = 'desktop'
  for (const step of steps) {
    if (!isRecord(step)) return { risk: 'unknown', evidence: 'wcu:batch-unverifiable', channel, fallback: 'unknown' }
    const action = String(step.action ?? '')
    if (action === 'wait') continue
    const stepArgs = asRecord(step.arguments)
    const merged = { ...target, ...stepArgs }
    const stepElement = String(stepArgs.elementId ?? '')
    if (WCU_PAGE_ELEMENT.test(stepElement) || WCU_NEW_TAB.test(stepElement) || WCU_USER_CONNECT.test(stepElement) || WCU_LIBRARY_TARGET.test(stepElement)) {
      return { risk: 'unknown', evidence: 'wcu:batch-page-in-desktop', channel, fallback: 'unknown' }
    }
    if (merged.browserTab !== undefined && merged.browserTab !== 'desktop' && tab === '') {
      return { risk: 'unknown', evidence: 'wcu:batch-mixed-target', channel, fallback: 'unknown' }
    }
    const cls = classifyWcu('windows_computer_use_' + action, merged, context)
    channel = cls.channel ?? channel
    if (cls.risk === 'unknown') hasUnknown = true
    else if (cls.risk === 'foreground') { hasForeground = true; fallback = cls.fallback ?? 'none' }
    else if (cls.risk === 'conditional') { hasConditional = true; fallback = cls.fallback ?? 'possible' }
  }
  const risk = hasUnknown ? 'unknown' : hasForeground ? 'foreground' : hasConditional ? 'conditional' : 'background'
  return { risk, evidence: 'wcu:batch-' + risk, channel: risk === 'unknown' ? 'unknown' : channel, fallback: risk === 'unknown' ? 'unknown' : fallback }
}

/** Analyze an `app_call` method name; never scan arbitrary value strings. */
function classifyAppCall(args) {
  const a = asRecord(args)
  const tool = typeof a.tool === 'string' ? a.tool.trim() : ''
  const argv = Array.isArray(a.argv) ? a.argv.filter((item) => typeof item === 'string').map((item) => item.trim()) : []
  if (tool.length === 0) {
    if (argv.length === 1 && ['--help', '-h', 'help'].includes(argv[0].toLowerCase())) {
      return { risk: 'background', evidence: 'app-call:cli-help', channel: 'app-cli', fallback: 'none' }
    }
    return { risk: 'unknown', evidence: 'app-call:target-schema-unavailable', channel: 'unknown', fallback: 'unknown' }
  }
  const leaf = tool.split(/[./:]/u).filter(Boolean).at(-1)?.toLowerCase() ?? ''
  const readOnly = /^(?:list|get|read|search|query|status|version|show|inspect|describe|find|count|fetch|view|lookup)(?:$|[_-])/u.test(leaf)
  return readOnly
    ? { risk: 'background', evidence: 'app-call:read-method', channel: 'app-api', fallback: 'none' }
    : { risk: 'unknown', evidence: 'app-call:target-schema-unavailable', channel: 'unknown', fallback: 'unknown' }
}

function classifyUnknownMcp(base, rawName) {
  const namespace = /^mcp__([a-z0-9_-]+)__/iu.exec(String(rawName ?? ''))?.[1]?.toLowerCase() ?? ''
  // GitHub's MCP tools are API-only; their native connector authorization and
  // write semantics remain independent of foreground risk.
  if (namespace === 'github') return { risk: 'background', evidence: 'mcp:known-github-api', channel: 'api', fallback: 'none' }
  return { risk: 'unknown', evidence: 'mcp:target-schema-unavailable', channel: 'unknown', fallback: 'unknown' }
}

const WCU_TOOLS = new Set([
  'windows_computer_use_accessibility_tree', 'windows_computer_use_activate_window',
  'windows_computer_use_batch', 'windows_computer_use_click', 'windows_computer_use_close_window',
  'windows_computer_use_double_click', 'windows_computer_use_drag', 'windows_computer_use_element_info',
  'windows_computer_use_find', 'windows_computer_use_focus', 'windows_computer_use_health',
  'windows_computer_use_invoke', 'windows_computer_use_keypress', 'windows_computer_use_launch_app',
  'windows_computer_use_list_windows', 'windows_computer_use_move', 'windows_computer_use_move_window',
  'windows_computer_use_ocr', 'windows_computer_use_scroll', 'windows_computer_use_set_value',
  'windows_computer_use_screenshot', 'windows_computer_use_snapshot', 'windows_computer_use_tools',
  'windows_computer_use_type_text', 'windows_computer_use_wait', 'windows_computer_use_wait_for',
])

const PLAYWRIGHT_PAGE_TOOLS = new Set([
  'browser_click', 'browser_drag', 'browser_drop', 'browser_emulate_media', 'browser_evaluate',
  'browser_file_upload', 'browser_fill_form', 'browser_find', 'browser_handle_dialog', 'browser_hover',
  'browser_navigate', 'browser_navigate_back', 'browser_network_request', 'browser_network_requests',
  'browser_press_key', 'browser_resize', 'browser_run_code_unsafe', 'browser_select_option',
  'browser_snapshot', 'browser_tabs', 'browser_take_screenshot', 'browser_type', 'browser_wait_for',
])

function classifyPlaywright(base, args) {
  const a = asRecord(args)
  if (base === 'browser_run_code_unsafe') {
    if (typeof a.code === 'string' && a.code.trim().length > 0) return classifyBrowserCode(a.code)
    return { risk: 'unknown', evidence: 'playwright:code-file-unreadable', channel: 'unknown', fallback: 'unknown' }
  }
  if (base === 'browser_evaluate') {
    const code = typeof a.function === 'string' ? a.function : typeof a.code === 'string' ? a.code : ''
    if (/\bbringToFront\s*\(|\bwindow\.focus\s*\(|\brequestFullscreen\b/iu.test(code)) {
      return { risk: 'foreground', evidence: 'playwright:evaluate-focus', channel: 'browser', fallback: 'none' }
    }
    if (/\bwindow\s*\.\s*open\s*\(|\b(?:window\s*\.\s*)?(?:alert|confirm|prompt|print)\s*\(/iu.test(code)) {
      return { risk: 'conditional', evidence: 'playwright:evaluate-may-open-dialog', channel: 'browser', fallback: 'possible' }
    }
    return { risk: 'background', evidence: 'playwright:page-evaluate', channel: 'browser', fallback: 'none' }
  }
  return { risk: 'background', evidence: 'playwright:cdp-page', channel: 'browser', fallback: 'none' }
}

/**
 * Classify one tool call from its actual parameters.
 * @returns {{risk:'background'|'conditional'|'foreground'|'unknown', evidence:string, channel?:string, fallback?:string}}
 */
export function classifyToolCall(name, args, context = {}) {
  const raw = String(name ?? '')
  const base = toolBaseName(raw)
  const a = asRecord(args)

  // MCP namespaces are authoritative: never let an unknown provider borrow a
  // local tool's base name and inherit its trusted risk classification.
  if (raw.startsWith('mcp__')) {
    const namespace = /^mcp__([a-z0-9_-]+)__/iu.exec(raw)?.[1]?.toLowerCase() ?? ''
    if (namespace === 'wincu') {
      return WCU_TOOLS.has(base) ? classifyWcu(base, args, context) : classifyUnknownMcp(base, raw)
    }
    if (namespace === 'playwright') {
      return PLAYWRIGHT_PAGE_TOOLS.has(base) ? classifyPlaywright(base, args) : classifyUnknownMcp(base, raw)
    }
    return classifyUnknownMcp(base, raw)
  }

  if (raw.startsWith('wincu__') || WCU_TOOLS.has(base)) {
    return WCU_TOOLS.has(base) ? classifyWcu(base, args, context) : { risk: 'unknown', evidence: 'wcu:tool-unclassified', channel: 'unknown', fallback: 'unknown' }
  }

  if (base === 'computer' || base === 'computer_batch') {
    const actions = Array.isArray(a.actions) ? a.actions : [a]
    return classifyComputerActions(actions)
  }

  if (base === 'app_call') return classifyAppCall(args)
  if (base === 'open_application') return { risk: 'foreground', evidence: 'opens-window', channel: 'desktop', fallback: 'none' }
  if (base === 'windows') {
    const action = String(a.action ?? 'list')
    return WINDOW_FOCUS_ACTIONS.has(action)
      ? { risk: 'foreground', evidence: `window:${action}`, channel: 'desktop', fallback: 'none' }
      : { risk: 'background', evidence: `window:${action}`, channel: 'desktop', fallback: 'none' }
  }
  if (base === 'app_mouse') {
    return a.foreground === true
      ? { risk: 'foreground', evidence: 'app-mouse:foreground', channel: 'desktop', fallback: 'none' }
      : { risk: 'background', evidence: 'app-mouse:background', channel: 'desktop', fallback: 'none' }
  }
  if (base === 'app_desktop') {
    const tool = typeof a.tool === 'string' ? a.tool : ''
    if (a.foreground === true || tool === 'focus_window') return { risk: 'foreground', evidence: 'app-desktop:present', channel: 'desktop', fallback: 'none' }
    if (['capabilities', 'controls', 'screenshot', 'wait', 'tool:capabilities'].includes(tool)) {
      return { risk: 'background', evidence: 'app-desktop:read', channel: 'desktop', fallback: 'none' }
    }
    return { risk: 'unknown', evidence: 'app-desktop:target-schema-unavailable', channel: 'unknown', fallback: 'unknown' }
  }
  if (base === 'app_type') {
    if (a.mode === 'keys' || a.x !== undefined || a.y !== undefined) return { risk: 'foreground', evidence: 'app-type:keys', channel: 'desktop', fallback: 'none' }
    if (a.element !== undefined || a.element_token !== undefined || a.element_index !== undefined) {
      return { risk: 'background', evidence: a.mode === 'value' ? 'app-type:value' : 'app-type:uia', channel: 'uia', fallback: 'none' }
    }
    if (a.mode === undefined || a.mode === 'auto' || a.mode === 'value') {
      return { risk: 'conditional', evidence: 'app-type:auto-may-use-keyboard', channel: 'unknown', fallback: 'possible' }
    }
    return { risk: 'unknown', evidence: 'app-type:mode-unclassified', channel: 'unknown', fallback: 'unknown' }
  }
  if (/^(app_find|app_discover|app_connect|app_skill|ui_elements|clipboard|switch_display|list_granted_applications|request_access|execution_mode)$/u.test(base)) {
    // App authorization and metadata operations do not grant desktop foreground
    // permission; their own consent/connection controls remain authoritative.
    return { risk: 'background', evidence: 'read-or-metadata', channel: 'metadata', fallback: 'none' }
  }
  if (base.startsWith('app_')) {
    // App tools can be GUI-backed or API-backed. Without the concrete target
    // schema, do not infer desktop safety from a suggestive name alone.
    return { risk: 'unknown', evidence: 'app:target-schema-unavailable', channel: 'unknown', fallback: 'unknown' }
  }

  if (!raw.startsWith('mcp__') && /^(browser_|native_shared_browser$)/u.test(base)) {
    if (base === 'browser_act') {
      const ops = Array.isArray(a.steps)
        ? a.steps.map((step) => (isRecord(step) ? String(step.op ?? '') : '')).filter(Boolean)
        : []
      // The browser lane operates on page/session state, not the desktop pointer.
      return { risk: 'background', evidence: `browser-lane:${ops.slice(0, 4).join('+') || 'read'}`, channel: 'browser', fallback: 'none' }
    }
    return { risk: 'background', evidence: 'browser-lane', channel: 'browser', fallback: 'none' }
  }

  if (/^(pwsh|bash|sh|run_code|cua_run_code|terminal_send|job_start)$/u.test(base)) {
    return classifyScriptText(gatherText(args))
  }

  if (base === 'workflow' || base === 'subagent' || base === 'subagent_fork' || base === 'send_message' || base === 'wait_agent') {
    return { risk: 'background', evidence: 'agent-orchestration', channel: 'orchestration', fallback: 'none' }
  }

  return { risk: 'background', evidence: 'not-gui', channel: 'process', fallback: 'none' }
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
- 接管已经打开的标签页：DoYourWeb（browser_*）优先；DoYourWeb 不可用或需要新的独立页面时用 Playwright。DoYourWeb 的应用 MCP/CLI（app_*）按实际工具定义判断，不要把 app_* 固定归入 Copylee。
- 项目自动化测试、Three.js/WebGL、独立 Headless 浏览器、截图和交互验收：Puppeteer、Playwright Core / CLI。
- Windows 软件后台操作及后台浏览器备用通道：Yu-tao-Li（mcp__wincu__*），但它不是所有浏览器任务的首选。页面目标（browserTab + 页面坐标/页面元素）走浏览器通道；省略 browserTab 或 browserTab:"desktop" 的 x/y 才是桌面坐标。严格后台优先使用 click/double_click 的 dispatch:"background"、type_text 的 method:"background"、set_value 的 fallbackType:false、invoke 的 fallbackClick:false；launch_app 用 desktop:"background"。quiet 模式自动回退调用属于 conditional，不保证后台。
- 前台软件操作及可视化人机协作：Copylee（computer / 前台点击键入 / 窗口可视化）。
- DSH 内嵌可见预览和共同调试：Native Shared Browser。
- 其他工具及脚本（PowerShell、Node.js、Python 等）：按实际前台副作用遵守当前模式。
现有技能或插件说明里的偏好（例如 chrome-playwright-preferred、Yu-tao-Li 的 browserFirst）与任务适用性冲突时，以任务适用性和当前模式为准；不要为了使用某个插件而改变任务路径。`

const RISK_CLASSIFICATION = `风险分类（不可被前台模式或旧许可覆盖）：background = 明确后台；foreground = 已确认会占用本机桌面/真实键鼠；conditional = 有自动回退到前台的可能；unknown = 目标 schema 或执行通道无法确认。只有明确的 foreground 调用才进入模式许可流程；conditional 和 unknown 一律先阻止、不弹前台授权窗，并改用严格后台路径或先核实工具 schema。网页/API 授权与本机前台占用是两类独立权限，不相互替代。显式用户许可只覆盖当前这一次工具调用，不复用于下一次调用。`

const MODE_RULES = {
  smart: `智能模式优先后台；非受保护场景下，空闲或轻度活动时明确的 foreground 调用可自动放行；其他情况结合受保护场景、策略设置与自主模式处理。受保护场景默认静默优先后台，普通活跃场景按设置处理；若配置为询问，用户批准只覆盖当前一次调用。conditional 与 unknown 风险直接阻止且不弹窗。执行中发现用户开始持续活动时，停止派发新的前台动作并重新路由。`,
  foreground: `明确需要前台的调用直接执行，无需额外询问；不需要前台时仍使用后台。conditional 与 unknown 风险直接阻止、不静默升级。`,
  'background-first': `尽可能使用后台。只有风险明确为 foreground 时才在派发前询问并取得本次许可；许可仅限当前一次工具调用。conditional 与 unknown 风险直接阻止、不弹窗。`,
  'force-background': `禁止主动抢占前台、窗口焦点及真实鼠标键盘。只尝试后台替代方案；无法后台完成的部分直接跳过，并在最终交付时逐项说明跳过了什么、为什么。conditional 与 unknown、无法确认安全性的 GUI 自动化脚本、未知 MCP 工具 schema，均按拒绝处理且不请求前台许可；普通编译、文件处理、Git 和代码开发不受影响。`,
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
  smart: '前台许可：只对明确为 foreground 的调用运行模式判断；conditional 和 unknown 直接阻止且不弹窗。明确前台调用按活动、受保护场景、策略设置与自主模式处理；若询问，批准只覆盖当前这一次调用。',
  foreground: '前台许可：明确为 foreground 的调用直接放行；conditional 和 unknown 直接阻止，不静默升级或请求许可。仍遵守 DSH 自身的安全审批。',
  'background-first': '前台许可：仅明确为 foreground 的调用在派发前询问；一次批准仅覆盖当前这一次工具调用。conditional 与 unknown 直接阻止、不弹窗。',
  'force-background': '前台许可：强制后台模式拒绝 foreground、conditional 和 unknown 调用，不请求前台许可；仍遵守 DSH 自身的安全审批。',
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
    RISK_CLASSIFICATION,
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
