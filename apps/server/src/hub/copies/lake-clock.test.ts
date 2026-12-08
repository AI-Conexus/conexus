import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { LakeRunId } from '@conexus/hub-api'
import { silent } from '../../platform/test-database.ts'
import { until } from '../../platform/test-until.ts'
import {
  AT_REGULAR,
  arrive,
  clockOn,
  dueIn,
  dueOf,
  fullDueIn,
  fullOf,
  NEXT_STEP,
  NEXT_SUNDAY,
  NO_TIME,
  watchedDatabase,
} from './test-lake-clock.ts'
import {
  completed,
  lakeRunOn,
  queued,
  roundsOf,
  runsWith,
  sentOf,
  specOf,
} from './test-lake-run.ts'

const NOTAS = { source: 'TGFCAB', name: 'sankhya_notas', done: true }
const PARCEIROS = { source: 'TGFPAR', name: 'sankhya_parceiros', done: true }

/** The rounds the clock opened, each with what it asked of its task. */
async function wholes(on: Awaited<ReturnType<typeof lakeRunOn>>, connection: string) {
  const rows = await on.rows(
    `select id, whole from copies.lake_run where connection_id = $1 and started_at > now() - interval '1 hour' order by started_at`,
    [connection],
  )
  return rows.map((row) => ({ id: LakeRunId.parse(row.id), whole: row.whole }))
}

/** The rounds the clock opened: the finished round a planted table carries is a day old. */
async function opened(on: Awaited<ReturnType<typeof lakeRunOn>>, connection: string) {
  const [row] = await on.rows(
    `select count(*)::int as n from copies.lake_run where connection_id = $1 and started_at > now() - interval '1 hour'`,
    [connection],
  )
  return row?.n
}

test('dois Hubs, um depois do outro: o horário que um já serviu o outro não serve, mesmo tendo lido a cópia vencida', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '1h' })
  await dueIn(on, connection, '-1 minute')
  const read = Promise.withResolvers<void>()
  const served = Promise.withResolvers<void>()
  const errors: unknown[] = []
  const late = clockOn(t, on, {
    log: { ...silent, error: (fields) => void errors.push(fields) },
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
  const [round] = (await roundsOf(on, connection)).filter((row) => row.outcome === null)
  await completed(on, LakeRunId.parse(round?.id))
  served.resolve()
  await late.wake()
  await on.runs.idle()

  assert.equal(await opened(on, connection), 1)
  assert.equal(on.aws.tasks().length, 1)
  assert.deepEqual(errors, [], 'a time another Hub took is no failure')
  assert.deepEqual(await dueOf(on, connection, '1 hour'), NEXT_STEP)
})

test('a rodada ainda aberta no horário: nenhuma segunda começa e o horário anda', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '1h' })
  queued(await on.runs.iniciarRodada(on.at, connection, 'NOW'))
  await on.runs.idle()
  await dueIn(on, connection, '-1 minute')

  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()

  assert.equal(await opened(on, connection), 1)
  assert.equal(on.aws.tasks().length, 1)
  assert.deepEqual(await dueOf(on, connection, '1 hour'), NEXT_STEP)
})

test('a partida do Hub: o horário vazio, o que um Hub anterior deixou e o de Só manual se acertam sem rodada; o vencido dá uma atrasada', async (t) => {
  const on = await lakeRunOn(t)
  function copy(name: string, interval: string) {
    return on.copied([{ ...NOTAS, name: `t_${name}` }], { name, interval })
  }
  const empty = await copy('vazia', '15m')
  const stale = await copy('anterior', '15m')
  const manual = await copy('manual', 'MANUAL')
  const late = await copy('atrasada', '1h')
  await dueIn(on, stale, '3 days')
  await dueIn(on, manual, '-2 hours')
  await dueIn(on, late, '-3 hours')

  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()
  await on.runs.idle()

  assert.deepEqual(
    await Promise.all([empty, stale, manual, late].map((each) => opened(on, each))),
    [0, 0, 0, 1],
  )
  assert.deepEqual(await dueOf(on, empty, '15 minutes'), NEXT_STEP)
  assert.deepEqual(await dueOf(on, stale, '15 minutes'), NEXT_STEP)
  assert.deepEqual(await dueOf(on, manual, '15 minutes'), NO_TIME)
  assert.deepEqual(await dueOf(on, late, '1 hour'), NEXT_STEP)
})

