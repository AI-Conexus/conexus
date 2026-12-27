import assert from 'node:assert/strict'
import { test } from 'node:test'
import { until } from '../../../testing/test-until.ts'
import { bornAtNoon, fullDueIn, fullOf, NEXT_SUNDAY, NO_FULL } from './test-lake-clock.ts'
import {
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  nextDueOf,
  PARCEIROS,
  runsOf,
  specOf,
} from './test-lake-copy.ts'
import { listed, named, runsOf as tableRunsOf } from './test-lake-list.ts'
import { again, closed, counted, opened, openRun, rounds, T1, T2 } from './test-lake-rounds.ts'

type On = Awaited<ReturnType<typeof lakeCopyOn>>

async function saved(on: On, connection: string, body: object) {
  const put = await on.put(connection, body)
  assert.equal(put.statusCode, 200, put.body)
}

async function stepsFromBirth(on: On, connection: string, step: string) {
  const [row] = await on.rows(
    `select extract(epoch from next_due_at - date_trunc('minute', created_at))::bigint
              % extract(epoch from $2::interval)::bigint = 0 as on_step,
            next_due_at > now() and next_due_at <= now() + $2::interval as within
       from copies.lake_copy where connection_id = $1`,
    [connection, step],
  )
  return row
}

const NEXT_STEP = { on_step: true, within: true }

test('gravar a cópia: a próxima rodada nasce com ela e só a mudança de intervalo a move', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const daily = { tables: [NOTAS, EXCLUIDAS], interval: '24h', startDate: null }
  await saved(on, connection, daily)
  assert.deepEqual(await stepsFromBirth(on, connection, '24 hours'), NEXT_STEP)
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name])

  await on.rows(`update copies.lake_copy set next_due_at = now() + interval '10 days'`)
  const planted = await nextDueOf(on, connection)
  await saved(on, connection, { ...daily, tables: [NOTAS, EXCLUIDAS, PARCEIROS] })
  await saved(on, connection, {
    ...daily,
    tables: [NOTAS, EXCLUIDAS, PARCEIROS],
    startDate: '2026-01-01',
  })
  assert.deepEqual(await nextDueOf(on, connection), planted, 'no other field moves it')
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name, PARCEIROS.name])

  await saved(on, connection, { ...daily, interval: '15m' })
  assert.deepEqual(await stepsFromBirth(on, connection, '15 minutes'), NEXT_STEP)

  await saved(on, connection, { ...daily, interval: 'MANUAL' })
  assert.equal(await nextDueOf(on, connection), null)
  assert.equal(named(await listed(on), NOTAS.name).next, null)

  await saved(on, connection, { ...daily, interval: '1h' })
  assert.deepEqual(await stepsFromBirth(on, connection, '1 hour'), NEXT_STEP)
  const due = await nextDueOf(on, connection)
  assert.equal(named(await listed(on), NOTAS.name).next, due?.toISOString())
})

test('gravar uma cópia acorda o relógio: a que estava vencida roda', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await on.linked('Matriz')
  await saved(on, matriz, { tables: [NOTAS], interval: '1h', startDate: null })
  await finished(on, matriz, [NOTAS.name])
  await on.rows(`update copies.lake_copy set next_due_at = now() - interval '1 minute'`)

  const filial = await on.linked('Filial')
  const own = { source: 'TGFCAB', name: 'sankhya__filial_notas' }
  await saved(on, filial, { tables: [own], interval: 'MANUAL', startDate: null })

  await until(async () => (await runsOf(on, matriz)).length === 2, 'the late round of Matriz')
})

test('gravar a cópia: sem dizer a leitura inteira ela nasce semanal com o domingo; Desligada e Só manual não têm horário', async (t) => {
  const on = await lakeCopyOn(t)
  await bornAtNoon(on)
  const connection = await on.linked()
  const daily = { tables: [NOTAS, EXCLUIDAS], interval: '24h', startDate: null }
  async function shown() {
    const view = on.viewOf(await on.get(connection))
    const [row] = await on.rows(
      `select full_due_at from copies.lake_copy where connection_id = $1`,
      [connection],
    )
    const stored = row?.full_due_at instanceof Date ? row.full_due_at.toISOString() : null
    assert.equal(view.nextFull, stored)
    return view.fullRead
  }

  await saved(on, connection, daily)
  assert.equal(await shown(), 'WEEKLY')
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name])

  await saved(on, connection, { ...daily, fullRead: 'OFF' })
  assert.equal(await shown(), 'OFF')
  assert.deepEqual(await fullOf(on, connection), NO_FULL)

  await saved(on, connection, { ...daily, fullRead: 'WEEKLY' })
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)

  await saved(on, connection, { ...daily, interval: 'MANUAL' })
  assert.equal(await shown(), 'WEEKLY')
  assert.deepEqual(await fullOf(on, connection), NO_FULL)

  await saved(on, connection, daily)
  assert.deepEqual(await fullOf(on, connection), NEXT_SUNDAY)
})

