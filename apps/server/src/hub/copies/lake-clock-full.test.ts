import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LakeRunId } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import { NEXT_FULL } from './lake-due.ts'
import { lakeCopy } from './tables.ts'
import {
  AT_REGULAR,
  arrive,
  bornAtNoon,
  clockOn,
  dueIn,
  dueOf,
  failedBeforeClearing,
  fullDueIn,
  fullOf,
  NEXT_STEP,
  NEXT_SUNDAY,
} from './test-lake-clock.ts'
import { completed, lakeRunOn, queued, runsWith, sentOf, specOf } from './test-lake-run.ts'

const NOTAS = { source: 'TGFCAB', name: 'sankhya__notas', done: true }
const PARCEIROS = { source: 'TGFPAR', name: 'sankhya__parceiros', done: true }

/** The rounds the clock opened, each with what it asked of its task. */
async function wholes(on: Awaited<ReturnType<typeof lakeRunOn>>, connection: string) {
  const rows = await on.rows(
    `select id, whole from copies.lake_run where connection_id = $1 and started_at > now() - interval '1 hour' order by started_at`,
    [connection],
  )
  return rows.map((row) => ({ id: LakeRunId.parse(row.id), whole: row.whole }))
}

test('o domingo: uma rodada inteira, com todas as tabelas inteiras na máquina grande, e a leitura inteira seguinte é no outro domingo', async (t) => {
  const on = await lakeRunOn(t)
  await bornAtNoon(on)
  const connection = await on.copied([NOTAS, PARCEIROS])
  await fullDueIn(on, connection, '-1 minute')

  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()
  await on.runs.idle()

  const [round, ...others] = await wholes(on, connection)
  assert.deepEqual([round?.whole, others.length], [true, 0])
  const id = LakeRunId.parse(round?.id)
  assert.deepEqual(
    specOf(on, id).tables.map(({ name, whole }) => [name, whole]),
    [
      ['sankhya__notas', true],
      ['sankhya__notas_excluidas', true],
      ['sankhya__parceiros', true],
    ],
  )
  const [sent] = sentOf(on, id)
  assert.deepEqual([sent?.overrides.cpu, sent?.overrides.memory], ['2048', '4096'])
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)
  assert.deepEqual(await dueOf(on, connection, '24 hours'), NEXT_STEP)
})

test('o horário normal e o de domingo vencidos juntos dão uma rodada só, inteira', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '1h' })
  await dueIn(on, connection, '-1 minute')
  await fullDueIn(on, connection, '-1 minute')

  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()
  await on.runs.idle()

  assert.deepEqual(
    (await wholes(on, connection)).map((round) => round.whole),
    [true],
  )
  assert.equal(on.aws.tasks().length, 1)
})

test('a leitura inteira que vence entre a leitura do relógio e o disparo não vira uma rodada normal', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '1h' })
  await dueIn(on, connection, '-1 minute')
  let first = true
  const clock = clockOn(t, on, {
    start: async (...asked) => {
      if (first) await fullDueIn(on, connection, '-1 second')
      first = false
      return on.runs.iniciarRodada(...asked)
    },
  })
  await clock.start()
  await clock.wake()
  await on.runs.idle()

  assert.deepEqual(
    (await wholes(on, connection)).map((round) => round.whole),
    [true],
  )
})

test('rodada aberta no domingo: nenhuma começa, e o horário normal seguinte abre a inteira', async (t) => {
  const on = await lakeRunOn(t)
  await bornAtNoon(on)
  const connection = await on.copied([NOTAS], { interval: '2h' })
  const open = queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  await fullDueIn(on, connection, '-1 minute')

  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()

  assert.deepEqual(
    (await wholes(on, connection)).map((round) => round.whole),
    [false],
  )
  assert.deepEqual(await fullOf(on, connection), AT_REGULAR)

  await completed(on, open)
  await arrive(on, connection)
  await clock.wake()
  await on.runs.idle()
  assert.deepEqual(
    (await wholes(on, connection)).map((round) => round.whole),
    [false, true],
  )
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)
})

