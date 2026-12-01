import assert from 'node:assert/strict'
import { test } from 'node:test'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import { call, post } from '../identity/test-hub.ts'
import { memberOn } from '../identity/test-library.ts'
import { companyForVersions, folder, plantLakeTable, send } from './test-versions.ts'

const NOTAS = { alias: 'notas', table: 'sankhya_tgfcab', columns: ['nunota'] }
const DORA = { name: 'Dora Reis', email: 'dora@example.test' }

test('o app que só lê o lago aparece em Acessos na tabela e no pedido, com quem passa a ler', async (t) => {
  const w = await companyForVersions(t)
  const { tableId } = await plantLakeTable(w, 'sankhya_tgfcab', ['nunota'])
  const grants = grantsOf(w.hub, w.companyId)
  const dora = await memberOn(w.hub, w.companyId, DORA, 'member')
  const current = { kind: 'TABLES', tables: [tableId] }
  const granted = await grants.lake(
    w.ana,
    { kind: 'PERSON', personId: dora.id },
    { ...NO_LAKE, current },
  )
  assert.equal(granted.statusCode, 204, granted.body)
  const project = `/api/companies/${w.companyId}/projects/${w.projectId}`
  assert.ok((await send(w, w.ana, folder({ data: [NOTAS] }))).number !== undefined)
  const published = await call(w.hub, w.ana, 'PUT', `${project}/published-version`, { number: 1 })
  assert.equal(published.statusCode, 200, published.body)
  const listed = await grants.list(w.ana)
  assert.deepEqual(Object(listed.json()).apps, [
    { projectId: w.projectId, name: 'Pedidos', connectionIds: [], tableIds: [tableId] },
  ])
  assert.ok((await send(w, dora, folder({ data: [NOTAS] }))).number === 2)
  const asked = await post(w.hub, dora, `${project}/publish-request`, { number: 2, message: '' })
  assert.equal(asked.statusCode, 201, asked.body)
  const read = await call(w.hub, w.ana, 'GET', project)
  const opens = Object(read.json()).project.publishRequest.opens
  assert.deepEqual(opens, [
    {
      resource: { kind: 'TABLE', tableId, label: opens[0]?.resource.label },
      teams: [],
      people: [{ personId: w.bruno.id, name: 'Bruno Reis' }],
    },
  ])
  assert.notEqual(opens[0]?.resource.label, '')
})
