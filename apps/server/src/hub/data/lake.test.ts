import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EARLIER_TEMPLATE } from '../../modules/lakehouse/ingestion/test-lake-copy.ts'
import { lakeReadingOn } from './test-lake-world.ts'

const PARCEIROS = { kind: 'TABLE', table: 'bronze.sankhya__parceiros' } as const
const TABLES = 'arn:aws:glue:*:*:table/*/'

/** The tables of a reader's session policy, as the patterns after the catalog's and the databases'. */
function patternsOf(policy: string | null | undefined): string[] {
  const [, glue] = JSON.parse(policy ?? 'null').Statement
  return glue.Resource.slice(2).map((arn: string) => arn.replace(TABLES, ''))
}

test('a tabela: o dono lê a tabela do catálogo, com as colunas, as linhas, a hora da cópia e o papel leitor sem política', async (t) => {
  const on = await lakeReadingOn(t)
  const answer = await on.ask(on.ana, PARCEIROS)
  assert.equal(answer.kind, 'ROWS', JSON.stringify(answer))
  assert.deepEqual(answer.kind === 'ROWS' && answer.columns, [
    { name: 'id', type: 'bigint' },
    { name: 'nome', type: 'varchar' },
  ])
  assert.equal(answer.kind === 'ROWS' && answer.rows.length, 3)
  assert.equal(answer.kind === 'ROWS' && answer.more, false)
  const [round] = await on.rows(
    `select to_char(max(ended_at) at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as at from copies.lake_run`,
  )
  assert.equal(answer.kind === 'ROWS' && answer.copiedAt, round?.at)
  const [start] = on.started()
  assert.equal(start.QueryString, 'select * from "sankhya__parceiros" limit 201')
  assert.equal(start.QueryExecutionContext.Database, 'bronze')
  assert.deepEqual(on.readerPolicies(), [null])
})

test('a tabela: a de outra camada é lida no banco da camada dela', async (t) => {
  const on = await lakeReadingOn(t)
  const answer = await on.ask(on.ana, { kind: 'TABLE', table: 'gold.venda' })
  assert.equal(answer.kind, 'ROWS', JSON.stringify(answer))
  const [start] = on.started()
  assert.equal(start.QueryString, 'select * from "venda" limit 201')
  assert.equal(start.QueryExecutionContext.Database, 'gold')
})

test('a tabela: quem a empresa não deu a tabela recebe NOT_IN_CATALOG sem que o Athena seja chamado, e quem recebe lê com a política das suas marcas', async (t) => {
  const on = await lakeReadingOn(t)
  const unlisted = ['bronze.sankhya__parceiros', 'bronze.sankhya__notas', 'bronze.nao_existe']
  for (const table of unlisted)
    assert.deepEqual(await on.ask(on.caio, { kind: 'TABLE', table }), { kind: 'NOT_IN_CATALOG' })
  assert.equal(on.started().length, 0, 'Athena was not called')
  await on.giveCompras({ ...on.noLake, bronze: { kind: 'TABLES', tables: [on.parceiros] } })
  assert.equal((await on.ask(on.caio, PARCEIROS)).kind, 'ROWS')
  for (const table of unlisted.slice(1))
    assert.deepEqual(await on.ask(on.caio, { kind: 'TABLE', table }), { kind: 'NOT_IN_CATALOG' })
  assert.equal(on.started().length, 1, 'only the listed table reached Athena')
  assert.deepEqual(on.readerPolicies().map(patternsOf), [['bronze/sankhya__parceiros']])
})

test('a consulta: entra no leitor com o alcance inteiro da pessoa, e lê o Bronze quando não nomeia a camada', async (t) => {
  const on = await lakeReadingOn(t)
  await on.giveCompras({
    ...on.noLake,
    bronze: { kind: 'TABLES', tables: [on.parceiros] },
    gold: { kind: 'LAYER' },
  })
  const sql = 'select * from sankhya__notas'
  assert.equal((await on.ask(on.caio, { kind: 'QUERY', sql })).kind, 'ROWS')
  const [start] = on.started()
  assert.equal(start.QueryString, sql)
  assert.equal(start.QueryExecutionContext.Database, 'bronze')
  assert.deepEqual(on.readerPolicies().map(patternsOf), [['bronze/sankhya__parceiros', 'gold/*']])
})

