import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { Catalog, PersonId, ProjectId } from '@conexus/hub-api'
import { READ_DEADLINES } from '../../platform/aws.ts'
import { readerAt } from '../access/test-principal.ts'
import { call, post } from '../identity/test-hub.ts'
import { lakeReadingOn } from './test-lake-world.ts'

const LAKE_WORDS = /k3x9a0b1c2d3|s3tablescatalog|111122223333|arn:|ASIA|SecretAccessKey/

test('a leitura do lago pela rota: quem é da empresa lê, quem não é recebe NOT_FOUND, e um corpo que não é do lago é 400', async (t) => {
  const on = await lakeReadingOn(t)
  const url = `/api/companies/${on.companyId}/data/read`
  const read = await post(on.hub, on.ana, url, {
    kind: 'TABLE',
    table: 'bronze.sankhya__parceiros',
  })
  assert.equal(read.statusCode, 200, read.body)
  assert.equal(Object(read.json()).kind, 'ROWS')
  assert.doesNotMatch(read.body, LAKE_WORDS)
  const stranger = await on.stranger()
  const refused = await post(on.hub, stranger, url, { kind: 'QUERY', sql: 'select 1' })
  assert.equal(refused.statusCode, 404, refused.body)
  const anonymous = await post(on.hub, { ...on.ana, cookie: '' }, url, {
    kind: 'QUERY',
    sql: 'select 1',
  })
  assert.equal(anonymous.statusCode, 401, anonymous.body)
  const live = await post(on.hub, on.ana, url, { kind: 'OPERATION', operation: 'empresas' })
  assert.equal(live.statusCode, 400, live.body)
  await on.rows(`delete from lake.company_lake`)
  const none = await post(on.hub, on.ana, url, { kind: 'QUERY', sql: 'select 1' })
  assert.deepEqual(none.json(), { kind: 'LAKE_NOT_READY' })
})

test('só o Assistente da empresa lê o lago: o Builder de um projeto recebe NOT_IN_CATALOG e o Athena não é chamado', async (t) => {
  const on = await lakeReadingOn(t)
  const builder = readerAt({
    ...{ companyId: on.companyId, personId: PersonId.parse(on.ana.id) },
    place: { kind: 'PROJECT', projectId: ProjectId.parse(randomUUID().replaceAll('-', '')) },
  })
  const data = on.hub.data(builder, { thread: null })
  assert.deepEqual(Catalog.parse(await data.describe()).tables, [])
  const table = await data.read({ kind: 'TABLE', table: 'bronze.sankhya__parceiros' })
  const query = await data.read({ kind: 'QUERY', sql: 'select * from bronze.sankhya__parceiros' })
  assert.deepEqual([table, query], [{ kind: 'NOT_IN_CATALOG' }, { kind: 'NOT_IN_CATALOG' }])
  assert.equal(on.started().length, 0)
})

const LAKE_READS_A_MINUTE = 30

test('a leitura do lago pela rota tem limite por pessoa e empresa: a leitura além do limite recebe 429, e outra pessoa segue lendo', async (t) => {
  const on = await lakeReadingOn(t)
  const url = `/api/companies/${on.companyId}/data/read`
  const body = { kind: 'QUERY', sql: 'select 1' }
  for (let read = 1; read <= LAKE_READS_A_MINUTE; read += 1) {
    const reply = await post(on.hub, on.ana, url, body)
    assert.equal(reply.statusCode, 200, `read ${read}: ${reply.body}`)
  }
  const over = await post(on.hub, on.ana, url, body)
  assert.equal(over.statusCode, 429, over.body)
  assert.equal(Object(over.json()).code, 'LAKE_READS_EXCEEDED')
  const other = await post(on.hub, on.caio, url, body)
  assert.equal(other.statusCode, 200, other.body)
})

