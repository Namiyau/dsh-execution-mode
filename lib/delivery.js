/**
 * Delivery report builder based on ledger facts, not memory or invented counts.
 */

function lines(items, fallback) {
  const rows = Array.isArray(items) ? items.filter(Boolean).map((item) => `- ${item}`) : []
  return rows.length > 0 ? rows.join('\n') : fallback
}

/**
 * @param {object} input
 * @param {object} input.ledger Ledger report snapshot.
 * @param {string[]} [input.deliverables] Actual paths/artifacts.
 * @param {string[]} [input.verified] Checks that really passed.
 * @param {string[]} [input.simulated] Simulated checks.
 * @param {string[]} [input.unverified] Checks not performed.
 * @param {string[]} [input.assumptions] Assumptions made by the agent.
 */
export function buildDeliveryReport(input = {}) {
  const ledger = input.ledger && typeof input.ledger === 'object' ? input.ledger : {}
  const decisions = Array.isArray(ledger.decisions) ? ledger.decisions : []
  const blockers = Array.isArray(ledger.blockers) ? ledger.blockers : []
  const important = decisions.filter((entry) => entry && (entry.choice || entry.risk || entry.assumptions?.length)).slice(-12)
  return [
    '## 完成情况',
    lines(input.deliverables, '- 尚未登记实际交付物。'),
    '',
    '## 重要自主决策',
    lines(important.map((entry) => {
      const source = entry.source === 'user' ? '用户决定' : entry.source === 'native-tool' ? '原生工具结果' : 'Agent 自主决策'
      const status = entry.status ?? 'decided'
      return `${entry.question || entry.id} → ${entry.choice || '未记录选择'}（${source}，${status}${entry.verification ? `，${entry.verification}` : ''}）`
    }), '- 没有需要说明的重要决策。'),
    '',
    '## 自动修复与调整',
    lines(decisions.filter((entry) => entry && /修复|错误|调整|回退/iu.test(`${entry.question} ${entry.choice} ${entry.result}`)).map((entry) => `${entry.question} → ${entry.result || entry.choice}`), '- 没有登记重要修复。'),
    '',
    '## 合理假设',
    lines(input.assumptions ?? decisions.flatMap((entry) => entry?.assumptions ?? []), '- 没有需要说明的假设。'),
    '',
    '## 未完成事项及阻塞',
    lines(blockers.map((entry) => `${entry.reason || entry.id}（${entry.status}${entry.needsUser ? '；需要用户介入' : ''}）`), '- 无未解决阻塞。'),
    '',
    '## 验证结果',
    `- 实际验证通过：${lines(input.verified, '无').replace(/^- /gu, '').replace(/\n/gu, '；')}`,
    `- 模拟验证通过：${lines(input.simulated, '无').replace(/^- /gu, '').replace(/\n/gu, '；')}`,
    `- 尚未验证：${lines(input.unverified, '无').replace(/^- /gu, '').replace(/\n/gu, '；')}`,
  ].join('\n')
}
