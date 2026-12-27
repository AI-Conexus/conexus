import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, ProjectId, publishLogin } from '@conexus/contracts'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import { memberOn, removeMemberOf } from '../../platform/identity/test-library.ts'
import { call, post } from '../../testing/test-hub.ts'
import { companyForVersions, folder, plantLakeTable, send } from './test-versions.ts'

const DORA = { name: 'Dora Reis', email: 'dora@example.test' }

test('o plano leva as publicações da rodada: a união da Prévia e da publicada, e nada quando nenhum app lê', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana } = subject
  await plantLakeTable(subject, 'sankhya__tgfcab', ['nunota', 'vlrnota', 'dtneg'])
  await plantLakeTable(subject, 'sankhya__tgfite', ['codprod'])
  const companyId = CompanyId.parse(subject.companyId)
  const projectId = ProjectId.parse(subject.projectId)
  const at = { kind: 'COMPANY', companyId, personId: null } as const
  const both = ['sankhya__tgfcab', 'sankhya__tgfite']
  assert.equal(await hub.apps.publications(at, both), null, 'no app yet')

  const window = { column: 'dtneg', months: 3 }
  const notas = { alias: 'notas', table: 'sankhya__tgfcab', columns: ['nunota'], window }
  await send(subject, ana, folder({ data: [notas] }))
  const route = `${subject.projects}/${subject.projectId}/published-version`
  const published = await call(hub, ana, 'PUT', route, { number: 1 })
  assert.equal(published.statusCode, 200, published.body)
  const wider = { ...notas, columns: ['vlrnota'], window: { ...window, months: 12 } }
  const itens = { alias: 'itens', table: 'sankhya__tgfite', columns: ['codprod'] }
  await send(subject, ana, folder({ data: [wider, itens] }))

  for (const name of ['Vendas', 'Estoque']) {
    const made = await post(hub, ana, subject.projects, { name })
    const other = String(Object(made.json()).project.id)
    await send(subject, ana, folder({ data: [notas] }), { projectId: other })
    const out =
      name === 'Vendas'
        ? 'update apps.app set database_ready = false where project_id = $1'
        : 'update projects.project set deleting_since = now() where id = $1'
    await hub.test.asOwner(out, [other])
  }

  const found = await hub.apps.publications(at, both)
  assert.ok(found !== null)
  assert.equal(new URL(found.database.reveal()).username, publishLogin(companyId))
  assert.deepEqual(found.datasets, [
    { projectId, dataset: { ...notas, columns: ['vlrnota', 'nunota'], window: wider.window } },
    { projectId, dataset: itens },
  ])
  const one = await hub.apps.publications(at, ['sankhya__tgfite'])
  assert.deepEqual(one?.datasets, [{ projectId, dataset: itens }], 'only the tables of the round')
  assert.equal(await hub.apps.publications(at, ['sankhya__tgfpar']), null, 'a table no app reads')
})

test('quem publicou perde a tabela e sai: a rodada segue levando a tabela', async (t) => {
  const subject = await companyForVersions(t)
  const { hub, ana } = subject
  const { tableId } = await plantLakeTable(subject, 'sankhya__tgfcab', ['nunota'])
  const companyId = CompanyId.parse(subject.companyId)
  const projectId = ProjectId.parse(subject.projectId)
  const dora = await memberOn(hub, companyId, DORA, 'developer')
  await subject.give(dora)
  const grants = grantsOf(hub, companyId)
  const toDora = { kind: 'PERSON', personId: dora.id }
  const only = { ...NO_LAKE, bronze: { kind: 'TABLES', tables: [tableId] } }
  assert.equal((await grants.lake(ana, toDora, only)).statusCode, 204)
  const notas = { alias: 'notas', table: 'sankhya__tgfcab', columns: ['nunota'] }
  await send(subject, dora, folder({ data: [notas] }))
  const route = `${subject.projects}/${subject.projectId}/published-version`
  const published = await call(hub, dora, 'PUT', route, { number: 1 })
  assert.equal(published.statusCode, 200, published.body)

  assert.equal((await grants.lake(ana, toDora, NO_LAKE)).statusCode, 204)
  const removed = await removeMemberOf(hub, ana, companyId, dora.id)
  assert.equal(removed.statusCode, 200, removed.body)

  const at = { kind: 'COMPANY', companyId, personId: null } as const
  const plan = await hub.apps.publications(at, ['sankhya__tgfcab'])
  assert.deepEqual(plan?.datasets, [{ projectId, dataset: notas }])
})
