import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CompanyId, listOwnQueries, PersonId } from '@conexus/contracts'
import { plantCompany } from '../../platform/identity/test-library.ts'
import type { Person } from '../../testing/test-hub.ts'
import { call, post } from '../../testing/test-hub.ts'
import { registry, url, who } from './test-reads.ts'

test('as minhas consultas: cada pessoa lista só as que rodou em Consultas, uma vez por SQL, a mais nova primeiro', async (t) => {
  const w = await registry(t)
  function own(companyId: string = w.companyId) {
    return `/api/companies/${companyId}/data-reads/own-queries`
  }
  async function run(person: Person, request: object) {
    const reply = await post(w.hub, person, `/api/companies/${w.companyId}/data/read`, request)
    assert.equal(reply.statusCode, 200, reply.body)
  }
  async function mine(person: Person, companyId?: string) {
    const reply = await call(w.hub, person, 'GET', own(companyId))
    assert.equal(reply.statusCode, 200, reply.body)
    return listOwnQueries.success.body.parse(reply.json())
  }
  await run(w.ana, { kind: 'QUERY', sql: 'select 1' })
  await run(w.bruno, { kind: 'QUERY', sql: 'select 2' })
  await run(w.bruno, { kind: 'QUERY', sql: 'select 3' })
  await run(w.ana, { kind: 'TABLE', table: 'bronze.sankhya__vendas' })
  await run(w.bruno, { kind: 'TABLE', table: 'bronze.sankhya__vendas' })
  await run(w.bruno, { kind: 'QUERY', sql: 'select 2' })
  const asked = {
    verb: 'QUERY',
    tables: [],
    connectionId: null,
    operation: null,
    rows: null,
    ms: 2,
  } as const
  for (const by of ['assistant', 'app'] as const)
    await w.record({ ...who(w, w.bruno), ...asked, by, query: `select '${by}'`, outcome: 'QUERY' })
  const explorer = { ...who(w, w.bruno), ...asked, by: 'explorer' as const }
  await w.record({ ...explorer, query: 'selec 4', outcome: 'QUERY_REFUSED' })
  const bruno = await mine(w.bruno)
  assert.deepEqual(
    bruno.map((entry) => entry.query),
    ['selec 4', 'select 2', 'select 3'],
  )
  const [second] = await w.hub.test.asOwner(
    `select max(at) as at from data.data_read where query = 'select 2'`,
  )
  assert.ok(second?.at instanceof Date)
  assert.equal(bruno[1]?.at, second.at.toISOString())
  assert.deepEqual(
    (await mine(w.ana)).map((entry) => entry.query),
    ['select 1'],
  )
  assert.deepEqual(await mine(w.carla), [])
  // The whole Registro stays the owner's and the administrator's.
  assert.equal((await call(w.hub, w.bruno, 'GET', url(w))).statusCode, 404)

  const other = CompanyId.parse(await plantCompany(w.hub.test, w.ana.id, 'Empresa B'))
  await w.record({
    ...explorer,
    companyId: other,
    personId: PersonId.parse(w.ana.id),
    query: 'select 5',
    outcome: 'QUERY',
  })
  assert.deepEqual(
    (await mine(w.ana, other)).map((entry) => entry.query),
    ['select 5'],
  )
  assert.deepEqual(
    (await mine(w.ana)).map((entry) => entry.query),
    ['select 1'],
  )
  assert.equal((await call(w.hub, w.bruno, 'GET', own(other))).statusCode, 404)
  assert.equal((await call(w.hub, w.edu, 'GET', own())).statusCode, 404)
})
