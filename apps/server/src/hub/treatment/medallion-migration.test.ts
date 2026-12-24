import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import { bellOf } from '../notifications/test-notifications.ts'
import { readModelSql } from './public.ts'
import type { TreatmentOn } from './test-treatment.ts'
import { built, TreatTaskResult, treatmentOn, treatResult } from './test-treatment.ts'

// #1983: the areas and the copied tables are renamed, and every stored value that names them follows.
const MIGRATION = readFile(
  new URL(
    '../../../migrations/20261210130618_lake_layers_medallion/migration.sql',
    import.meta.url,
  ),
  'utf8',
).then((sql) =>
  // Its check of the notices names columns a later migration dropped, so its two statements stay out.
  sql
    .split('--> statement-breakpoint')
    .filter((statement) => !statement.includes('"notification_treatment"'))
    .join('--> statement-breakpoint'),
)

const CHECKS = [
  ['access.data_grant', 'data_grant_layer'],
  ['access.data_grant', 'data_grant_on'],
  ['copies.lake_table', 'lake_table_name'],
  ['notifications.notification', 'notification_treatment'],
  ['treatment.model', 'treatment_model_name'],
] as const

/** The rows as the previous image wrote them: its names, which today's checks refuse. */
async function beforeTheRename(on: TreatmentOn) {
  for (const [table, check] of CHECKS)
    await on.rows(
      `alter table ${table} drop constraint ${check}, add constraint ${check} check (true)`,
    )
  function old(value: string) {
    return `replace(replace(replace(replace(${value}, 'sankhya__', 'sankhya_'), 'silver', 'tratado'), 'gold', 'negocio'), 'bronze', 'current')`
  }
  await on.rows(`update copies.lake_table set name = ${old('name')}`)
  await on.rows(`update access.data_grant set layer = ${old('layer')}`)
  await on.rows(`update treatment.version set inputs = ${old('inputs::text')}::jsonb,
    tests = ${old('tests::text')}::jsonb`)
  await on.rows(`update treatment.run set "select" = ${old('"select"::text')}::jsonb,
    pending = '[{"layer":"current","table":"sankhya_notas"}]'`)
  await on.rows(`update treatment.model_run set name = ${old('name')}`)
  await on.rows(`update notifications.notification set model_name = ${old('model_name')}`)
}

const WRITTEN = `select xcurrent.sankhya_notas, n.current, current_date, sankhya_notas.nunota
from current.sankhya_notas
join "tratado"."sankhya_parceiros" n on n.codparc = sankhya_notas.codparc
cross join NEGOCIO . meta, current.sankhya_vendedores xcurrent`

const REWRITTEN = `select xcurrent.sankhya_notas, n.current, current_date, sankhya__notas.nunota
from bronze.sankhya__notas
join silver."sankhya__parceiros" n on n.codparc = sankhya__notas.codparc
cross join gold.meta, bronze.sankhya__vendedores xcurrent`

const TESTS = [
  {
    id: 'confere',
    level: 'BLOCK',
    kind: 'MATCH',
    measure: { kind: 'COUNT' },
    control: 'select count(*) from bronze.sankhya__notas',
  },
  {
    id: 'parceiro',
    level: 'WARN',
    kind: 'RELATIONSHIP',
    column: 'codparc',
    to: { layer: 'silver', table: 'sankhya__parceiros', column: 'codparc' },
  },
]

/** A run that held the treated notes, so a notice names their model. */
async function heldRun(on: TreatmentOn) {
  await on.copyEnded()
  const [run] = await on.treatRuns()
  assert.ok(run !== undefined)
  const held = {
    name: 'silver__sankhya__notas',
    status: 'HELD',
    tests: [{ id: 'chave_unica', outcome: 'FAIL', failures: 2 }],
  }
  const result = treatResult(run.id, [held, built('silver__sankhya__parceiros')])
  await on.hub.treatment.hooks.closeStopped(on.companyId, run.id, {
    exitCode: 0,
    result: TreatTaskResult.parse(JSON.parse(result)),
  })
}

