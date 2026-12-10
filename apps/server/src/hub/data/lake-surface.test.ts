import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { Catalog, PersonId, ProjectId } from '@conexus/hub-api'
import { principalFor } from '../access/public.ts'
import { readerAt } from '../access/test-principal.ts'
import { post } from '../identity/test-hub.ts'
import { lakeReadingOn } from './test-lake-world.ts'

async function tablesOf(on: Awaited<ReturnType<typeof lakeReadingOn>>, person = on.caio) {
  const described = await on.hub.data(on.principalOf(person), { thread: null }).describe()
  return Catalog.parse(described).tables.map(({ table }) => table)
}

test('as tabelas do lago: o catálogo lista só as que o alcance da pessoa cobre, com o dialeto', async (t) => {
  const on = await lakeReadingOn(t)
  const everything = [
    'current.sankhya_notas',
    'current.sankhya_parceiros',
    'negocio.venda',
    'tratado.sankhya_notas',
  ]
  assert.deepEqual(await tablesOf(on, on.ana), everything)
  assert.deepEqual(await tablesOf(on), [], 'a member with no mark sees none')
  await on.giveCompras({
    current: { kind: 'TABLES', tables: [on.parceiros] },
    tratado: { kind: 'TABLES', tables: [on.notas] },
    negocio: { kind: 'MODELS', models: [on.venda.id] },
  })
  assert.deepEqual(await tablesOf(on), [
    'current.sankhya_parceiros',
    'negocio.venda',
    'tratado.sankhya_notas',
  ])
  const described = await on.hub.data(on.principalOf(on.caio), { thread: null }).describe()
  assert.equal(Catalog.parse(described).dialect, 'TRINO')
})

test('o alcance tratado: a tabela tratada vem do que a pessoa lê da cópia de origem, e sem ela a pessoa não a lista nem a lê', async (t) => {
  const on = await lakeReadingOn(t)
  await on.giveCompras({ ...on.noLake, current: { kind: 'TABLES', tables: [on.parceiros] } })
  assert.deepEqual(await tablesOf(on), ['current.sankhya_parceiros'])
  const treated = { kind: 'TABLE', table: 'tratado.sankhya_notas' } as const
  assert.deepEqual(await on.ask(on.caio, treated), { kind: 'NOT_IN_CATALOG' })
  await on.giveCompras({ ...on.noLake, tratado: { kind: 'LAYER' } })
  assert.deepEqual(await tablesOf(on), ['tratado.sankhya_notas'])
  assert.equal((await on.ask(on.caio, treated)).kind, 'ROWS')
})

test('a leitura do lago deixa uma linha: a tabela como SAMPLE com a contagem, a consulta com as tabelas que nomeia, e nunca uma linha de dado', async (t) => {
  const on = await lakeReadingOn(t)
  await on.ask(on.ana, { kind: 'TABLE', table: 'current.sankhya_parceiros' })
  const sql = 'select * from current.sankhya_notas n join current.sankhya_parceiros p on true'
  await on.ask(on.ana, { kind: 'QUERY', sql })
  await on.ask(on.ana, { kind: 'TABLE', table: 'current.nao_existe' })
  on.probe.use({ start: 'athena-sintaxe-inicio' })
  await on.ask(on.ana, { kind: 'QUERY', sql: 'select from from' })
  const records = await on.rows(`select * from data.data_read order by at, id`)
  assert.deepEqual(
    records.map(({ verb, outcome, rows, tables }) => [verb, outcome, rows, tables]),
    [
      ['SAMPLE', 'ROWS', 3, ['current.sankhya_parceiros']],
      ['QUERY', 'ROWS', 3, ['current.sankhya_notas', 'current.sankhya_parceiros']],
      ['SAMPLE', 'NOT_IN_CATALOG', null, ['current.nao_existe']],
      ['QUERY', 'QUERY_REFUSED', null, []],
    ],
  )
  assert.equal(records[1]?.query, sql)
  assert.doesNotMatch(JSON.stringify(records), /Compras|bigint/)
})

test('a leitura pela rota: quem é da empresa lê, quem não é recebe NOT_FOUND, e um corpo que não é do lago é 400', async (t) => {
  const on = await lakeReadingOn(t)
  const url = `/api/companies/${on.companyId}/data/read`
  const read = await post(on.hub, on.ana, url, {
    kind: 'TABLE',
    table: 'current.sankhya_parceiros',
  })
  assert.equal(read.statusCode, 200, read.body)
  assert.equal(Object(read.json()).kind, 'ROWS')
  const stranger = await on.stranger()
  const refused = await post(on.hub, stranger, url, { kind: 'QUERY', sql: 'select 1' })
  assert.equal(refused.statusCode, 404, refused.body)
  const live = await post(on.hub, on.ana, url, { kind: 'OPERATION', operation: 'empresas' })
  assert.equal(live.statusCode, 400, live.body)
  await on.rows(`delete from lake.company_lake`)
  const none = await post(on.hub, on.ana, url, { kind: 'QUERY', sql: 'select 1' })
  assert.deepEqual(none.json(), { kind: 'LAKE_NOT_READY' })
})

test('só o Assistente da empresa lê o lago: o Builder e o Assistente de um projeto recebem NOT_IN_CATALOG e o Athena não é chamado', async (t) => {
  const on = await lakeReadingOn(t)
  const who = { companyId: on.companyId, personId: PersonId.parse(on.ana.id) }
  const projectId = ProjectId.parse(randomUUID().replaceAll('-', ''))
  const inProject = [
    readerAt({ ...who, place: { kind: 'PROJECT', projectId } }),
    principalFor({
      consumer: 'assistant',
      ...who,
      place: { kind: 'PROJECT', projectId },
      choice: { kind: 'ANY' },
    }),
  ]
  for (const principal of inProject) {
    const data = on.hub.data(principal, { thread: null })
    assert.deepEqual(Catalog.parse(await data.describe()).tables, [], principal.consumer)
    const table = await data.read({ kind: 'TABLE', table: 'current.sankhya_parceiros' })
    const query = await data.read({ kind: 'QUERY', sql: 'select * from current.sankhya_parceiros' })
    assert.deepEqual([table, query], [{ kind: 'NOT_IN_CATALOG' }, { kind: 'NOT_IN_CATALOG' }])
  }
  assert.equal(on.wire.of('StartQueryExecution').length, 0)
})

const LAKE_READS_A_MINUTE = 30

test('a leitura pela rota tem limite por pessoa e empresa: a leitura além do limite recebe 429, e outra pessoa segue lendo', async (t) => {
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
