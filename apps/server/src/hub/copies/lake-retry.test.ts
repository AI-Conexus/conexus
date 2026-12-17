import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { ConnectionId, LakeRunFailureCode, LakeRunId } from '@conexus/hub-api'
import {
  LakeCopyRun,
  LakeRunId as LakeRunIdSchema,
  LakeTableName,
  SourceTableId,
} from '@conexus/hub-api'
import { sql } from 'drizzle-orm'
import { queued as waitingOnLock } from '../../platform/test-database.ts'
import { call } from '../identity/test-hub.ts'
import { AT_REGULAR, clockOn, fullDueIn, fullOf, NEXT_SUNDAY } from './test-lake-clock.ts'
import { DAILY, EXCLUIDAS, finished, lakeCopyOn, NOTAS as MARKED } from './test-lake-copy.ts'
import type { LakeRunOn } from './test-lake-run.ts'
import { completed, lakeRunOn, queued, runsWith } from './test-lake-run.ts'

const NOTAS = { source: 'TGFCAB', name: 'sankhya__notas', done: true }
/** Its removal list, read once too: a table never read makes the round a first load. */
const LISTA = { source: 'TGFCAB_EXC', name: 'sankhya__notas_excluidas', done: true }

type RunEnd = Parameters<LakeRunOn['runs']['closeLakeRun']>[1]['end']
type Claim = NonNullable<Parameters<LakeRunOn['runs']['iniciarRodada']>[4]>

const QTDNEG = {
  name: 'QTDNEG',
  from: { type: 'bigint', decimal: null },
  to: { type: 'numeric', decimal: { precision: 12, scale: 2 } },
} as const

function failure(code: LakeRunFailureCode): RunEnd {
  const column = code === 'COPY_COLUMN_TYPE_CHANGED' ? { column: QTDNEG } : {}
  return { kind: 'ERROR', code, table: null, system: null, ...column }
}

function closed(on: Pick<LakeRunOn, 'runs' | 'at'>, run: LakeRunId, end: RunEnd) {
  return on.runs.closeLakeRun(on.at, { run, end, tables: [], cause: 'RESULT' })
}

async function started(on: LakeRunOn, connection: ConnectionId, asked = { whole: false }) {
  const run = queued(await on.runs.iniciarRodada(on.at, connection, 'NOW', asked))
  await on.runs.idle()
  return run
}

/** The try the round set, in whole seconds after its end, and the copy's pending one beside it. */
async function triesOf(on: Pick<LakeRunOn, 'rows'>, run: string) {
  const [row] = await on.rows(
    `select r.attempt, round(extract(epoch from r.retry_at - r.ended_at))::int as after,
            c.retry_due_at is not distinct from r.retry_at as same,
            c.retry_due_at is not null as pending
       from copies.lake_run r join copies.lake_copy c on c.connection_id = r.connection_id
      where r.id = $1`,
    [run],
  )
  return row
}

const SET_FIRST = { attempt: 1, after: 180, same: true, pending: true }
const NONE = { attempt: 1, after: null, same: true, pending: false }

async function retryArrives(on: Pick<LakeRunOn, 'rows'>, connection: string) {
  await on.rows(
    `update copies.lake_copy set retry_due_at = statement_timestamp() - interval '1 second'
      where connection_id = $1`,
    [connection],
  )
}

/** The round the clock opens when the pending try is due. */
async function tried(
  t: TestContext,
  on: LakeRunOn,
  connection: ConnectionId,
  start = on.runs.iniciarRodada,
) {
  await retryArrives(on, connection)
  const opened: LakeRunId[] = []
  const clock = clockOn(t, on, {
    start: async (...asked) => {
      const answer = await start(...asked)
      opened.push(queued(answer))
      return answer
    },
  })
  await clock.start()
  await clock.wake()
  await on.runs.idle()
  await clock.stop()
  assert.equal(opened.length, 1)
  return LakeRunIdSchema.parse(opened[0])
}

for (const code of [
  'COPY_SOURCE_UNREACHABLE',
  'COPY_LAKE_UNAVAILABLE',
  'COPY_TASK_LOST',
  'COPY_LAKE_WRITE_FAILED',
  'COPY_SOURCE_BRIDGE_OFFLINE',
  'COPY_SOURCE_CONNECTION_DROPPED',
] as const) {
  test(`${code}: a segunda tentativa 3 minutos depois, a terceira 9 depois da segunda, e nenhuma quarta`, async (t) => {
    const on = await lakeRunOn(t)
    const connection = await on.copied([NOTAS, LISTA])
    const first = await started(on, connection)
    await closed(on, first, failure(code))
    assert.deepEqual(await triesOf(on, first), SET_FIRST)

    const second = await tried(t, on, connection)
    assert.equal((await triesOf(on, second))?.pending, false, 'the start takes the pending try')
    await closed(on, second, failure(code))
    assert.deepEqual(await triesOf(on, second), { ...SET_FIRST, attempt: 2, after: 540 })

    const third = await tried(t, on, connection)
    await closed(on, third, failure(code))
    assert.deepEqual(await triesOf(on, third), { ...NONE, attempt: 3 })
  })
}