test('gravar outra data inicial não move o domingo nem uma leitura inteira que espera nova tentativa', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const daily = { tables: [NOTAS, EXCLUIDAS], interval: '24h' }
  await saved(on, connection, { ...daily, startDate: null })
  await finished(on, connection, [NOTAS.name, EXCLUIDAS.name])
  async function due() {
    const [row] = await on.rows(
      `select full_due_at::text as at from copies.lake_copy where connection_id = $1`,
      [connection],
    )
    return row?.at
  }
  // Another day's Sunday, and a try that waits for the regular time.
  for (const away of ['5 days', '1 hour']) {
    await fullDueIn(on, connection, away)
    const planted = await due()
    await saved(on, connection, { ...daily, startDate: '2026-01-01' })
    await saved(on, connection, { ...daily, startDate: null })
    assert.equal(await due(), planted, away)
  }
})

test('salvar uma tabela a mais abre uma rodada só dela, e as outras ficam com a rodada que já tinham', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS])
  await closed(on, matriz, { kind: 'COMPLETE' }, [counted(NOTAS, 7, T1, T2, true)])

  await saved(on, matriz, { tables: [NOTAS, EXCLUIDAS, PARCEIROS], ...DAILY })
  await on.hub.lakeRuns.idle()

  const born = await openRun(on, matriz)
  assert.deepEqual(
    specOf(on, born).tables.map((table) => table.name),
    [PARCEIROS.name],
  )
  const [newest] = await rounds(on, matriz)
  assert.deepEqual(
    newest?.tables?.map((table) => table.name),
    [PARCEIROS.name],
  )
  const tables = await listed(on)
  function lastOf(name: string) {
    return named(tables, name).lastRun?.outcome
  }
  assert.deepEqual([lastOf(NOTAS.name), lastOf(PARCEIROS.name)], ['COMPLETE', 'RUNNING'])
  const history = await tableRunsOf(on, named(tables, NOTAS.name))
  assert.deepEqual(
    history.map((run) => run.outcome),
    ['COMPLETE'],
  )
  const view = on.viewOf(await on.get(matriz))
  const shown = view.tables.flatMap(({ copy }) =>
    copy.kind === 'MARKED' ? [[copy.name, copy.lastRun?.outcome ?? null]] : [],
  )
  // The list of deleted rows had no row in the first round, which gave it nothing.
  assert.deepEqual(Object.fromEntries(shown), {
    [NOTAS.name]: 'COMPLETE',
    [EXCLUIDAS.name]: null,
    [PARCEIROS.name]: 'RUNNING',
  })
})

test('salvar uma tabela nova deixa marcada a tentativa da tabela caída, e Só manual ainda a larga', async (t) => {
  const on = await lakeCopyOn(t)
  const matriz = await opened(on, 'Matriz', [NOTAS, EXCLUIDAS])
  const whole = [NOTAS, EXCLUIDAS].map((table) => counted(table, 7, T1, T2, true))
  await closed(on, matriz, { kind: 'COMPLETE' }, whole)
  await again(on, matriz)
  const down = { code: 'COPY_SOURCE_UNREACHABLE', table: null, system: null } as const
  await closed(on, matriz, { kind: 'ERROR', ...down }, [])
  function promised() {
    return on.rows(
      `select c.retry_due_at, r.retry_at, r.attempt from copies.lake_copy c
         join copies.lake_run r on r.connection_id = c.connection_id and r.retry_at is not null`,
    )
  }
  const before = await promised()
  assert.equal(before.length, 1)

  const tables = [NOTAS, EXCLUIDAS, PARCEIROS]
  await saved(on, matriz, { tables, ...DAILY })
  await closed(on, matriz, { kind: 'COMPLETE' }, [counted(PARCEIROS, 7, T1, T2, true)])
  assert.deepEqual(await promised(), before)

  await saved(on, matriz, { tables, interval: 'MANUAL', startDate: null })
  assert.deepEqual(await promised(), [])
})
