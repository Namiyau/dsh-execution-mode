/**
 * v0.3.0 Tool Guidance: one balanced, capability-based catalogue.
 *
 * Strategy settings are reversible. Native guide sections are never cleared
 * here; the unified section only states cross-plugin selection principles.
 */

export const GUIDANCE_MODES = Object.freeze(['native', 'unified', 'concise'])
export const DEFAULT_GUIDANCE_MODE = 'unified'

export function normalizeGuidanceMode(value, fallback = DEFAULT_GUIDANCE_MODE) {
  return GUIDANCE_MODES.includes(value) ? value : fallback
}

const TITLE = '## 工具选择（Execution Mode 全局原则）'
const PRINCIPLES = [
  '根据任务需求、可靠性、可用性、连接状态、效率、资源消耗与当前执行模式选择工具；这里没有固定排行榜，不强制轮换，也不追求调用次数相等。',
  '有合适的文件、API、CLI 或专用接口时，不必使用 GUI。网页操作优先考虑适用的页面级工具，而不是默认使用真实鼠标键盘。',
  '项目开发与 Three.js/WebGL 验收可使用独立浏览器或 Headless 自动化；Windows 软件按实际能力选择 Yu-tao-Li、Copylee 或其他工具；支持组合使用，但连续操作同一窗口或页面时保持工具连续性。',
  '当前工具可靠完成任务时不强行切换；工具失败先验证实际结果，再寻找替代方案，避免重复副作用。各插件原生指南适用于已选定该工具后的具体操作，不代表整个 DSH 的工具优先级。',
  '用户明确指定工具时，在权限允许的范围内尊重用户选择；网页/API 授权与本机前台占用仍是两类独立权限。',
].join('\n')

const CONCISE = [
  TITLE,
  '选择工具看任务、可用性、连接状态与当前模式；有 API/CLI 不用 GUI，网页优先页面工具，Windows 工具按实际能力选择。保持工具连续性，失败先验证再换；用户指定工具时尊重选择。',
].join('\n\n')

/**
 * @param {object} options
 * @param {'native'|'unified'|'concise'} options.mode
 * @param {string} options.catalogue
 * @param {object} [options.registryState] Diagnostics-only registry view.
 */
export function buildGuidance({ mode = DEFAULT_GUIDANCE_MODE, catalogue = '', registryState = null } = {}) {
  const normalized = normalizeGuidanceMode(mode)
  if (normalized === 'native') return ''
  if (normalized === 'concise') return CONCISE
  return [TITLE, PRINCIPLES, catalogue.trim()].filter(Boolean).join('\n\n')
}

const WCU_BROWSER_FIRST = 'Browser-first policy: for web-page tasks, use the browser lane whenever it can handle the requested step; Computer Use is the fallback.'
const WCU_NEUTRAL = 'Tool selection is coordinated by Execution Mode: choose page or desktop routes by task fit and current mode; keep the specific operation rules below.'
const COORDINATABLE_WCU = /^0\.6\./u

/**
 * Selectively coordinate one known global-preference sentence, never an entire
 * native section. Version-gated; unknown versions and other plugins stay native.
 */
export function coordinateNativeGuidance(assembly, { mode = 'unified', wincu = {} } = {}) {
  const normalized = normalizeGuidanceMode(mode)
  const coordinated = []
  if (normalized === 'native' || !assembly || !Array.isArray(assembly.sections)) {
    return { assembly, coordinated }
  }
  const version = typeof wincu.version === 'string' ? wincu.version : ''
  if (!COORDINATABLE_WCU.test(version) || wincu.browserFirst !== true) {
    return { assembly, coordinated }
  }
  const sections = assembly.sections.map((section) => {
    if (section?.name !== 'mcp:wincu' || typeof section.text !== 'string' || !section.text.includes(WCU_BROWSER_FIRST)) return section
    coordinated.push({ section: 'mcp:wincu', action: 'scope-preference-sentence', version })
    return { ...section, text: section.text.replace(WCU_BROWSER_FIRST, WCU_NEUTRAL) }
  })
  return { assembly: { ...assembly, sections }, coordinated }
}

/** Diagnostics view: statuses and coordination are reported, never secrets. */
export function guidanceDiagnostics({ mode = DEFAULT_GUIDANCE_MODE, registry = null, coordination = [] } = {}) {
  return {
    guidanceMode: normalizeGuidanceMode(mode),
    tools: registry ? registry.list() : [],
    sources: Array.isArray(coordination) ? coordination : [],
  }
}