/** A member who reads one copied table and the whole treated layer. */
async function readerOfNotas(on: TreatmentOn) {
  const bia = await on.member('Bia', 'member')
  const [notas] = await on.rows(`select id from copies.lake_table where name = 'sankhya__notas'`)
  const reads = {
    ...NO_LAKE,
    bronze: { kind: 'TABLES', tables: [notas?.id] },
    silver: { kind: 'LAYER' },
  }
  const to = { kind: 'PERSON', personId: bia.id }
  const granted = await grantsOf(on.hub, on.companyId).lake(on.ana, to, reads)
  assert.equal(granted.statusCode, 204, granted.body)
}

function stored(on: TreatmentOn) {
  return Promise.all(
    [
      `select name from copies.lake_table order by name`,
      `select on_kind, layer, lake_table_id from access.data_grant order by on_kind, layer`,
      `select version_id, inputs, tests, hash from (select id as version_id, inputs, tests, hash from treatment.version) v order by version_id`,
      `select "select" from treatment.run order by started_at`,
      `select name from treatment.model_run order by name`,
      `select model_name from notifications.notification order by model_name`,
    ].map((query) => on.rows(query)),
  )
}

async function writtenAsBefore(on: TreatmentOn, modelId: string) {
  await beforeTheRename(on)
  await on.rows(`update treatment.version set sql = $1, inputs = $2 where model_id = $3`, [
    WRITTEN,
    JSON.stringify([
      { layer: 'current', table: 'sankhya_notas' },
      { layer: 'current', table: 'sankhya_vendedores' },
      { layer: 'negocio', table: 'meta' },
      { layer: 'tratado', table: 'sankhya_parceiros' },
    ]),
    modelId,
  ])
}

async function assertSqlRewritten(on: TreatmentOn, modelId: string, hash: string) {
  const [version] = await on.rows(
    `select sql, inputs, hash from treatment.version where model_id = $1`,
    [modelId],
  )
  assert.equal(version?.sql, REWRITTEN)
  const read = readModelSql(String(version?.sql))
  assert.ok(read.kind === 'QUERY', JSON.stringify(read))
  assert.deepEqual(read.inputs, [
    { layer: 'bronze', table: 'sankhya__notas' },
    { layer: 'bronze', table: 'sankhya__vendedores' },
    { layer: 'gold', table: 'meta' },
    { layer: 'silver', table: 'sankhya__parceiros' },
  ])
  assert.deepEqual(version?.inputs, read.inputs)
  assert.equal(version?.hash, hash, 'the token the screen read stays')
}

test('cada SQL guardado lê as mesmas tabelas pelos novos nomes, o acesso segue o mesmo e o aviso de antes abre a tabela', async (t) => {
  const on = await treatmentOn(t)
  await on.proposed('select nunota from bronze.sankhya__notas', 'meta')
  const venda = await on.proposed(
    'select nunota, codparc from bronze.sankhya__notas',
    'venda',
    TESTS,
  )

  await heldRun(on)
  await readerOfNotas(on)

  const today = await stored(on)
  const listed = await on.listed()

  await writtenAsBefore(on, venda.id)

  await on.rows(await MIGRATION)

  await assertSqlRewritten(on, venda.id, venda.version.hash)

  const after = await stored(on)
  const [tables, access, versions, runs, modelRuns, notices] = after
  assert.deepEqual(
    [tables, access, runs, modelRuns, notices],
    [0, 1, 3, 4, 5].map((i) => today[i]),
  )
  assert.deepEqual(
    versions?.map((row) => row.tests),
    today[2]?.map((row) => row.tests),
  )
  const [pending] = await on.rows(`select pending from treatment.run limit 1`)
  assert.deepEqual(pending?.pending, [{ layer: 'bronze', table: 'sankhya__notas' }])
  assert.deepEqual(
    (await on.listed()).tables.map((table) => [table.layer, table.name]),
    listed.tables.map((table) => [table.layer, table.name]),
  )

  const bell = await bellOf(on.hub, on.ana, `/api/companies/${on.companyId}`)
  assert.deepEqual(
    bell.notifications.map((each) => [each.table?.layer, each.table?.name]),
    [['silver', 'sankhya__notas']],
  )
  const approved = await on.approve(venda.id, venda.version.number, venda.version.hash)
  assert.equal(approved.statusCode, 200, approved.body)
})
