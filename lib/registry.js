/**
 * v0.3.0 Tool Registry: a small, read-only capability catalogue.
 *
 * It never invents DSH tools, never installs anything, and never claims a live
 * connection that has not been observed. `observed` is supplied by the caller
 * from the live tool set; `catalog` describes what each tool family can do.
 */

export const TOOL_FAMILIES = Object.freeze([
  {
    id: 'playwright-mcp',
    ids: [/^mcp__playwright__/u],
    zh: 'Playwright MCP / Extension：通过 MCP 连接浏览器页面并操作已有登录态；常规网页操作、快照、新标签页与浏览器自动化。',
    en: 'Playwright MCP / Extension: browser pages and structured actions over MCP, including existing signed-in tabs.',
    availability: 'mcp',
    guidance: 'mcp:playwright',
  },
  {
    id: 'playwright-cli',
    ids: [],
    zh: 'Playwright CLI / Core：开发库、独立浏览器、跨浏览器测试、Headless 与交互验收；不是 DSH 注册工具。',
    en: 'Playwright CLI / Core: project automation and independent headless browsers; not a DSH tool.',
    availability: 'cli-or-library',
    guidance: '',
  },
  {
    id: 'puppeteer',
    ids: [],
    zh: 'Puppeteer：Chromium 自动化、截图与渲染测试；以项目开发库形式使用，不是 DSH 注册工具。',
    en: 'Puppeteer: Chromium automation, screenshots and rendering tests as a project library; not a DSH tool.',
    availability: 'library',
    guidance: '',
  },
  {
    id: 'doyourweb',
    ids: [/^browser_/u, /^app_(find|discover|connect|call)$/u],
    zh: 'DoYourWeb：操作已授权浏览器标签，支持 WebMCP 与应用 MCP/CLI；适合已有标签页和登录状态。',
    en: 'DoYourWeb: authorized browser tabs, WebMCP and app MCP/CLI for existing signed-in pages.',
    availability: 'plugin-tools',
    guidance: 'browser-context',
  },
  {
    id: 'wincu',
    ids: [/^mcp__wincu__windows_computer_use_/u, /^wincu__windows_computer_use_/u],
    zh: 'Yu-tao-Li：Windows UIA、后台窗口消息、隐藏桌面、虚拟机/远程 Windows，以及浏览器与真实桌面操作。',
    en: 'Yu-tao-Li: Windows UIA, background messages, hidden desktop, VM/remote Windows and browser lanes.',
    availability: 'mcp',
    guidance: 'mcp:wincu',
  },
  {
    id: 'copylee',
    ids: [/^(computer|computer_batch|app_type|app_mouse|app_desktop|open_application|windows|ui_elements|clipboard|request_access)$/u],
    zh: 'Copylee：Windows UIA、后台桌面、真实键鼠、可视化交互与人机协作；需按实际 workMode 区分通道。',
    en: 'Copylee: Windows UIA, background desktop, real input and visual collaboration; route depends on workMode.',
    availability: 'plugin-tools',
    guidance: 'computer-use:guide',
  },
  {
    id: 'native-shared-browser',
    ids: [/^native_shared_browser$/u],
    zh: 'Native Shared Browser：DSH 内嵌浏览器中实时预览、共同调试；需先 open，仅 Desktop。',
    en: 'Native Shared Browser: live preview and shared debugging in DSH; requires open and Desktop.',
    availability: 'plugin-tools',
    guidance: '',
  },
  {
    id: 'native-tools',
    ids: [/^(pwsh|bash|read|write|edit|glob|grep|web_fetch|web_search|subagent|workflow|schedule_)/u],
    zh: '原生工具与脚本：文件、代码、API、数据处理、编译、网络操作等；优先于任何 GUI 操作。',
    en: 'Native tools and scripts: files, code, APIs, data, builds and network work; prefer them over GUI.',
    availability: 'host-tools',
    guidance: '',
  },
])

const STATUS = new Set(['available', 'installed-disabled', 'enabled-unconnected', 'lazy', 'cli-or-library', 'unknown'])

function normalizeStatus(value) {
  return STATUS.has(value) ? value : 'unknown'
}

/**
 * @param {object} options
 * @param {Iterable<string>} options.toolNames Names visible to this Agent.
 * @param {Record<string, string>} [options.statuses] Explicitly observed status overrides.
 */
export function createToolRegistry({ toolNames = [], statuses = {} } = {}) {
  const names = [...new Set([...toolNames].filter((name) => typeof name === 'string'))]
  return {
    list() {
      return TOOL_FAMILIES.map((family) => {
        const matched = family.ids.length === 0 ? [] : names.filter((name) => family.ids.some((re) => re.test(name)))
        const observed = matched.length > 0
        return {
          id: family.id,
          zh: family.zh,
          en: family.en,
          availability: family.availability,
          guidance: family.guidance,
          status: normalizeStatus(statuses[family.id] ?? (observed ? 'available' : family.availability)),
          toolCount: matched.length,
          tools: matched.slice(0, 12),
        }
      })
    },
    summary({ locale = 'zh', compact = false } = {}) {
      const lines = this.list()
        .filter((entry) => entry.status === 'available' || entry.status === 'lazy')
        .map((entry) => {
          const text = locale === 'en' ? entry.en : entry.zh
          return compact ? text.split(/[：:]/u).slice(-1)[0].trim() : text
        })
      return lines.join('\n')
    },
  }
}
