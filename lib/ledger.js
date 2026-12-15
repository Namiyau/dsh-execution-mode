/**
 * Host-managed decision ledger. Persisted through the plugin store so context
 * compaction cannot erase important decisions, assumptions and blockers.
 */

import { randomUUID } from 'node:crypto'
import { normalizeDecisionSource, normalizeDecisionState } from './policy.js'

const MAX_TEXT = 600

function text(value, fallback = '') {
  return typeof value === 'string' ? value.replace(/\s+/gu, ' ').trim().slice(0, MAX_TEXT) : fallback
}

function list(value, limit = 20) {
  return Array.isArray(value) ? value.map((item) => text(item)).filter(Boolean).slice(0, limit) : []
}

export function createDecisionLedger({ limit = 200, retentionDays = 30, now = () => Date.now(), persist = () => {} } = {}) {
  let decisions = []
  let blockers = []
  let maxDecisions = limit
  let maxBlockers = limit
  let retention = retentionDays

  function clean() {
    const cutoff = now() - retention * 86400000
    const next = decisions.filter((entry) => (entry.at ?? 0) >= cutoff)
    const nextBlockers = blockers.filter((entry) => (entry.at ?? 0) >= cutoff)
    if (next.length !== decisions.length) {
      decisions = next.slice(-maxDecisions)
      persist()
    }
    if (nextBlockers.length !== blockers.length) {
      blockers = nextBlockers.slice(-maxBlockers)
      persist()
    }
  }

  function save() {
    decisions = decisions.slice(-maxDecisions)
    blockers = blockers.slice(-maxBlockers)
    persist()
  }

  const inScope = (entry, scope) => {
    if (!scope) return true
    if (scope.taskId && entry.taskId !== scope.taskId) return false
    if (scope.sessionId && entry.sessionId !== scope.sessionId) return false
    if (scope.rootId && entry.rootId !== scope.rootId) return false
    return true
  }

  const requiredScope = (scope) => typeof scope?.taskId === 'string' && scope.taskId.length > 0

  return {
    load(snapshot = {}) {
      decisions = Array.isArray(snapshot.decisions) ? snapshot.decisions.slice(-maxDecisions) : []
      blockers = Array.isArray(snapshot.blockers) ? snapshot.blockers.slice(-maxBlockers) : []
      clean()
    },
    record(input = {}) {
      if (!requiredScope(input)) return null
      clean()
      const entry = {
        id: randomUUID(),
        at: Number.isFinite(input.at) ? input.at : now(),
        taskId: text(input.taskId),
        sessionId: text(input.sessionId),
        rootId: text(input.rootId),
        agentId: text(input.agentId),
        question: text(input.question),
        options: list(input.options),
        choice: text(input.choice),
        recommended: input.recommended === true,
        source: normalizeDecisionSource(input.source, 'agent'),
        basis: text(input.basis),
        assumptions: list(input.assumptions),
        risk: text(input.risk),
        reversible: input.reversible !== false,
        status: normalizeDecisionState(input.status, 'decided'),
        verification: text(input.verification, 'unverified'),
        result: text(input.result),
        supersedes: text(input.supersedes),
        revision: text(input.revision),
      }
      decisions = [...decisions, entry]
      save()
      return { ...entry }
    },
    update(id, patch = {}, scope = null) {
      const found = decisions.find((entry) => entry.id === id && inScope(entry, scope))
      if (!found) return null
      const next = { ...found }
      if (patch.status !== undefined) next.status = normalizeDecisionState(patch.status, found.status)
      for (const key of ['basis', 'verification', 'result', 'risk', 'assumptions', 'choice']) {
        if (patch[key] !== undefined) next[key] = key === 'assumptions' ? list(patch[key]) : text(patch[key], found[key])
      }
      if (patch.supersedes !== undefined) next.supersedes = text(patch.supersedes)
      decisions = decisions.map((entry) => entry.id === id ? next : entry)
      save()
      return { ...next }
    },
    addBlocker(input = {}) {
      if (!requiredScope(input)) return null
      const blocker = {
        id: randomUUID(),
        at: Number.isFinite(input.at) ? input.at : now(),
        taskId: text(input.taskId),
        sessionId: text(input.sessionId),
        rootId: text(input.rootId),
        reason: text(input.reason),
        kind: text(input.kind, 'unknown'),
        status: ['open', 'resolved', 'deferred'].includes(input.status) ? input.status : 'open',
        alternative: text(input.alternative),
        needsUser: input.needsUser === true,
      }
      blockers = [...blockers, blocker]
      save()
      return { ...blocker }
    },
    resolveBlocker(id, status = 'resolved', note = '', scope = null) {
      const found = blockers.find((entry) => entry.id === id && inScope(entry, scope))
      if (!found) return null
      const next = { ...found, status: ['open', 'resolved', 'deferred'].includes(status) ? status : 'resolved', alternative: text(note, found.alternative) }
      blockers = blockers.map((entry) => entry.id === id ? next : entry)
      save()
      return { ...next }
    },
    list({ taskId, sessionId, rootId, state, limit = 100 } = {}) {
      clean()
      return decisions
        .filter((entry) => !taskId || entry.taskId === taskId)
        .filter((entry) => !sessionId || entry.sessionId === sessionId)
        .filter((entry) => !rootId || entry.rootId === rootId)
        .filter((entry) => !state || entry.status === state)
        .slice(-Math.max(1, Math.min(200, Math.round(limit))))
        .map((entry) => ({ ...entry }))
    },
    blockers({ taskId, sessionId, rootId, openOnly = false } = {}) {
      return blockers
        .filter((entry) => !taskId || entry.taskId === taskId)
        .filter((entry) => !sessionId || entry.sessionId === sessionId)
        .filter((entry) => !rootId || entry.rootId === rootId)
        .filter((entry) => !openOnly || entry.status === 'open')
        .map((entry) => ({ ...entry }))
    },
    report(scope = {}) {
      const entries = this.list(scope)
      const open = this.blockers({ ...scope, openOnly: true })
      return {
        decisions: entries,
        blockers: open,
        implemented: entries.filter((entry) => ['implemented', 'verified'].includes(entry.status)).map((entry) => entry.id),
        unverified: entries.filter((entry) => entry.status === 'unverified' || entry.verification === 'unverified').map((entry) => entry.id),
        agentDecisions: entries.filter((entry) => entry.source === 'agent').length,
        userDecisions: entries.filter((entry) => entry.source === 'user').length,
      }
    },
    snapshot() {
      clean()
      return { decisions: decisions.map((entry) => ({ ...entry })), blockers: blockers.map((entry) => ({ ...entry })) }
    },
    clear(scope = null) {
      if (scope && requiredScope(scope)) {
        decisions = decisions.filter((entry) => !inScope(entry, scope))
        blockers = blockers.filter((entry) => !inScope(entry, scope))
      } else {
        decisions = []
        blockers = []
      }
      save()
    },
    configure({ limit: nextLimit, retentionDays: nextRetention } = {}) {
      if (Number.isFinite(nextLimit)) {
        maxDecisions = Math.min(500, Math.max(20, Math.round(nextLimit)))
        maxBlockers = maxDecisions
      }
      if (Number.isFinite(nextRetention)) retention = Math.min(365, Math.max(1, Math.round(nextRetention)))
      save()
    },
  }
}
