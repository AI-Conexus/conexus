import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { answering } from '../apps/test-answering.ts'
import { operationLabel } from '../connectors/public.ts'
import { call, post } from '../identity/test-hub.ts'
import { groupsOf } from '../identity/test-teams.ts'

test('o pedido mostra a quem decide quem passa a ler: grupos numa linha, pessoas à parte; some quando todos já alcançam', async (t) => {
  const on = await answering(t)
  const { ana, carla, dora } = on
  await on.hub.test.asOwner(
    `insert into apps.app_version (id, company_id, project_id, number, state, manifest, digest,
       sent_by, attempt_key, created_at)
     select $1, company_id, project_id, 2, 'ready', manifest, digest, sent_by, $1, now()
       from apps.app_version where project_id = $2 and number = 1`,
    [randomUUID().replaceAll('-', ''), on.projectId],
  )
  const groups = groupsOf(on.hub, on.companyId)
  const compras = await groups.made(ana, 'Compras')
  assert.equal((await groups.add(ana, compras, carla.id)).statusCode, 200)
  const project = `/api/companies/${on.companyId}/projects/${on.projectId}`
  const asked = await post(on.hub, carla, `${project}/publish-request`, { number: 2, message: '' })
  assert.equal(asked.statusCode, 201, asked.body)
  async function opensFor(person: typeof ana) {
    const read = await call(on.hub, person, 'GET', project)
    return Object(read.json()).project.publishRequest.opens
  }
  assert.deepEqual(await opensFor(ana), [
    {
      resource: {
        kind: 'CONNECTION',
        connectionId: on.connectionId,
        label: 'Matriz',
        operations: [operationLabel('sankhya', 'empresas')],
      },
      teams: [{ teamId: compras, name: 'Compras', count: 1 }],
      people: [{ personId: dora.id, name: 'Dora Reis' }],
    },
  ])
  assert.deepEqual(await opensFor(carla), [], 'who asked does not decide')
  await on.grants.set(ana, { kind: 'PERSON', personId: dora.id }, on.connectionId, {
    kind: 'READ',
  })
  assert.deepEqual(await opensFor(dora), [], 'Dora reaches it, and does not decide either')
  await on.grants.set(ana, { kind: 'COMPANY' }, on.connectionId, { kind: 'READ' })
  assert.deepEqual(await opensFor(ana), [], 'everyone reaches already')
})