for (const code of [
  'COPY_SOURCE_NEEDS_REAUTH',
  'COPY_SOURCE_REFUSED',
  'COPY_SOURCE_UNREADABLE',
  'COPY_SOURCE_EMPTIED',
  'COPY_PUBLISH_FAILED',
  'COPY_COLUMN_TYPE_CHANGED',
] as const) {
  test(`${code} não é tentada de novo`, async (t) => {
    const on = await lakeRunOn(t)
    const connection = await on.copied([NOTAS, LISTA])
    const run = await started(on, connection)
    await closed(on, run, failure(code))
    assert.deepEqual(await triesOf(on, run), NONE)
  })
}

test('a rodada interrompida, e a que uma pessoa mandou parar, não são tentadas de novo', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS, LISTA])
  const interrupted = await started(on, connection)
  await closed(on, interrupted, { kind: 'INTERRUPTED' })
  assert.deepEqual(await triesOf(on, interrupted), NONE)

  const asked = await started(on, connection)
  const [member] = await on.rows(`select user_id from auth.member where company_id = $1`, [
    on.companyId,
  ])
  await on.rows(`update copies.lake_run set stopped_by = $1 where id = $2`, [
    member?.user_id,
    asked,
  ])
  await closed(on, asked, failure('COPY_SOURCE_UNREACHABLE'))
  assert.deepEqual(await triesOf(on, asked), NONE)
})

test('Só manual, a primeira carga e a tabela confirmada vazia não são tentadas de novo', async (t) => {
  const on = await lakeRunOn(t)
  const manual = await on.copied([NOTAS, LISTA], { interval: 'MANUAL' })
  const first = await on.copied([{ ...NOTAS, name: 't_nova', done: false }], { name: 'Nova' })
  const emptied = await on.copied([{ ...NOTAS, name: 't_vazia' }], { name: 'Vazia' })

  const rounds = [await started(on, manual), await started(on, first)]
  rounds.push(
    queued(
      await on.runs.iniciarRodada(on.at, emptied, 'NOW', {
        whole: false,
        mayEmpty: SourceTableId.parse('TGFCAB'),
      }),
    ),
  )
  await on.runs.idle()
  for (const run of rounds) {
    await closed(on, run, failure('COPY_SOURCE_UNREACHABLE'))
    assert.deepEqual(await triesOf(on, run), NONE)
  }
})

test('Rodar agora antes da hora é uma rodada nova: a tentativa marcada some, também da rodada que a marcou', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS, LISTA])
  const first = await started(on, connection)
  await closed(on, first, failure('COPY_SOURCE_UNREACHABLE'))

  const now = await started(on, connection)

  assert.deepEqual(await triesOf(on, first), NONE)
  assert.deepEqual(await triesOf(on, now), { ...NONE, after: null })
})

test('o horário que não abre rodada larga a tentativa vencida, e o relógio não fica a repeti-la', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS, LISTA])
  const first = await started(on, connection)
  await closed(on, first, failure('COPY_SOURCE_UNREACHABLE'))
  await retryArrives(on, connection)
  let asked = 0
  const clock = clockOn(t, on, {
    start: async () => {
      asked += 1
      throw new Error('a defect')
    },
  })
  await clock.start()
  await clock.wake()
  await clock.wake()

  assert.equal(asked, 1)
  assert.deepEqual(await triesOf(on, first), NONE)
})

test('o fim que marca a tentativa acorda o relógio, e só ele: o segundo fim da mesma rodada não marca outra', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS, LISTA])
  let woken = 0
  const runs = runsWith(t, on, {
    retrySet: () => {
      woken += 1
    },
  })
  const run = queued(await runs.iniciarRodada(on.at, connection, 'NOW'))
  await runs.idle()
  const of = { runs, at: on.at }
  await closed(of, run, failure('COPY_SOURCE_UNREACHABLE'))
  const [first] = await on.rows(`select retry_due_at from copies.lake_copy`)

  const again = await closed(of, run, failure('COPY_TASK_LOST'))

  assert.equal(again.kind, 'ALREADY_CLOSED')
  assert.deepEqual(await on.rows(`select retry_due_at from copies.lake_copy`), [first])
  assert.equal(woken, 1)
})

