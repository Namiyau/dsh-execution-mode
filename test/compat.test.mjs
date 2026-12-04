/**
 * Runtime-compatibility guard for the `engines.dsh` range.
 *
 * DSH evaluates a plugin's `engines.dsh` with
 * `semver.satisfies(runtimeVersion, range, { includePrerelease: true })`
 * (see @deepseek-ai/dsh-app-boot `unmetRequirements`). The range must accept
 * both the stable 0.2.2 line and the 0.2.3 development line.
 *
 * `semver` is not a runtime dependency of this plugin, so the range check is
 * skipped when it cannot be resolved; the manifest assertion always runs.
 */
import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { fileURLToPath } from 'node:url'

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)))
const manifest = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'))

let semver
try {
  semver = (await import('semver')).default
} catch {
  semver = undefined
}

test('engines.dsh accepts the stable 0.2.2 line and the 0.2.3 development line', (t) => {
  assert.equal(manifest.engines?.dsh, '>=0.2.2-rc.5 <0.3.0')
  if (semver === undefined) {
    // `semver` is not a dependency of this plugin; the range semantics are
    // verified against DSH's own semver in TEST-REPORT.md.
    t.skip('semver is not installed here; range semantics verified in TEST-REPORT.md')
    return
  }
  const accepts = (version) => semver.satisfies(version, manifest.engines.dsh, { includePrerelease: true })
  assert.equal(accepts('0.2.2-rc.5'), true, 'stable 0.2.2-rc.5 must be accepted')
  assert.equal(accepts('0.2.2'), true, '0.2.2 final must be accepted')
  assert.equal(accepts('0.2.3-alpha.2'), true, '0.2.3-alpha.2 must be accepted')
  assert.equal(accepts('0.2.3-alpha.3'), true)
  assert.equal(accepts('0.3.0'), false, '0.3.0 is a breaking line')
  assert.equal(accepts('0.2.1-rc.5'), false, 'older lines stay excluded')
})

test('the manifest keeps the client plugin wiring DSH 0.2.2 and 0.2.3 both read', () => {
  assert.equal(manifest.dsh?.bundle?.patch, './cordis.patch.yml')
  assert.equal(manifest.dsh?.client?.platform, 'web')
  assert.deepEqual(manifest.dsh?.client?.inject, [
    '@deepseek-ai/dsh-client-locale',
    '@deepseek-ai/dsh-client-ui-conversation',
    '@deepseek-ai/dsh-client-ui-settings',
  ])
  assert.equal(manifest.exports['./client'], './client.js')
})