test('o login que falha, ou a limpeza que falha na segunda tabela: o horário normal seguinte abre a inteira de novo', async (t) => {
  const on = await lakeRunOn(t)
  await bornAtNoon(on)
  const connection = await on.copied([NOTAS, PARCEIROS], { interval: '2h' })
  const down = { login: true, forget: false }
  const runs = runsWith(t, on, {
    source: {
      ...on.hub.connectors.copies,
      open: async (at) =>
        down.login
          ? { kind: 'FAILED', code: 'COPY_SOURCE_UNREACHABLE', system: null }
          : on.hub.connectors.copies.open(at),
    },
    tables: {
      ...on.ports.tables,
      forget: async (where, of, table) =>
        down.forget && table === 'sankhya__parceiros'
          ? { kind: 'NO_ANSWER' }
          : on.ports.tables.forget(where, of, table),
    },
  })
  const clock = clockOn(t, on, { start: runs.iniciarRodada })
  await fullDueIn(on, connection, '-1 minute')
  await clock.start()
  async function served() {
    await clock.wake()
    await runs.idle()
    return (await wholes(on, connection)).map((round) => round.whole)
  }

  assert.deepEqual(await served(), [true])
  assert.deepEqual(await fullOf(on, connection), AT_REGULAR, 'the login failed')

  Object.assign(down, { login: false, forget: true })
  await arrive(on, connection)
  assert.deepEqual(await served(), [true, true])
  assert.deepEqual(await fullOf(on, connection), AT_REGULAR, 'a saved place was not cleared')

  down.forget = false
  await arrive(on, connection)
  assert.deepEqual(await served(), [true, true, true])
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)
  assert.equal(on.aws.tasks().length, 1)
})

test('a rodada normal que termina não quita a leitura inteira que espera', async (t) => {
  const on = await lakeRunOn(t)
  await bornAtNoon(on)
  const connection = await on.copied([NOTAS], { interval: '2h' })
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
  const clock = clockOn(t, on, { start: runs.iniciarRodada })
  await fullDueIn(on, connection, '-1 minute')
  await clock.start()
  await clock.wake()
  await runs.idle()
  assert.deepEqual(await fullOf(on, connection), AT_REGULAR, 'the login failed')

  down = false
  const now = queued(await runs.iniciarRodada(on.at, connection, 'NOW'))
  await runs.idle()
  await completed(on, now)

  assert.deepEqual(await fullOf(on, connection), AT_REGULAR)
})

test('dois Hubs no domingo: uma rodada inteira só', async (t) => {
  const on = await lakeRunOn(t)
  await bornAtNoon(on)
  const connection = await on.copied([NOTAS], { interval: '2h' })
  await fullDueIn(on, connection, '-1 minute')
  const read = Promise.withResolvers<void>()
  const served = Promise.withResolvers<void>()
  const late = clockOn(t, on, {
    start: async (...asked) => {
      read.resolve()
      await served.promise
      return on.runs.iniciarRodada(...asked)
    },
  })
  await late.start()
  await read.promise

  const first = clockOn(t, on)
  await first.start()
  await first.wake()
  await on.runs.idle()
  const [round] = await wholes(on, connection)
  await completed(on, LakeRunId.parse(round?.id))
  served.resolve()
  await late.wake()
  await on.runs.idle()

  assert.deepEqual(
    (await wholes(on, connection)).map((each) => each.whole),
    [true],
  )
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)
})

test('a leitura inteira que não limpou os pontos salvos é inteira mesmo quando o horário normal seguinte é o do domingo', {
  todo: 'lake-retry.ts takes an owed whole read for paid when it waits at the next Sunday slot',
}, async (t) => {
  const { on, connection, triedAgain } = await failedBeforeClearing(t, [NOTAS, LISTA])
  await on.hub.test.database.command(on.at, (tx) =>
    tx.update(lakeCopy).set({ fullDueAt: NEXT_FULL }).where(eq(lakeCopy.connectionId, connection)),
  )

  assert.deepEqual(await triedAgain(), { whole: true, attempt: 2 })
})
