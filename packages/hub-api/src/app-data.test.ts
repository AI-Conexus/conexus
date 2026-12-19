import assert from 'node:assert/strict'
import { test } from 'node:test'
import { listCompanyAppTables } from './app-data.ts'

const project = { id: 'a'.repeat(32), name: 'Arquivo' }

test('the company Apps response distinguishes an empty app from an unavailable one', () => {
  const schema = listCompanyAppTables.success.body
  const apps = [
    { project, tables: { kind: 'COUNTED', count: 0 } },
    { project: { ...project, id: 'b'.repeat(32) }, tables: { kind: 'UNAVAILABLE' } },
  ]
  assert.deepEqual(schema.parse({ apps }), { apps })
  assert.equal(
    schema.safeParse({ apps: [{ project, tables: { kind: 'COUNTED', count: -1 } }] }).success,
    false,
  )
  assert.equal(
    schema.safeParse({ apps: [{ project, tables: { kind: 'COUNTED' } }] }).success,
    false,
  )
})