test('a consulta de quem não tem marca nenhuma no lago recebe NOT_IN_CATALOG sem que o Athena seja chamado', async (t) => {
  const on = await lakeReadingOn(t)
  assert.deepEqual(await on.ask(on.caio, { kind: 'QUERY', sql: 'select 1' }), {
    kind: 'NOT_IN_CATALOG',
  })
  assert.equal(on.started().length, 0)
  assert.deepEqual(on.readerPolicies(), [])
})

test('a consulta que nomeia mais tabelas do que uma política guarda é recusada sem que o Athena seja chamado (critério 16)', async (t) => {
  const on = await lakeReadingOn(t)
  const names = Array.from(
    { length: 40 },
    (_, n) => `relatorio_de_vendas_por_cliente_${String(n).padStart(2, '0')}`,
  )
  await on.giveCompras({ ...on.noLake, gold: { kind: 'LAYER' } })
  // A grant adds only a folder the lake lists.
  await on.rows(
    `insert into copies.lake_folder (company_id, layer, path)
     select $1, 'bronze', unnest($2::text[])`,
    [on.companyId, names],
  )
  await on.giveCompras({
    ...on.noLake,
    bronze: { kind: 'FOLDERS', folders: names, tables: [] },
  })
  const sql = `select * from ${names.map((name) => `bronze.${name}__x`).join(', ')}`
  const answer = await on.ask(on.caio, { kind: 'QUERY', sql })
  assert.deepEqual(answer, {
    kind: 'QUERY_REFUSED',
    message: 'The query names too many tables to read at once: read fewer tables.',
  })
  assert.equal(on.started().length, 0)
})

test('a tabela: um lago da receita antiga ou sem lago não lê, e a resposta é LAKE_NOT_READY', async (t) => {
  const on = await lakeReadingOn(t)
  await on.rows(`update lake.company_lake set template = $1`, [EARLIER_TEMPLATE])
  assert.deepEqual(await on.ask(on.ana, PARCEIROS), { kind: 'LAKE_NOT_READY' })
  assert.deepEqual(await on.ask(on.ana, { kind: 'QUERY', sql: 'select 1' }), {
    kind: 'LAKE_NOT_READY',
  })
  await on.rows(`delete from lake.company_lake`)
  assert.deepEqual(await on.ask(on.ana, { kind: 'QUERY', sql: 'select 1' }), {
    kind: 'LAKE_NOT_READY',
  })
  assert.equal(on.started().length, 0)
})

test('uma tabela do catálogo que o motor não mostra responde NOT_IN_CATALOG', async (t) => {
  const on = await lakeReadingOn(t)
  on.probe.use({ run: 'athena-select-retida-execucao' })
  assert.deepEqual(await on.ask(on.ana, PARCEIROS), { kind: 'NOT_IN_CATALOG' })
  assert.equal(on.started().length, 1)
})

test('a consulta: a hora da cópia é a mais antiga das tabelas que o leitor de SQL nomeou, e nula quando nomeia nenhuma', async (t) => {
  const on = await lakeReadingOn(t)
  // An earlier round, which brought the partners and not the notes.
  const [earlier] = await on.rows(
    `insert into copies.lake_run
       select (jsonb_populate_record(null::copies.lake_run, to_jsonb(r) || jsonb_build_object(
         'id', gen_random_uuid(),
         'started_at', r.started_at - interval '1 day',
         'ended_at', r.ended_at - interval '1 day'))).*
       from copies.lake_run r returning id, to_char(ended_at at time zone 'utc', 'YYYY-MM-DD"T"HH24:MI:SS.MS"Z"') as ended_at`,
  )
  await on.rows(
    `update copies.lake_table_run set run_id = $1
      where table_id = (select id from copies.lake_table where name = 'sankhya__parceiros')`,
    [earlier?.id],
  )
  const named = 'select * from bronze.sankhya__notas n join sankhya__parceiros p on true'
  const both = await on.ask(on.ana, { kind: 'QUERY', sql: named })
  const none = await on.ask(on.ana, { kind: 'QUERY', sql: 'select 1' })
  assert.equal(both.kind === 'ROWS' && both.copiedAt, earlier?.ended_at)
  assert.equal(none.kind === 'ROWS' && none.copiedAt, null)
})
