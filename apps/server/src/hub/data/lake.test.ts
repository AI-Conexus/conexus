import assert from 'node:assert/strict'
import { test } from 'node:test'
import { EARLIER_TEMPLATE } from '../copies/test-lake-copy.ts'
import type { LakeReadingOn } from './test-lake-world.ts'
import { lakeReadingOn } from './test-lake-world.ts'

const PARCEIROS = { kind: 'TABLE', table: 'current.sankhya_parceiros' } as const

function startsOf(on: LakeReadingOn) {
  return on.wire.of('StartQueryExecution').map(({ body }) => JSON.parse(body))
}

/** The tags the reader was entered with, one session per read at most. */
function tagKeysOf(on: LakeReadingOn) {
  const sessions = on.wire
    .of('AssumeRole')
    .filter(({ form }) => form.get('RoleArn')?.endsWith('-leitor'))
  return sessions.map(({ form }) =>
    [...form.keys()].filter((key) => key.endsWith('.Key')).map((key) => form.get(key)),
  )
}

async function reconcilesOf(on: LakeReadingOn) {
  await on.hub.lakeGrantRuns.idle()
  return on.hub.lakeGrants.calls.length
}

test('a tabela: o dono lê a tabela do catálogo, com as colunas, as linhas, a pergunta ao lago e a hora da cópia', async (t) => {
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
  const [start] = startsOf(on)
  assert.equal(start.QueryString, 'select * from "sankhya_parceiros" limit 201')
  assert.equal(start.QueryExecutionContext.Database, 'current')
  assert.deepEqual(tagKeysOf(on), [['conexus-empresa', 'conexus-leitor', 'conexus-gestor']])
})

test('a tabela: quem a empresa não deu a tabela recebe NOT_IN_CATALOG sem que o Athena seja chamado, e quem recebe lê com as etiquetas do seu grupo', async (t) => {
  const on = await lakeReadingOn(t)
  const unlisted = ['current.sankhya_parceiros', 'current.sankhya_notas', 'current.nao_existe']
  for (const table of unlisted)
    assert.deepEqual(await on.ask(on.caio, { kind: 'TABLE', table }), { kind: 'NOT_IN_CATALOG' })
  assert.equal(startsOf(on).length, 0, 'Athena was not called')
  await on.giveCompras({ ...on.noLake, current: { kind: 'TABLES', tables: [on.parceiros] } })
  assert.equal((await on.ask(on.caio, PARCEIROS)).kind, 'ROWS')
  for (const table of unlisted.slice(1))
    assert.deepEqual(await on.ask(on.caio, { kind: 'TABLE', table }), { kind: 'NOT_IN_CATALOG' })
  assert.equal(startsOf(on).length, 1, 'only the listed table reached Athena')
  const [keys] = tagKeysOf(on)
  assert.deepEqual(keys, ['conexus-empresa', 'conexus-leitor', `conexus-g-${on.compras}`])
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
  assert.equal(startsOf(on).length, 0)
})

test('a recusa de uma tabela listada: NOT_IN_CATALOG e o Hub pede às permissões que se acertem; a de uma que o catálogo não lista, não', async (t) => {
  const on = await lakeReadingOn(t)
  on.probe.use({ run: 'athena-select-retida-execucao' })
  const before = await reconcilesOf(on)
  assert.deepEqual(await on.ask(on.ana, PARCEIROS), { kind: 'NOT_IN_CATALOG' })
  const afterTable = await reconcilesOf(on)
  assert.ok(afterTable > before, 'the listed table asked a reconcile')
  const query = { kind: 'QUERY', sql: 'select * from current.sankhya_parceiros' } as const
  assert.deepEqual(await on.ask(on.ana, query), { kind: 'NOT_IN_CATALOG' })
  const afterQuery = await reconcilesOf(on)
  assert.ok(afterQuery > afterTable, 'a query that names a listed table asks one too')
  const other = { kind: 'QUERY', sql: 'select * from current.nao_existe' } as const
  assert.deepEqual(await on.ask(on.ana, other), { kind: 'NOT_IN_CATALOG' })
  assert.equal(await reconcilesOf(on), afterQuery, 'a name the catalog does not list asks none')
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
  await on.rows(`update copies.lake_table set last_run_id = $1 where name = 'sankhya_parceiros'`, [
    earlier?.id,
  ])
  const named = 'select * from current.sankhya_notas n join current.sankhya_parceiros p on true'
  const both = await on.ask(on.ana, { kind: 'QUERY', sql: named })
  const none = await on.ask(on.ana, { kind: 'QUERY', sql: 'select 1' })
  assert.equal(both.kind === 'ROWS' && both.copiedAt, earlier?.ended_at)
  assert.equal(none.kind === 'ROWS' && none.copiedAt, null)
})
