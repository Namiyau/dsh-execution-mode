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

  function clean() {
    const cutoff = now() - retentionDays * 86400000
    const next = decisions.filter((entry) => (entry.at ?? 0) >= cutoff)
    if (next.length !== decisions.length) {
      decisions = next.slice(-limit)
      persist()
    }
  }

  function save() {
    decisions = decisions.slice(-limit)
    blockers = blockers.slice(-limit)
    persist()
  }

  return {
    load(snapshot = {}) {
      decisions = Array.isArray(snapshot.decisions) ? snapshot.decisions.slice(-limit) : []
      blockers = Array.isArray(snapshot.blockers) ? snapshot.blockers.slice(-limit) : []
      clean()
    },
    record(input = {}) {
      clean()
      const entry = {
        id: text(input.id) || randomUUID(),
        at: Number.isFinite(input.at) ? input.at : now(),
        taskId: text(input.taskId),
        sessionId: text(input.sessionId),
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
      const previous = decisions.find((item) => item.id === entry.id)
      decisions = previous ? decisions.map((item) => item.id === entry.id ? entry : item) : [...decisions, entry]
      save()
      return { ...entry }
    },
    update(id, patch = {}) {
      const found = decisions.find((entry) => entry.id === id)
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
      const blocker = {
        id: text(input.id) || randomUUID(),
        at: Number.isFinite(input.at) ? input.at : now(),
        taskId: text(input.taskId),
        sessionId: text(input.sessionId),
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
    resolveBlocker(id, status = 'resolved', note = '') {
      const found = blockers.find((entry) => entry.id === id)
      if (!found) return null
      const next = { ...found, status: ['open', 'resolved', 'deferred'].includes(status) ? status : 'resolved', alternative: text(note, found.alternative) }
      blockers = blockers.map((entry) => entry.id === id ? next : entry)
      save()
      return { ...next }
    },
    list({ taskId, sessionId, state, limit = 100 } = {}) {
      clean()
      return decisions
        .filter((entry) => !taskId || entry.taskId === taskId)
        .filter((entry) => !sessionId || entry.sessionId === sessionId)
        .filter((entry) => !state || entry.status === state)
        .slice(-Math.max(1, Math.min(200, Math.round(limit))))
        .map((entry) => ({ ...entry }))
    },
    blockers({ taskId, openOnly = false } = {}) {
      return blockers
        .filter((entry) => !taskId || entry.taskId === taskId)
        .filter((entry) => !openOnly || entry.status === 'open')
        .map((entry) => ({ ...entry }))
    },
    report({ taskId, sessionId } = {}) {
      const entries = this.list({ taskId, sessionId })
      const open = this.blockers({ taskId, openOnly: true })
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
    clear() {
      decisions = []
      blockers = []
      save()
    },
  }
}
