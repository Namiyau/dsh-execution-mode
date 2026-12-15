/**
 * Deterministic, dependency-free decision helpers for autonomy mode.
 * No LLM, no extra agent, no implicit user approval.
 */

import { createHash } from 'node:crypto'

const USER_BLOCK = /(密码|验证码|登录|口令|密钥|付款|支付|购买|订阅|费用|公开发布|对外承诺|不可逆|永久删除|清除全部|授权|权限|审批|本人|请你亲自|先讨论|等我确认|等待确认|暂不实施|由我决定|wait for me|password|otp|verification code|sign in|approve|approval|permission|purchase|payment|irreversible)/iu
const REQUIREMENT = /(核心需求|最终目标|交付范围|必须保留|不能改|需求不明确|到底要|用户要求|scope|requirement)/iu
const PLAN_REVIEW = /(计划审阅|方案评审|确认计划|批准计划|plan review|plan-review)/iu
const TECHNICAL = /(sqlite|json|yaml|文件名|目录|依赖|库|压缩|zip|测试|修复|重构|样式|配色|实现|方案|兼容|路径|工具|框架|命名|类型|格式|编码|缓存|数据库|接口|部署|构建)/iu

export function classifyQuestion(question, settings = {}) {
  const text = String(question ?? '')
  if (!text.trim()) return { category: 'unknown', autoEligible: false, reason: 'empty-question' }
  if (USER_BLOCK.test(text)) return { category: 'user-required', autoEligible: false, reason: 'security-or-explicit-wait' }
  if (PLAN_REVIEW.test(text)) return { category: 'plan-review', autoEligible: false, reason: 'plan-review-is-not-ordinary' }
  if (REQUIREMENT.test(text)) return { category: 'requirement', autoEligible: settings.assumeForNonCritical === true, reason: 'core-requirement' }
  if (TECHNICAL.test(text)) return { category: 'ordinary', autoEligible: true, reason: 'ordinary-technical-choice' }
  return { category: 'ordinary', autoEligible: settings.autoOrdinaryDecisions !== false, reason: 'default-ordinary' }
}

const LOW_RISK = /(复用|现有|成熟|简单|轻量|回退|可逆|无副作用|low|simple|existing|reversible)/iu
const HIGH_RISK = /(重写|删除|升级全部|全局|强制|付费|危险|破坏|irreversible|dangerous)/iu

/** Only machine-readable recommendation fields count; wording alone never does. */
export function chooseOption(options = [], reason = '') {
  const list = Array.isArray(options) ? options.filter((option) => option && typeof option === 'object') : []
  if (list.length === 0) return { choice: null, recommended: false, reason: 'no-options' }
  const explicit = list.find((option) => option.recommended === true || option.default === true)
  if (explicit) {
    const label = String(explicit.label ?? explicit.value ?? '')
    if (HIGH_RISK.test(label) && !/推荐|recommended/iu.test(reason)) {
      return { choice: explicit, recommended: true, reason: 'recommended-but-high-risk-needs-review', rejected: true }
    }
    return { choice: explicit, recommended: true, reason: 'explicit-recommended-field' }
  }
  const safe = list.filter((option) => !HIGH_RISK.test(String(option.label ?? option.value ?? '')))
  const pool = safe.length > 0 ? safe : list
  const preferred = pool.find((option) => LOW_RISK.test(String(option.label ?? option.value ?? '')))
  return {
    choice: preferred ?? pool[0],
    recommended: false,
    reason: preferred ? 'selected-low-risk-option' : 'selected-first-safe-option',
  }
}

export function classifyError(error) {
  const text = String(error?.message ?? error ?? '')
  if (/权限|permission|denied|forbidden|unauthorized|401|403/iu.test(text)) return { kind: 'permission', retryable: false, needsUser: true }
  if (/密码|验证码|登录|password|otp|mfa|verification\s*code|sign\s*in/iu.test(text)) return { kind: 'user-required', retryable: false, needsUser: true }
  if (/需求|需求不明确|requirement|missing input/iu.test(text)) return { kind: 'requirement', retryable: false, needsUser: true }
  if (/超时|timeout|temporar|429|503|network|econnreset/iu.test(text)) return { kind: 'transient', retryable: true, needsUser: false }
  if (/不存在|not found|unsupported|不支持|incompatible/iu.test(text)) return { kind: 'environment', retryable: false, needsUser: false }
  if (/语法|compile|test failed|assertion|build failed/iu.test(text)) return { kind: 'recoverable', retryable: true, needsUser: false }
  return { kind: 'unknown', retryable: true, needsUser: false }
}

/** Opaque, scoped failure signature. Raw arguments and error text never persist. */
export function failureSignature(name, args, error, scope = '') {
  const redact = (value) => String(value)
    .replace(/(token|password|secret|authorization|api[_-]?key|otp|verification[_-]?code)["']?\s*[:=]\s*["']?[^"'\s,;}]+/giu, '$1=[redacted]')
    .replace(/\b[A-Za-z0-9_-]{28,}\b/gu, '[redacted]')
    .replace(/\b\d{4,}\b/gu, '[redacted]')
  const safeArgs = redact(JSON.stringify(args ?? {})).slice(0, 240)
  const message = redact(String(error?.message ?? error ?? '')).replace(/\s+/gu, ' ').slice(0, 120)
  const source = `${scope}|${String(name ?? '')}|${safeArgs}|${message}`
  return createHash('sha256').update(source).digest('hex').slice(0, 16)
}

/** One tracker per task; limit changes take effect on the next call. */
export function createNoProgressTracker(limit = 3) {
  let currentLimit = Math.max(1, Math.round(limit))
  const counts = new Map()
  return {
    note(signature, evidence = false) {
      if (evidence) counts.clear()
      const next = (counts.get(signature) ?? 0) + 1
      counts.set(signature, next)
      return { count: next, limit: currentLimit, exceeded: next >= currentLimit }
    },
    reset(signature) {
      counts.delete(signature)
    },
    progress(signature) {
      if (signature) counts.delete(signature)
      else counts.clear()
    },
    setLimit(value) {
      if (Number.isFinite(value)) currentLimit = Math.max(1, Math.min(10, Math.round(value)))
      return currentLimit
    },
    clear() { counts.clear() },
    snapshot() {
      return { limit: currentLimit, entries: [...counts.entries()].map(([signature, count]) => ({ signature, count })) }
    },
  }
}

/** Task-scoped tracker registry avoids cross-session interference. */
export function createTrackerRegistry(getLimit) {
  const trackers = new Map()
  return {
    for(taskId) {
      if (!taskersHave(taskId)) return null
      if (!trackers.has(taskId)) trackers.set(taskId, createNoProgressTracker(getLimit()))
      return trackers.get(taskId)
    },
    drop(taskId) { trackers.delete(taskId) },
    clear() { trackers.clear() },
    refresh(limit) { for (const tracker of trackers.values()) tracker.setLimit(limit) },
    snapshot() {
      return [...trackers.entries()].map(([taskId, tracker]) => ({ taskId, ...tracker.snapshot() }))
    },
  }
}

function taskersHave(taskId) {
  return typeof taskId === 'string' && taskId.length > 0
}