test('o banco fora por três horários: o relógio tenta a cada minuto e, na volta, dá uma rodada atrasada', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '15m' })
  const { database, seen } = watchedDatabase(on)
  const clock = clockOn(t, on, { database })
  await clock.start()
  await clock.wake()
  await dueIn(on, connection, '-46 minutes')

  seen.out = () => true
  t.mock.timers.enable({ apis: ['setTimeout'] })
  await clock.wake()
  const tries: number[] = []
  for (const wait of [59_999, 1, 60_000]) {
    const before = seen.asked
    t.mock.timers.tick(wait)
    await new Promise((resolve) => setImmediate(resolve))
    tries.push(seen.asked - before)
  }
  assert.deepEqual(tries, [0, 1, 1], 'one try at each minute, none before')
  assert.equal(await opened(on, connection), 0)

  seen.out = () => false
  t.mock.timers.tick(60_000)
  t.mock.timers.reset()
  await clock.wake()
  await on.runs.idle()
  assert.equal(await opened(on, connection), 1)
  assert.deepEqual(await dueOf(on, connection, '15 minutes'), NEXT_STEP)
})

test('o banco que recusa só no disparo: a cópia segue vencida e a tentativa seguinte a roda', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '1h' })
  const { database, seen } = watchedDatabase(on)
  const clock = clockOn(t, on, { database })
  await clock.start()
  await clock.wake()
  await dueIn(on, connection, '-1 minute')
  let refused = false
  seen.out = (kind) => {
    if (kind === 'read' || refused) return false
    refused = true
    return true
  }

  await clock.wake()
  assert.equal(await opened(on, connection), 0)
  await clock.wake()
  await on.runs.idle()
  assert.equal(await opened(on, connection), 1)
})

test('uma falha que outra tentativa não resolve: a hora passa sem rodada, com o registro, e o horário anda', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '1h' })
  await dueIn(on, connection, '-1 minute')
  const failed: string[] = []
  const log = { ...silent, error: (_fields: unknown, message: string) => void failed.push(message) }
  const clock = clockOn(t, on, {
    log,
    start: async () => {
      throw new Error('a defect')
    },
  })
  await clock.start()
  await clock.wake()

  assert.deepEqual(failed, ['INTERNAL_UNEXPECTED'])
  assert.equal(await opened(on, connection), 0)
  assert.deepEqual(await dueOf(on, connection, '1 hour'), NEXT_STEP)
})

test('o relógio dispara sozinho no horário e, entre um horário e outro, não pergunta nada ao banco', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '1h' })
  const { database, seen } = watchedDatabase(on)
  const clock = clockOn(t, on, { database })
  await clock.start()
  await clock.wake()
  await dueIn(on, connection, '600 milliseconds')
  await clock.wake()

  const armed = seen.asked
  await sleep(200)
  assert.equal(seen.asked, armed, 'silent until the due time')
  await until(async () => (await opened(on, connection)) === 1, 'the round of the timer')
  await on.runs.idle()
  await sleep(300)
  const slept = seen.asked
  await sleep(500)
  assert.equal(seen.asked, slept, 'silent until the next one')

  await dueIn(on, connection, '600 milliseconds')
  await clock.wake()
  await dueIn(on, connection, '1 hour')
  await clock.wake()
  const moved = seen.asked
  await sleep(800)
  assert.equal(seen.asked, moved, 'the time that was moved away leaves no timer')
})

test('o fim do relógio espera os disparos em curso, mesmo quando um deles falha antes', async (t) => {
  const on = await lakeRunOn(t)
  const held = await on.copied([NOTAS], { interval: '1h' })
  const down = await on.copied([{ ...NOTAS, name: 't_filial' }], { name: 'Filial', interval: '1h' })
  await dueIn(on, held, '-1 minute')
  await dueIn(on, down, '-1 minute')
  const reached = Promise.withResolvers<void>()
  const release = Promise.withResolvers<void>()
  const { database, seen } = watchedDatabase(on)
  const clock = clockOn(t, on, {
    database,
    start: async (_at, connection) => {
      if (connection === held) {
        reached.resolve()
        await release.promise
        return { kind: 'NO_COPY' }
      }
      await reached.promise
      seen.out = (kind) => kind === 'command'
      return { kind: 'NO_COPY' }
    },
  })
  await clock.start()
  await reached.promise
  let stopped = false
  const stopping = clock.stop().then(() => {
    stopped = true
  })
  await sleep(300)
  assert.equal(stopped, false, 'one start is still in hand')
  seen.out = () => false
  release.resolve()
  await stopping
})

test('o domingo: uma rodada inteira, com todas as tabelas inteiras na máquina grande, e a leitura inteira seguinte é no outro domingo', async (t) => {
  const on = await lakeRunOn(t)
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
      ['sankhya_notas', true],
      ['sankhya_parceiros', true],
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
  const connection = await on.copied([NOTAS], { interval: '1h' })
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
  const connection = await on.copied([NOTAS, PARCEIROS], { interval: '1h' })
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
        down.forget && table === 'sankhya_parceiros'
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

test('dois Hubs no domingo: uma rodada inteira só', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS], { interval: '1h' })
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
