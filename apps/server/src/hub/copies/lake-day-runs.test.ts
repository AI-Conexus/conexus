import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import type { DataRun } from '@conexus/hub-api'
import { DataRuns, LakeTableName } from '@conexus/hub-api'
import { grantsOf, NO_LAKE } from '../access/test-grants.ts'
import { personOn } from '../identity/test-hub.ts'
import { codeOf, plantCompany } from '../identity/test-library.ts'
import { lakeCopyOn, NOTAS, PARCEIROS, PRODUTOS } from './test-lake-copy.ts'
import type { On } from './test-lake-list.ts'
import { listed, named, read } from './test-lake-list.ts'
import type { RunEnd } from './test-lake-rounds.ts'
import { again, closed, counted, opened, openRun, rounds } from './test-lake-rounds.ts'

const DAY = '2026-12-10'
const FAILED_ON_PARCEIROS = {
  kind: 'ERROR',
  code: 'COPY_SOURCE_REFUSED',
  table: LakeTableName.parse(PARCEIROS.name),
  system: { status: 403, code: null, message: 'segredo da tabela' },
} as const
type Counted = ReturnType<typeof counted>

function urlOf(on: On, day: string) {
  return `/api/companies/${on.companyId}/data-runs?day=${day}`
}

async function dayOf(on: On, who = on.ana, day = DAY) {
  const answered = await read(on, urlOf(on, day), who)
  assert.equal(answered.statusCode, 200, answered.body)
  return { ...DataRuns.parse(answered.json()), body: answered.body }
}

/** Closes the connection's open round as `end`, started at `at` and two minutes long. */
async function ranAt(on: On, connection: string, end: RunEnd, at: string, tables: Counted[] = []) {
  const run = await openRun(on, connection)
  await closed(on, connection, end, tables)
  await on.rows(
    `update copies.lake_run set started_at = $2, ended_at = $2::timestamptz + interval '2 minutes' where id = $1`,
    [run, at],
  )
  return run
}

type Planted = Readonly<{
  state: 'STARTING' | 'DONE' | 'FAILED' | 'STOPPED'
  at: string
  models?: readonly Readonly<{ name: string; status: string; failure?: string; version?: string }>[]
  failure?: string
  stoppedBy?: string
}>