test('o catálogo da tela: o dono vê todas as tabelas do lago, um membro só a que o grupo recebeu, e quem não é da empresa recebe o NOT_FOUND de uma empresa que não existe', async (t) => {
  const on = await lakeReadingOn(t)
  const url = `/api/companies/${on.companyId}/data/catalog`
  async function tablesOf(person: typeof on.ana) {
    const reply = await call(on.hub, person, 'GET', url)
    assert.equal(reply.statusCode, 200, reply.body)
    assert.doesNotMatch(reply.body, LAKE_WORDS)
    return Catalog.parse(reply.json()).tables.map(({ table }) => table)
  }
  const all = await tablesOf(on.ana)
  assert.ok(all.includes('bronze.sankhya__parceiros') && all.includes('gold.venda'), `${all}`)
  assert.deepEqual(await tablesOf(on.caio), [])
  await on.giveCompras({ ...on.noLake, bronze: { kind: 'TABLES', tables: [on.parceiros] } })
  assert.deepEqual(await tablesOf(on.caio), ['bronze.sankhya__parceiros'])
  const stranger = await on.stranger()
  const unknown = `/api/companies/${'z'.repeat(32)}/data/catalog`
  const refused = await call(on.hub, stranger, 'GET', url)
  const missing = await call(on.hub, stranger, 'GET', unknown)
  assert.deepEqual([refused.statusCode, missing.statusCode], [404, 404])
  assert.equal(Object(refused.json()).code, 'NOT_FOUND')
  assert.deepEqual(
    { ...Object(refused.json()), traceId: null },
    { ...Object(missing.json()), traceId: null },
  )
  const anonymous = await call(on.hub, { ...on.ana, cookie: '' }, 'GET', url)
  assert.equal(anonymous.statusCode, 401, anonymous.body)
  assert.equal(on.started().length, 0, 'a lista não chama o Athena')
})

test('o catálogo da tela não gasta o limite das leituras', async (t) => {
  const on = await lakeReadingOn(t)
  const url = `/api/companies/${on.companyId}/data/catalog`
  for (let asked = 0; asked <= LAKE_READS_A_MINUTE; asked += 1) {
    const reply = await call(on.hub, on.ana, 'GET', url)
    assert.equal(reply.statusCode, 200, reply.body)
  }
  const read = await post(on.hub, on.ana, `/api/companies/${on.companyId}/data/read`, {
    kind: 'QUERY',
    sql: 'select 1',
  })
  assert.equal(read.statusCode, 200, read.body)
})

// A tenth of production's times, so the test waits seconds and not the real 6 and 30.
const TENTH = {
  requestMs: 2_000,
  callMs: { NONE: { TABLE: 1_000, QUERY: 500 }, EXPLORER: { TABLE: 1_000, QUERY: 3_000 } },
}

test('o prazo da tela: uma consulta que o agente não espera responde as linhas na tela, e na tela ela só é parada no prazo da tela', async (t) => {
  assert.deepEqual(READ_DEADLINES.callMs, {
    NONE: { TABLE: 10_000, QUERY: 5_000 },
    EXPLORER: { TABLE: 10_000, QUERY: 30_000 },
  })
  const on = await lakeReadingOn(t, TENTH)
  const url = `/api/companies/${on.companyId}/data/read`
  const query = { kind: 'QUERY', sql: 'select 1' } as const
  on.probe.finishAfter(1_500)
  const slow = await post(on.hub, on.ana, url, query)
  assert.equal(Object(slow.json()).kind, 'ROWS', slow.body)
  on.probe.finishAfter(1_500)
  assert.deepEqual(await on.ask(on.ana, query), { kind: 'DEADLINE' })
  on.probe.finishAfter(60_000)
  const started = performance.now()
  const endless = await post(on.hub, on.ana, url, query)
  const waited = performance.now() - started
  assert.deepEqual(endless.json(), { kind: 'DEADLINE' })
  assert.ok(waited > 2_500 && waited < 10_000, `stopped after ${waited} ms`)
})

test('a leitura pela rota entra no Registro como Explorer, a do agente segue como Assistente, e o filtro separa as duas', async (t) => {
  const on = await lakeReadingOn(t)
  const query = { kind: 'QUERY', sql: 'select 1' } as const
  await post(on.hub, on.ana, `/api/companies/${on.companyId}/data/read`, query)
  await on.ask(on.ana, query)
  async function agentsOf(filter: string) {
    const reply = await call(
      on.hub,
      on.ana,
      'GET',
      `/api/companies/${on.companyId}/data-reads${filter}`,
    )
    assert.equal(reply.statusCode, 200, reply.body)
    return Object(reply.json()).reads.map((read: { agent: string }) => read.agent)
  }
  assert.deepEqual(await agentsOf(''), ['ASSISTANT', 'EXPLORER'])
  assert.deepEqual(await agentsOf('?agent=EXPLORER'), ['EXPLORER'])
})
