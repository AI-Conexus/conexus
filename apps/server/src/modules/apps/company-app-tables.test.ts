import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout } from 'node:timers/promises'
import { ProjectId } from '@conexus/contracts'
import { codeOf, memberOn } from '../../platform/identity/test-library.ts'
import { unreachableDatabaseUrl } from '../../testing/test-database.ts'
import { call, personOn, post } from '../../testing/test-hub.ts'
import { dataOn } from './test-data.ts'
import { send } from './test-versions.ts'

async function companyApps(t: Parameters<typeof dataOn>[0]) {
  const on = await dataOn(t)
  async function createProject(name: string) {
    const response = await post(on.hub, on.ana, on.projects, { name })
    assert.equal(response.statusCode, 201, response.body)
    return ProjectId.parse(Object(response.json()).project.id)
  }
  const second = await createProject('Arquivo')
  const version = await send(on, on.ana, undefined, { projectId: second })
  assert.equal(version.preview?.state, 'ready')
  await createProject('Sem app')
  const archive = { id: second, name: 'Arquivo' }
  const orders = { id: on.projectId, name: 'Pedidos' }
  function list(person = on.ana, base = on.base) {
    return call(on.hub, person, 'GET', `${base}/app-tables`)
  }
  return { on, archive, orders, list }
}

test('company app tables count live projects by name and leave out projects without an app', async (t) => {
  const { archive, orders, list } = await companyApps(t)
  const response = await list()
  assert.equal(response.statusCode, 200, response.body)
  assert.deepEqual(response.json(), {
    apps: [
      { project: archive, tables: { kind: 'COUNTED', count: 1 } },
      { project: orders, tables: { kind: 'COUNTED', count: 8 } },
    ],
  })
})

test('company app tables count only a developer’s projects and hide the read from members', async (t) => {
  const { on, orders, list } = await companyApps(t)
  const developer = await list(on.developer)
  assert.equal(developer.statusCode, 200, developer.body)
  assert.deepEqual(developer.json(), {
    apps: [{ project: orders, tables: { kind: 'COUNTED', count: 8 } }],
  })

  const member = await memberOn(
    on.hub,
    on.companyId,
    { name: 'Member', email: 'member@example.test' },
    'member',
  )
  const outsider = await personOn(on.hub, { name: 'Visitor', email: 'visitor@example.test' })
  for (const response of [
    await list(member),
    await list(outsider),
    await list(on.ana, '/api/companies/!'),
  ]) {
    assert.deepEqual([response.statusCode, codeOf(response)], [404, 'NOT_FOUND'])
  }
})

test('company app tables preserve the sibling count when one database does not answer', async (t) => {
  const { on, archive, orders, list } = await companyApps(t)
  const postgres = on.hub.postgres.companyPostgres
  const readAddress = postgres.readAddress.bind(postgres)
  t.mock.method(postgres, 'readAddress', (host: string, projectId: ProjectId) =>
    projectId === archive.id
      ? Promise.resolve(unreachableDatabaseUrl())
      : readAddress(host, projectId),
  )
  const response = await list()
  assert.equal(response.statusCode, 200, response.body)
  assert.deepEqual(response.json(), {
    apps: [
      { project: archive, tables: { kind: 'UNAVAILABLE' } },
      { project: orders, tables: { kind: 'COUNTED', count: 8 } },
    ],
  })
})

test('company app tables return at the shared deadline even when an app has not settled', async (t) => {
  const { on, archive, orders, list } = await companyApps(t)
  const postgres = on.hub.postgres.companyPostgres
  const readAddress = postgres.readAddress.bind(postgres)
  const stalled = Promise.withResolvers<Awaited<ReturnType<typeof readAddress>>>()
  t.mock.method(postgres, 'readAddress', (host: string, projectId: ProjectId) =>
    projectId === archive.id ? stalled.promise : readAddress(host, projectId),
  )
  // The Hub injects a one-second Apps deadline. This guard lets a missing deadline fail the test.
  const response = await Promise.race([
    list(),
    setTimeout(2_500, undefined, { ref: false }),
  ]).finally(() => stalled.resolve(unreachableDatabaseUrl()))
  assert.ok(response, 'the request must finish before the stalled app')
  assert.equal(response.statusCode, 200, response.body)
  assert.deepEqual(response.json(), {
    apps: [
      { project: archive, tables: { kind: 'UNAVAILABLE' } },
      { project: orders, tables: { kind: 'COUNTED', count: 8 } },
    ],
  })
})
