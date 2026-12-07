import assert from 'node:assert/strict'
import { test } from 'node:test'
import { until } from '../../platform/test-until.ts'
import { finished, lakeCopyOn, NOTAS, nextDueOf, PARCEIROS, runsOf } from './test-lake-copy.ts'
import { listed, named } from './test-lake-list.ts'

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
  const daily = { tables: [NOTAS], interval: '24h', startDate: null }
  await saved(on, connection, daily)
  assert.deepEqual(await stepsFromBirth(on, connection, '24 hours'), NEXT_STEP)
  await finished(on, connection, [NOTAS.name])

  await on.rows(`update copies.lake_copy set next_due_at = now() + interval '10 days'`)
  const planted = await nextDueOf(on, connection)
  await saved(on, connection, { ...daily, tables: [NOTAS, PARCEIROS] })
  await saved(on, connection, { ...daily, tables: [NOTAS, PARCEIROS], startDate: '2026-01-01' })
  assert.deepEqual(await nextDueOf(on, connection), planted, 'no other field moves it')
  await finished(on, connection, [NOTAS.name, PARCEIROS.name])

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
  const own = { source: 'TGFCAB', name: 'sankhya_filial_notas' }
  await saved(on, filial, { tables: [own], interval: 'MANUAL', startDate: null })

  await until(async () => (await runsOf(on, matriz)).length === 2, 'the late round of Matriz')
})