test('a leitura inteira que não limpou os pontos salvos é inteira também na nova tentativa', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS, LISTA])
  let down = true
  const runs = runsWith(t, on, {
    source: {
      ...on.hub.connectors.copies,
      open: async (at) =>
        down
          ? { kind: 'FAILED', code: 'COPY_SOURCE_UNREACHABLE', system: null }
          : on.hub.connectors.copies.open(at),
    },
  })
  await fullDueIn(on, connection, '-1 minute')
  const clock = clockOn(t, on, { start: runs.iniciarRodada })
  await clock.start()
  await clock.wake()
  await runs.idle()
  await clock.stop()
  assert.deepEqual(await fullOf(on, connection), AT_REGULAR, 'the login failed')

  down = false
  const retry = await tried(t, on, connection, runs.iniciarRodada)
  await runs.idle()

  const [row] = await on.rows(`select whole, attempt from copies.lake_run where id = $1`, [retry])
  assert.deepEqual(row, { whole: true, attempt: 2 })
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)
})

test('a leitura inteira que já limpou os pontos salvos continua de onde parou na nova tentativa', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS, LISTA])
  await fullDueIn(on, connection, '-1 minute')
  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()
  await on.runs.idle()
  await clock.stop()
  const [whole] = await on.rows(
    `select id, whole from copies.lake_run where ended_at is null and connection_id = $1`,
    [connection],
  )
  assert.equal(whole?.whole, true)
  await closed(on, LakeRunIdSchema.parse(whole?.id), failure('COPY_TASK_LOST'))

  const retry = await tried(t, on, connection)

  const [row] = await on.rows(`select whole, attempt from copies.lake_run where id = $1`, [retry])
  assert.deepEqual(row, { whole: false, attempt: 2 })
  await completed(on, retry)
  assert.deepEqual((await triesOf(on, retry))?.pending, false)
})

test('a tela lê a tentativa de cada rodada e a hora marcada; passar a Só manual larga a tentativa', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const copy = { ...DAILY, tables: [MARKED, EXCLUIDAS] }
  assert.equal((await on.put(connection, copy)).statusCode, 200)
  const names = [MARKED.name, EXCLUIDAS.name].map((name) => LakeTableName.parse(name))
  await finished(on, connection, names)
  assert.equal((await on.run(connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  const [open] = await on.rows(`select id from copies.lake_run where ended_at is null`)
  await on.hub.lakeRuns.closeLakeRun(on.at, {
    run: LakeRunIdSchema.parse(open?.id),
    end: failure('COPY_SOURCE_UNREACHABLE'),
    tables: [],
    cause: 'RESULT',
  })

  async function newest() {
    const url = `${on.base}/${connection}/lake-copy/runs`
    const response = await call(on.hub, on.ana, 'GET', url)
    const [round] = LakeCopyRun.array().parse(response.json())
    assert.ok(round?.run.outcome === 'ERROR')
    return round.run
  }
  const [stored] = await on.rows(`select retry_due_at from copies.lake_copy`)
  const run = await newest()
  assert.ok(stored?.retry_due_at instanceof Date)
  assert.deepEqual([run.attempt, run.retryAt], [1, stored.retry_due_at.toISOString()])

  assert.equal((await on.put(connection, { ...copy, interval: 'MANUAL' })).statusCode, 200)

  assert.equal((await newest()).retryAt, null)
  assert.deepEqual(await on.rows(`select retry_due_at from copies.lake_copy`), [
    { retry_due_at: null },
  ])
})

test('o fim que marca a tentativa, enquanto o relógio abre a rodada da mesma cópia, espera a vez: nada se prende (40P01)', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS, LISTA])
  const run = await started(on, connection)
  let closing: ReturnType<typeof closed> | undefined
  // As the clock's claim takes them: the copy's row first, then the round, in one transaction.
  const claim: Claim = (work) =>
    on.hub.test.database.command(on.at, async (tx) => {
      await tx.execute(
        sql`update copies.lake_copy set next_due_at = next_due_at where connection_id = ${connection}`,
      )
      closing = closed(on, run, failure('COPY_SOURCE_UNREACHABLE'))
      await waitingOnLock(on.hub.test, 1, closing)
      return work(tx)
    })

  const opening = await on.runs.iniciarRodada(on.at, connection, 'CLOCK', { whole: false }, claim)

  assert.deepEqual(opening, { kind: 'ALREADY_RUNNING' })
  assert.equal((await closing)?.kind, 'CLOSED')
  assert.deepEqual(await triesOf(on, run), SET_FIRST)
})
