/**
 * Regression guard for the raw tool schemas.
 *
 * DSH compiles `ToolDefinition.parameters` and `output.schema` with its strict
 * JSON-Schema subset. The `required: true` shorthand belongs to `defineTool`'s
 * parameter DSL only; in a raw schema `required` must be an array of property
 * names on the object node. This test walks the registered schemas and rejects
 * the DSL shape that once failed activation with `JsonSchemaError`.
 */

import test from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import os from 'node:os'
import path from 'node:path'

process.env.DSH_HOME = fs.mkdtempSync(path.join(os.tmpdir(), 'dem-schema-'))
process.env.DSH_EXECUTION_MODE_NO_WARM = '1'

const { apply } = await import('../index.js')

function captureTool() {
  let tool
  apply({
    systemPrompt: { section: () => () => {} },
    tools: {
      register(definition) { tool = definition; return () => {} },
      guard: () => () => {},
    },
    on: () => () => {},
    get: () => undefined,
    inject: () => {},
    effect: (fn) => { fn(); return () => {} },
  }, { defaultMode: 'casual' })
  assert.ok(tool, 'execution_mode must register')
  return tool
}

function walk(node, at, visitor) {
  if (node === null || typeof node !== 'object' || Array.isArray(node)) return
  visitor(node, at)
  for (const [key, child] of Object.entries(node)) {
    if (key === 'required' || key === 'enum') continue
    if (child !== null && typeof child === 'object') walk(child, `${at}.${key}`, visitor)
  }
}

function assertRawSchema(schema, name) {
  walk(schema, name, (node, at) => {
    if (Object.hasOwn(node, 'required')) {
      assert.ok(Array.isArray(node.required), `${at}.required must be an array`)
      for (const entry of node.required) {
        assert.equal(typeof entry, 'string', `${at}.required entries must be strings`)
        assert.ok(node.properties && Object.hasOwn(node.properties, entry), `${at}.required names "${entry}" missing from properties`)
      }
    }
  })
}

test('execution_mode schemas use the standard JSON-Schema required shape', () => {
  const tool = captureTool()
  assertRawSchema(tool.parameters, 'parameters')
  assertRawSchema(tool.output.schema, 'output.schema')
  assert.deepEqual(tool.parameters.required, ['action'])
  assert.ok(tool.output.schema.required.includes('ok'))
  assert.ok(tool.output.schema.required.includes('advice'))
})

test('every required property of the output is produced by status', async () => {
  const tool = captureTool()
  const agent = { session: { id: 's', header: {} } }
  const value = await tool.execute({ action: 'status' }, {
    agent, arguments: { action: 'status' }, name: 'execution_mode', signal: new AbortController().signal,
  })
  for (const key of tool.output.schema.required) {
    assert.ok(Object.hasOwn(value, key), `missing required output "${key}"`)
  }
})
