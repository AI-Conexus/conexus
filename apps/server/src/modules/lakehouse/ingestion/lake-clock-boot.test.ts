import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hubPorts } from '../../../infra/http/test-port.ts'
import { serveEnvironment } from '../../../testing/test-database.ts'
import { call } from '../../../testing/test-hub.ts'
import { startHub } from '../../../testing/test-hub-process.ts'
import { until } from '../../../testing/test-until.ts'
import { bornAtNoon, clockOn, fullDueIn, fullOf, NEXT_SUNDAY, NO_FULL } from './test-lake-clock.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import { NOTAS as COPIED, DAILY, finished, lakeCopyOn } from './test-lake-copy.ts'
import { beforeEachDelete, leftRounds, marksOf } from './test-lake-parameters.ts'
import { lakeRunOn, testClock } from './test-lake-run.ts'

/** The clock's first write of a Hub's start fails, as with a database lost at that moment. */
const REFUSED_UPDATE = `
  create function copies.refuse_copy_update() returns trigger language plpgsql as
    'begin raise exception ''refused by the test''; end';
  create trigger refuse_copy_update before update on copies.lake_copy
    for each row execute function copies.refuse_copy_update()`

test('a partida do relógio falha com uma rodada aberta: o Hub sai com 1, para o Docker o subir de novo', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([{ source: 'TGFCAB', name: 'sankhya__notas' }])
  await on.rows(
    `insert into copies.lake_run (id, company_id, connection_id, started_at, whole, attempt)
     values (gen_random_uuid(), $1, $2, now(), false, 1)`,
    [on.companyId, connection],
  )
  await on.rows(REFUSED_UPDATE)

  const hub = startHub(t, serveEnvironment(t, on.hub.test.runtimeUrl, await hubPorts()))
  let code: number | null | undefined
  void hub.exited.then((exited) => {
    code = exited
  })
  await until(() => code !== undefined, 'the Hub whose start failed ends', 30_000)

  assert.equal(code, 1)
})

const NOTAS = { source: 'TGFCAB', name: 'sankhya__notas', done: true }

async function rounds(on: Awaited<ReturnType<typeof lakeRunOn>>, connection: string) {
  const rows = await on.rows(
    `select whole from copies.lake_run where connection_id = $1 and started_at > now() - interval '1 hour'`,
    [connection],
  )
  return rows.map((row) => row.whole)
}

test('a partida do Hub: a cópia que já existia ganha o domingo sem rodada; Desligada e Só manual ficam sem horário', async (t) => {
  const on = await lakeRunOn(t)
  await bornAtNoon(on)
  function copy(name: string, interval: string) {
    return on.copied([{ ...NOTAS, name: `t_${name}` }], { name, interval })
  }
  const existing = await copy('existente', '24h')
  const off = await copy('desligada', '24h')
  const manual = await copy('manual', 'MANUAL')
  await on.rows(`update copies.lake_copy set full_read = 'OFF' where connection_id = $1`, [off])
  await fullDueIn(on, off, '-1 minute')
  await fullDueIn(on, manual, '-1 minute')

  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()
  await on.runs.idle()

  assert.deepEqual(await fullOf(on, existing), NEXT_SUNDAY)
  assert.deepEqual(await fullOf(on, off), NO_FULL)
  assert.deepEqual(await fullOf(on, manual), NO_FULL)
  assert.deepEqual(await Promise.all([existing, off, manual].map((c) => rounds(on, c))), [
    [],
    [],
    [],
  ])
})

test('o Hub fora no domingo: uma rodada inteira atrasada na partida', async (t) => {
  const on = await lakeRunOn(t)
  await bornAtNoon(on)
  const connection = await on.copied([NOTAS])
  await fullDueIn(on, connection, '-3 days')

  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()
  await on.runs.idle()

  assert.deepEqual(await rounds(on, connection), [true])
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)
})

/** A connection with a copy that ran once and `old` earlier rounds whose parameter is in AWS. */
async function copyWithLeft(on: LakeCopyOn, old: number) {
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [COPIED], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas'])
  await leftRounds(on, connection, old)
  return connection
}

test('a passada do início apaga as credenciais esquecidas, e o Desligar seguinte termina na primeira tentativa', async (t) => {
  const on = await lakeCopyOn(t, { startPace: testClock() })
  const connection = await copyWithLeft(on, 99)
  assert.equal(await marksOf(on, connection), 100)

  await on.hub.lakeClock.start()
  await until(
    async () => (await marksOf(on, connection)) === 0,
    'the pass deleted them all',
    60_000,
  )

  const answered = await call(on.hub, on.ana, 'DELETE', `${on.base}/${connection}`)
  assert.equal(answered.statusCode, 200, answered.body)
  assert.deepEqual(on.aws.parameters(), [])
})

test('a passada do início apaga duas por segundo', async (t) => {
  const instants: number[] = []
  const on = await lakeCopyOn(t, {
    tasks: beforeEachDelete(() => void instants.push(performance.now())),
  })
  const connection = await copyWithLeft(on, 2)
  assert.equal(await marksOf(on, connection), 3)
  instants.length = 0

  await on.hub.lakeClock.start()
  await until(async () => (await marksOf(on, connection)) === 0, 'the pass deleted them all')

  const gaps = instants.slice(1).map((at, i) => at - (instants[i] ?? 0))
  assert.equal(gaps.length, 2)
  assert.ok(
    gaps.every((gap) => gap >= 450),
    `${gaps.map(Math.round)} ms between deletes`,
  )
})
