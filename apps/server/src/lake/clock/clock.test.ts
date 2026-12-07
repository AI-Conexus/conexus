// Source: issue #1648. Each connection's copy fires at its time by the Hub's own clock.
import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import type { LakeInterval } from '@conexus/hub-api'
import { CompanyId, ConnectionId, LakeRunId } from '@conexus/hub-api'
import type { LakeRuns, StartAnswer } from '../../hub/copies/public.ts'
import { lakeRunOn, roundsOf } from '../../hub/copies/test-lake-run.ts'
import { Failure } from '../../hub/identity/test-hub.ts'
import { silent } from '../../platform/test-database.ts'
import { until } from '../../platform/test-until.ts'
import { createLakeClock, cronOf } from './public.ts'

const AT_10_07 = new Date('2026-11-24T13:07:00Z')
const AT_11_07 = new Date('2026-11-24T14:07:00Z')
const MINUTE_MS = 60_000
const companyId = CompanyId.parse(crypto.randomUUID().replaceAll('-', ''))
const A = ConnectionId.parse('00000000-0000-4000-8000-00000000000a')
const B = ConnectionId.parse('00000000-0000-4000-8000-00000000000b')

function copyOf(connectionId: ConnectionId, interval: LakeInterval) {
  return { companyId, connectionId, interval, anchor: AT_10_07 }
}

/** The clock on a simulated time, with every start it asks for noted as `connection hh:mm` (UTC). */
function clockAt(
  t: TestContext,
  now: string,
  answer: (
    connection: ConnectionId,
    hour: string,
  ) => StartAnswer['kind'] | Promise<StartAnswer['kind']> = () => 'QUEUED',
) {
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: new Date(now) })
  const asked: string[] = []
  const start: LakeRuns['iniciarRodada'] = async (_at, connection) => {
    const hour = new Date().toISOString().slice(11, 16)
    asked.push(`${connection === A ? 'A' : 'B'} ${hour}`)
    const kind = await answer(connection, hour)
    return kind === 'QUEUED' ? { kind, run: LakeRunId.parse(crypto.randomUUID()) } : { kind }
  }
  const clock = createLakeClock({ start, log: silent })
  t.after(() => clock.stop())
  /** Moves the time on, letting what each timer began finish before the next. */
  async function pass(minutes: number) {
    for (let passed = 0; passed < minutes * MINUTE_MS; passed += MINUTE_MS / 4) {
      t.mock.timers.tick(MINUTE_MS / 4)
      await new Promise((resolve) => setImmediate(resolve))
    }
  }
  return { clock, asked, pass }
}

test('o relógio conta da hora em que a cópia nasceu, no fuso de São Paulo', () => {
  assert.equal(cronOf('15m', AT_10_07), '7,22,37,52 * * * *')
  assert.equal(cronOf('30m', AT_10_07), '7,37 * * * *')
  assert.equal(cronOf('1h', AT_10_07), '7 * * * *')
  assert.equal(cronOf('24h', AT_10_07), '7 10 * * *')
  assert.equal(cronOf('2h', AT_11_07), '7 1-23/2 * * *')
  assert.equal(cronOf('6h', AT_11_07), '7 5-23/6 * * *')
  assert.equal(
    cronOf('24h', new Date('2026-11-25T02:59:00Z')),
    '59 23 * * *',
    'the day of São Paulo',
  )
})

test('uma cópia de 15 min nascida no :07 roda no :07, :22, :37 e :52 sem ninguém pedir', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:00:00Z')
  clock.set(copyOf(A, '15m'))
  assert.equal(clock.next(A)?.toISOString(), '2026-12-07T13:07:00.000Z')
  await pass(60)
  assert.deepEqual(asked, ['A 13:07', 'A 13:22', 'A 13:37', 'A 13:52'])
})

test('a cópia diária roda às 10:07 de São Paulo', async (t) => {
  const { clock } = clockAt(t, '2026-12-07T12:00:00Z')
  clock.set(copyOf(A, '24h'))
  assert.equal(clock.next(A)?.toISOString(), '2026-12-07T13:07:00.000Z')
})

test('mudar o intervalo deixa um relógio só, e Só manual não deixa nenhum', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:00:00Z')
  clock.set(copyOf(A, '15m'))
  clock.set(copyOf(A, '30m'))
  await pass(60)
  assert.deepEqual(asked, ['A 13:07', 'A 13:37'])
  clock.set(copyOf(A, 'MANUAL'))
  assert.equal(clock.next(A), null)
  await pass(60)
  assert.equal(asked.length, 2)
})

test('a hora perdida com o Hub desligado roda uma vez na partida, e não uma por hora perdida', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:20:00Z')
  clock.start([{ ...copyOf(A, '1h'), lastStartedAt: new Date('2026-12-07T09:07:00.400Z') }])
  await pass(1)
  assert.deepEqual(asked, ['A 13:20'])
  await pass(60)
  assert.deepEqual(asked, ['A 13:20', 'A 14:07'])
})