/** A treatment run of the company, with its tables, as the close writes them. */
async function treated(on: On, run: Planted) {
  const id = randomUUID()
  const open = run.state === 'STARTING'
  await on.rows(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, failure, stopped_by, started_at, ended_at)
     values ($1, $2, 'lago', 'NOW', $3, '[]', 1, $4, $5, $6, case when $7 then null else $6::timestamptz + interval '5 minutes' end)`,
    [id, on.companyId, run.state, run.failure ?? null, run.stoppedBy ?? null, run.at, open],
  )
  for (const model of run.models ?? [])
    await on.rows(
      `insert into treatment.model_run (run_id, company_id, name, version_id, status, rows, failure)
       values ($1, $2, $3, $4, $5, case when $5 = 'BUILT' then 3 end, $6)`,
      [id, on.companyId, model.name, model.version ?? null, model.status, model.failure ?? null],
    )
  return id
}

async function goldVersion(on: On) {
  const [model, version] = [randomUUID(), randomUUID()]
  await on.rows(
    `insert into treatment.model (id, company_id, name, description, created_by, created_at)
     values ($1, $2, 'venda', '', $3, now())`,
    [model, on.companyId, on.ana.id],
  )
  await on.rows(
    `insert into treatment.version (id, model_id, company_id, number, sql, inputs, hash, proposed_by, proposed_at)
     values ($1, $2, $3, 1, 'select 1', '[]', repeat('c', 64), $4, now())`,
    [version, model, on.companyId, on.ana.id],
  )
  return version
}

function shapeOf(run: DataRun) {
  if (run.kind === 'copy') return ['copy', run.connection.name, run.run.outcome, run.run.startedAt]
  return ['treatment', run.run.state, run.startedAt, run.models.map((model) => model.name)]
}

function countedHours(hours: readonly { ok: number; failed: number }[]) {
  return hours.flatMap((hour, at) =>
    hour.ok + hour.failed > 0 ? [[at, hour.ok, hour.failed]] : [],
  )
}

test('o dia da empresa: as cópias e os tratamentos que começaram no dia de Brasília, o mais novo primeiro, com a contagem de cada hora', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  await ranAt(on, matriz, { kind: 'COMPLETE' }, '2026-12-10T02:30:00.000Z', [counted(NOTAS, 4)])
  await again(on, matriz)
  await ranAt(on, matriz, { kind: 'COMPLETE' }, '2026-12-10T12:00:00.000Z', [counted(NOTAS, 5)])
  await again(on, matriz)
  await ranAt(on, matriz, FAILED_ON_PARCEIROS, '2026-12-11T02:30:00.000Z')
  await treated(on, {
    state: 'DONE',
    at: '2026-12-10T15:00:00.000Z',
    models: [
      { name: 'silver__sankhya__notas', status: 'BUILT' },
      { name: 'silver__sankhya__parceiros', status: 'HELD' },
      { name: 'silver__sankhya__produtos', status: 'SKIPPED' },
    ],
  })

  const day = await dayOf(on)

  assert.equal(day.day, DAY)
  assert.deepEqual(day.runs.map(shapeOf), [
    ['copy', 'Matriz', 'ERROR', '2026-12-11T02:30:00.000Z'],
    [
      'treatment',
      'DONE',
      '2026-12-10T15:00:00.000Z',
      ['sankhya__notas', 'sankhya__parceiros', 'sankhya__produtos'],
    ],
    ['copy', 'Matriz', 'COMPLETE', '2026-12-10T12:00:00.000Z'],
  ])
  const [failed, treatment, complete] = day.runs
  assert.ok(complete?.kind === 'copy' && complete.run.outcome === 'COMPLETE')
  assert.deepEqual([complete.interval, complete.run.written], ['24h', 5])
  assert.ok(treatment?.kind === 'treatment')
  assert.deepEqual(
    [treatment.cause, treatment.models[0]?.layer, treatment.models[0]?.version],
    ['NOW', 'silver', null],
  )
  assert.ok(failed?.kind === 'copy' && failed.run.outcome === 'ERROR')
  assert.equal(failed.run.failedTable, PARCEIROS.name)
  assert.deepEqual(countedHours(day.hours), [
    [9, 1, 0],
    [12, 0, 1],
    [23, 0, 1],
  ])
  assert.deepEqual((await dayOf(on, on.ana, '2026-12-09')).runs.map(shapeOf), [
    ['copy', 'Matriz', 'COMPLETE', '2026-12-10T02:30:00.000Z'],
  ])
})

test('o que a pessoa lê: a cópia de uma ligação que ela não lê não vem; a que caiu numa tabela que ela não lê vem sem o nome dela', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, PARCEIROS])
  await ranAt(on, matriz, FAILED_ON_PARCEIROS, '2026-12-10T13:00:00.000Z', [
    counted(NOTAS, 7),
    counted(PARCEIROS, 24_904),
  ])
  const filial = await opened(on, 'Filial', [PRODUTOS])
  await ranAt(on, filial, { kind: 'COMPLETE' }, '2026-12-10T14:00:00.000Z')
  const notas = named(await listed(on), NOTAS.name)
  const bia = await on.member('Bia', 'member')
  const grants = grantsOf(on.hub, on.companyId)
  const onlyNotas = { ...NO_LAKE, bronze: { kind: 'TABLES', tables: [notas.id] } }
  const caio = await on.member('Caio', 'member')

  assert.deepEqual((await dayOf(on, caio)).runs, [], 'quem não lê nada não vê cópia')
  const given = await grants.lake(on.ana, { kind: 'PERSON', personId: bia.id }, onlyNotas)
  assert.equal(given.statusCode, 204, given.body)
  const mine = await dayOf(on, bia)
  const all = await dayOf(on)

  assert.deepEqual(
    all.runs.map(shapeOf).map(([, name]) => name),
    ['Filial', 'Matriz'],
  )
  assert.deepEqual(
    mine.runs.map(shapeOf).map(([, name]) => name),
    ['Matriz'],
  )
  const [matrizRun] = mine.runs
  assert.ok(matrizRun?.kind === 'copy' && matrizRun.run.outcome === 'ERROR')
  assert.deepEqual(
    [
      matrizRun.run.failedTable,
      matrizRun.run.hiddenTable,
      matrizRun.run.read,
      matrizRun.run.system,
    ],
    [null, true, 7, null],
  )
  assert.equal(/parceiros|24904|segredo|Filial/.test(mine.body), false, mine.body)
  assert.deepEqual(countedHours(mine.hours), [[10, 0, 1]])

  await on.rows(`update copies.lake_table set source_table = 'TGFGONE' where name = $1`, [
    PARCEIROS.name,
  ])
  const [round] = await rounds(on, matriz)
  const undeclared = (await dayOf(on)).runs.find(
    (run) => run.kind === 'copy' && run.connection.id === matriz,
  )
  assert.ok(undeclared?.kind === 'copy' && undeclared.run.outcome === 'ERROR')
  assert.ok(round?.run.outcome === 'ERROR')
  assert.deepEqual(
    [undeclared.run.read, round.run.read],
    [7, 7],
    'a tabela que o kit não declara não soma',
  )
})

test('recusas: outra empresa não acha, o dia fora do formato é malformado, e o banco fora diz que está fora', async (t) => {
  const on = await lakeCopyOn(t)
  const stranger = await personOn(on.hub, { name: 'Fora', email: 'fora@example.test' })
  const outside = await read(on, urlOf(on, DAY), stranger)
  assert.deepEqual([outside.statusCode, codeOf(outside)], [404, 'NOT_FOUND'])
  for (const day of ['12-12-2026', '0000-01-01', '9999-12-31']) {
    const malformed = await read(on, urlOf(on, day), on.ana)
    assert.deepEqual([malformed.statusCode, codeOf(malformed)], [400, 'REQUEST_MALFORMED'], day)
  }

  await opened(on, 'Matriz', [NOTAS])
  await on.rows(`create function copies.refuse_read() returns boolean language plpgsql as $$
    begin raise exception 'down' using errcode = '57P01'; end $$`)
  await on.rows(
    'create policy down on copies.lake_table as restrictive for select using (copies.refuse_read())',
  )
  const down = await read(on, urlOf(on, DAY), on.ana)
  assert.deepEqual([down.statusCode, codeOf(down)], [503, 'DATABASE_UNAVAILABLE'])
})

test('outra empresa no mesmo Hub: a dona dela não recebe nem conta as rodadas da primeira, e o dia da primeira não a acha', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  await ranAt(on, matriz, { kind: 'COMPLETE' }, '2026-12-10T12:00:00.000Z', [counted(NOTAS, 5)])
  await treated(on, {
    state: 'FAILED',
    at: '2026-12-10T13:00:00.000Z',
    failure: 'TREAT_START_FAILED',
  })
  const eva = await personOn(on.hub, { name: 'Eva', email: 'eva@example.test' })
  const other = await plantCompany(on.hub.test, eva.id, 'Outra Empresa')

  const own = await read(on, `/api/companies/${other}/data-runs?day=${DAY}`, eva)
  const theirs = await read(on, urlOf(on, DAY), eva)

  assert.equal(own.statusCode, 200, own.body)
  const day = DataRuns.parse(own.json())
  assert.deepEqual([day.runs, countedHours(day.hours)], [[], []])
  assert.deepEqual([theirs.statusCode, codeOf(theirs)], [404, 'NOT_FOUND'])
  assert.equal((await dayOf(on)).runs.length, 2)
})

test('tratamentos que a pessoa lê: só as tabelas que ela alcança, e a rodada sem nenhuma, nem a frase da falha, não chega; quem administra vê tudo, até a rodada sem tabela', async (t) => {
  const on = await lakeCopyOn(t)
  const version = await goldVersion(on)
  const both = await treated(on, {
    state: 'DONE',
    at: '2026-12-10T12:00:00.000Z',
    models: [
      { name: 'silver__sankhya__notas', status: 'BUILT' },
      { name: 'gold__venda', status: 'BUILT', version },
    ],
  })
  await treated(on, {
    state: 'DONE',
    at: '2026-12-10T13:00:00.000Z',
    models: [{ name: 'gold__venda', status: 'FAILED', failure: 'gold.venda: coluna secreta' }],
  })
  await treated(on, {
    state: 'FAILED',
    at: '2026-12-10T14:00:00.000Z',
    failure: 'TREAT_START_FAILED',
  })
  await treated(on, { state: 'STARTING', at: '2026-12-10T15:00:00.000Z' })
  const bia = await on.member('Bia', 'member')
  const silver = { ...NO_LAKE, silver: { kind: 'LAYER' } }
  const grants = grantsOf(on.hub, on.companyId)
  const given = await grants.lake(on.ana, { kind: 'PERSON', personId: bia.id }, silver)
  assert.equal(given.statusCode, 204, given.body)

  const mine = await dayOf(on, bia)
  const all = await dayOf(on)

  assert.deepEqual(mine.runs.map(shapeOf), [
    ['treatment', 'DONE', '2026-12-10T12:00:00.000Z', ['sankhya__notas']],
  ])
  assert.equal(mine.runs[0]?.kind === 'treatment' && mine.runs[0].id, both)
  assert.equal(/secreta|venda|TREAT_START_FAILED/.test(mine.body), false, mine.body)
  assert.deepEqual(countedHours(mine.hours), [[9, 1, 0]])
  assert.deepEqual(all.runs.map(shapeOf), [
    ['treatment', 'STARTING', '2026-12-10T15:00:00.000Z', []],
    ['treatment', 'FAILED', '2026-12-10T14:00:00.000Z', []],
    ['treatment', 'DONE', '2026-12-10T13:00:00.000Z', ['venda']],
    ['treatment', 'DONE', '2026-12-10T12:00:00.000Z', ['venda', 'sankhya__notas']],
  ])
  const last = all.runs.at(-1)
  assert.ok(last?.kind === 'treatment')
  assert.deepEqual(
    last.models.map((model) => model.version),
    [1, null],
  )
  assert.deepEqual(countedHours(all.hours), [
    [9, 1, 0],
    [10, 0, 1],
    [11, 0, 1],
  ])
})

test('quem parou e saiu da empresa continua com o nome, na cópia e no tratamento', async (t) => {
  const on = await lakeCopyOn(t)
  const caio = await personOn(on.hub, { name: 'Caio', email: 'caio@example.test' })
  const matriz = await opened(on, 'Matriz', [NOTAS])
  const run = await ranAt(on, matriz, { kind: 'INTERRUPTED' }, '2026-12-10T12:00:00.000Z')
  await on.rows('update copies.lake_run set stopped_by = $2 where id = $1', [run, caio.id])
  await treated(on, { state: 'STOPPED', at: '2026-12-10T13:00:00.000Z', stoppedBy: caio.id })

  const { runs } = await dayOf(on)

  const [treatment, copy] = runs
  assert.ok(treatment?.kind === 'treatment' && treatment.run.state === 'STOPPED')
  assert.deepEqual(treatment.run.stoppedBy, { name: 'Caio' })
  assert.ok(copy?.kind === 'copy' && copy.run.outcome === 'INTERRUPTED')
  assert.deepEqual(copy.run.stoppedBy, { name: 'Caio' })
})
