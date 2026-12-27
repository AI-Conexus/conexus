import assert from 'node:assert/strict'
import { test } from 'node:test'
import { grantsOf } from '../../modules/access/test-grants.ts'
import { call } from '../../testing/test-hub.ts'
import { companyForVersions, folder, plantLakeTable, send } from './test-versions.ts'

const NOTAS = { alias: 'notas', table: 'sankhya__tgfcab', columns: ['nunota'] }

test('o app que só lê o lago aparece em Acessos na tabela', async (t) => {
  const w = await companyForVersions(t)
  const { tableId } = await plantLakeTable(w, 'sankhya__tgfcab', ['nunota'])
  const project = `/api/companies/${w.companyId}/projects/${w.projectId}`
  assert.ok((await send(w, w.ana, folder({ data: [NOTAS] }))).number !== undefined)
  const published = await call(w.hub, w.ana, 'PUT', `${project}/published-version`, { number: 1 })
  assert.equal(published.statusCode, 200, published.body)
  const listed = await grantsOf(w.hub, w.companyId).list(w.ana)
  assert.deepEqual(Object(listed.json()).apps, [
    { projectId: w.projectId, name: 'Pedidos', connectionIds: [], tableIds: [tableId] },
  ])
})