test('a partida no próprio minuto da hora conta essa hora como perdida', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:07:00Z')
  clock.start([{ ...copyOf(A, '1h'), lastStartedAt: new Date('2026-12-07T12:07:00.400Z') }])
  await pass(1)
  assert.deepEqual(asked, ['A 13:07'])
})

test('a partida não roda nada se a última rodada é depois da hora, ou se a cópia nunca rodou', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:20:00Z')
  clock.start([
    { ...copyOf(A, '1h'), lastStartedAt: new Date('2026-12-07T13:07:00.400Z') },
    { ...copyOf(B, '1h'), lastStartedAt: null },
  ])
  await pass(40)
  assert.deepEqual(asked, [])
  await pass(10)
  assert.deepEqual(asked, ['A 14:07', 'B 14:07'])
})

test('o banco fora das 13:06 às 13:26 dá uma rodada atrasada às 13:26, e segue no horário', async (t) => {
  const ran: string[] = []
  const { clock, pass } = clockAt(t, '2026-12-07T13:00:00Z', (_connection, hour) => {
    if (hour >= '13:06' && hour < '13:26') throw new Failure('DATABASE_UNAVAILABLE')
    ran.push(hour)
    return 'QUEUED'
  })
  clock.set(copyOf(A, '15m'))
  await pass(60)
  assert.deepEqual(ran, ['13:26', '13:37', '13:52'])
})

test('mudar o intervalo durante a espera pelo banco encerra a nova tentativa', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:00:00Z', (_connection, hour) => {
    if (hour === '13:07') throw new Failure('DATABASE_UNAVAILABLE')
    return 'QUEUED'
  })
  clock.set(copyOf(A, '15m'))
  await pass(7.5)
  clock.set(copyOf(A, '1h'))
  await pass(30)
  assert.deepEqual(asked, ['A 13:07'])
})

test('uma ligação que falha não para a outra, e a própria roda na hora seguinte', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:00:00Z', (connection, hour) => {
    if (connection === A && hour === '13:07') throw new Error('a defect of this start')
    return 'QUEUED'
  })
  clock.set(copyOf(A, '15m'))
  clock.set(copyOf(B, '15m'))
  await pass(25)
  assert.deepEqual(asked, ['A 13:07', 'B 13:07', 'A 13:22', 'B 13:22'])
})

test('o relógio de uma ligação sem cópia sai no disparo', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:00:00Z', () => 'NO_COPY')
  clock.set(copyOf(A, '15m'))
  await pass(30)
  assert.deepEqual(asked, ['A 13:07'])
  assert.equal(clock.next(A), null)
})

test('um disparo antigo que responde sem cópia não tira o relógio novo', async (t) => {
  const held = Promise.withResolvers<StartAnswer['kind']>()
  const { clock, pass } = clockAt(t, '2026-12-07T13:00:00Z', () => held.promise)
  clock.set(copyOf(A, '15m'))
  await pass(7.5)
  clock.set(copyOf(A, '1h'))
  held.resolve('NO_COPY')
  await pass(1)
  assert.equal(clock.next(A)?.toISOString(), '2026-12-07T14:07:00.000Z')
})

test('parar o relógio tira todos, e encerra a espera pelo banco', async (t) => {
  const { clock, asked, pass } = clockAt(t, '2026-12-07T13:00:00Z', () => {
    throw new Failure('DATABASE_UNAVAILABLE')
  })
  clock.set(copyOf(A, '15m'))
  await pass(7.5)
  clock.stop()
  assert.equal(clock.next(A), null)
  await pass(30)
  assert.deepEqual(asked, ['A 13:07'])
})

test('o Hub que parte de novo roda a hora perdida, e não abre segunda rodada sobre a aberta', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied(
    [{ source: 'TGFPAR', name: 'sankhya_parceiros', done: true }],
    { interval: '15m' },
  )

  await on.hub.start()
  await until(() => on.aws.tasks().length > 0, 'the task of the missed hour')
  await on.hub.lakeRuns.idle()
  const rounds = await roundsOf(on, connection)
  assert.deepEqual(
    rounds.map((round) => round.outcome),
    ['COMPLETE', null],
  )
  assert.notEqual(on.hub.lakeClock.next(connection), null)

  // The open round now began before the copy's last due time, so the next start is due again.
  await on.rows(
    `update copies.lake_run set started_at = now() - interval '20 minutes' where ended_at is null`,
  )
  await on.hub.start()
  await until(
    () =>
      on.hub.lines.some(
        ({ fields, message }) =>
          message === 'COPY_RUN_SKIPPED' &&
          fields.reason === 'ALREADY_RUNNING' &&
          fields.cause === 'CLOCK',
      ),
    'the due start refused by the open round',
  )
  assert.equal((await roundsOf(on, connection)).length, 2)

  await on.hub.settle()
  assert.equal(on.hub.lakeClock.next(connection), null, 'a Hub ending takes its clocks first')
})
