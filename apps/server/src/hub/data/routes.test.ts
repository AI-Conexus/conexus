import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { Catalog, PersonId, ProjectId } from '@conexus/hub-api'
import { readerAt } from '../access/test-principal.ts'
import { post } from '../identity/test-hub.ts'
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
