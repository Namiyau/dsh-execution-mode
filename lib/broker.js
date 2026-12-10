/**
 * v0.3.0 Foreground Broker facade.
 *
 * Host owns the actual mutex, leases, revision and task-denial state. This
 * module makes those rules explicit and keeps a bounded record of permission
 * sources. It does not grant itself, and it cannot promise control over plugin
 * internals that have no supported external hook.
 */

export const GRANT_KINDS = Object.freeze(['auto', 'explicit-once', 'task', 'none'])

export function createBroker({ now = () => Date.now(), leaseMs = 120000 } = {}) {
  /** taskId -> { rootId, mode, tools, expiresAt, revision } */
  const taskGrants = new Map()
  /** rootId -> taskId */
  const taskByRoot = new Map()
  const records = []

  function clean() {
    const t = now()
    for (const [id, grant] of taskGrants) {
      if (grant.expiresAt <= t) {
        taskGrants.delete(id)
        if (taskByRoot.get(grant.rootId) === id) taskByRoot.delete(grant.rootId)
      }
    }
  }

  function record(entry) {
    records.unshift({ at: now(), ...entry })
    if (records.length > 100) records.length = 100
  }

  return {
    grantTask({ taskId, rootId, mode, tools = [], revision = '' } = {}) {
      clean()
      if (typeof taskId !== 'string' || taskId.length === 0) return null
      if (typeof rootId !== 'string' || rootId.length === 0) return null
      const grant = {
        taskId, rootId, mode, tools: [...new Set(tools.filter((tool) => typeof tool === 'string'))],
        expiresAt: now() + leaseMs, revision,
      }
      const previous = taskByRoot.get(rootId)
      if (previous && previous !== taskId) taskGrants.delete(previous)
      taskGrants.set(taskId, grant)
      taskByRoot.set(rootId, taskId)
      record({ decision: 'grant-task', taskId, mode, tools: grant.tools.length })
      return { ...grant }
    },
    hasTaskGrant({ taskId, rootId, tool, mode, revision } = {}) {
      clean()
      const grant = taskGrants.get(taskId) ?? taskGrants.get(taskByRoot.get(rootId))
      if (!grant) return false
      if (revision && grant.revision !== revision) return false
      if (mode && grant.mode !== mode) return false
      if (tool && grant.tools.length > 0 && !grant.tools.includes(tool)) return false
      return true
    },
    revokeTask(taskId, reason = 'revoked') {
      const grant = taskGrants.get(taskId)
      if (!grant) return false
      taskGrants.delete(taskId)
      if (taskByRoot.get(grant.rootId) === taskId) taskByRoot.delete(grant.rootId)
      record({ decision: 'revoke-task', taskId, reason })
      return true
    },
    revokeRoot(rootId, reason = 'task-ended') {
      const taskId = taskByRoot.get(rootId)
      return taskId ? this.revokeTask(taskId, reason) : false
    },
    decision({ kind, mode, reason, tool = '' }) {
      record({ decision: kind, mode, reason, tool })
      return { kind, mode, reason }
    },
    records() {
      clean()
      return records.slice()
    },
  }
}

export function brokerDiagnostics(broker, extras = {}) {
  return {
    grants: broker.records().slice(0, 20),
    ...extras,
  }
}
