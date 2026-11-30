import assert from 'node:assert/strict'
import { test } from 'node:test'
import { ConnectionId, ProjectId } from '@conexus/hub-api'
import { principalFor } from '../access/public.ts'
import { post } from '../identity/test-hub.ts'
import { changeRoleOf, plantCompany } from '../identity/test-library.ts'
import { linkSankhya } from './test-connections.ts'
import { writing } from './test-write.ts'

test('o papel também se lê na hora: quem deixa de administrar tem a próxima escrita recusada, sem pedido ao dublê', async (t) => {
  const on = await writing(t)
  assert.equal((await on.ask(on.byCarla())).kind, 'OK')
  const changed = await changeRoleOf(on.hub, on.ana, on.companyId, on.carla.id, 'developer')
  assert.equal(changed.statusCode, 200, changed.body)
  assert.deepEqual(await on.ask(on.byCarla()), { kind: 'NOT_IN_ROLE' })
  assert.equal(on.mode.posts, 1)
})

test('uma ligação de outro Projeto ou de outra empresa dá NOT_GRANTED, sem pedido ao dublê (T10)', async (t) => {
  const on = await writing(t)
  const made = await post(on.hub, on.ana, `/api/companies/${on.companyId}/projects`, {
    name: 'Outro',
  })
  const elsewhere = ProjectId.parse(Object(made.json()).project.id)
  const ana = on.scopeOf(on.ana.id)
  const inOther = on.byAna({
    scope: principalFor({
      ...{ consumer: 'assistant', companyId: ana.companyId, personId: ana.personId },
      ...{ place: { kind: 'PROJECT', projectId: elsewhere }, choice: ana.choice },
    }),
  })
  assert.deepEqual(await on.ask(inOther), { kind: 'NOT_GRANTED' })
  const company = await plantCompany(on.hub.test, on.ana.id, 'Empresa B', 'empresa-b')
  const linked = await linkSankhya(
    on.hub,
    on.ana,
    `/api/companies/${company}/connections`,
    on.fake.credential,
    undefined,
    'Outra',
  )
  const foreign = ConnectionId.parse(Object(linked.json()).connection.id)
  const request = on.byAna({ connectionId: foreign, scope: on.scopeOf(on.ana.id, [foreign]) })
  assert.deepEqual(await on.ask(request), { kind: 'NOT_GRANTED' })
  assert.equal(on.mode.posts, 0)
  assert.equal((await on.ledger()).length, 0)
})
