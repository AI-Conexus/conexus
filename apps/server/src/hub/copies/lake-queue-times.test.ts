import assert from 'node:assert/strict'
import { test } from 'node:test'
import { drained, leave, NOTAS, PARCEIROS, result, roundOf, running } from './test-lake-queue.ts'
import { lakeRunOn } from './test-lake-run.ts'

test('o fechamento guarda o início e o fim que o resultado trouxe; o resultado de uma imagem antiga, sem eles, fecha igual', async (t) => {
  const on = await lakeRunOn(t)
  const round = await running(on, [NOTAS, PARCEIROS])
  const counts = { read: 1, written: 1, rounded: 0, rows: 1, whole: true }
  const startedAt = '2026-12-07T14:01:00.000Z'
  const endedAt = '2026-12-07T14:03:00.000Z'
  const tables = [
    { name: NOTAS.name, ...counts, startedAt, endedAt },
    { name: PARCEIROS.name, ...counts, startedAt: endedAt, endedAt: null },
  ]
  leave(on, round.run, result(round.run, { kind: 'INTERRUPTED' }, tables))
  on.aws.endTask(round.arn, 'EXITED', 0)

  const old = await running(on, [{ source: 'TGFVEN', name: 'sankhya_vendedores' }], 'Antiga')
  leave(
    on,
    old.run,
    result(old.run, { kind: 'COMPLETE' }, [{ name: 'sankhya_vendedores', ...counts }]),
  )
  on.aws.endTask(old.arn, 'EXITED', 0)

  await on.queue.start()
  await drained(on)

  async function timesOf(run: string) {
    const rows = await on.rows(
      `select t.name, r.started_at, r.ended_at
         from copies.lake_table t join copies.lake_table_run r on r.table_id = t.id
        where r.run_id = $1 order by t.name`,
      [run],
    )
    return rows.map((row) => [row.name, row.started_at, row.ended_at])
  }
  assert.deepEqual(await timesOf(round.run), [
    [NOTAS.name, new Date(startedAt), new Date(endedAt)],
    [PARCEIROS.name, new Date(endedAt), null],
  ])
  assert.deepEqual(await timesOf(old.run), [['sankhya_vendedores', null, null]])
  assert.equal((await roundOf(on, old.run))?.outcome, 'COMPLETE')
})
