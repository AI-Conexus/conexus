import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { until } from '../../../testing/test-until.ts'
import type { TreatmentOn } from './test-treatment.ts'
import { built, plantRun, tableOf, treatmentOn, treatResult } from './test-treatment.ts'

const BOTH = ['silver__sankhya__notas', 'silver__sankhya__parceiros'] as const

async function consuming(t: TestContext, on: TreatmentOn) {
  t.after(() => on.hub.lakeRuns.queue.stop())
  await on.hub.lakeRuns.queue.start()
}

test('size: before any run null; a closed run serves the bytes its result carried, absent stores null', async (t) => {
  const on = await treatmentOn(t)
  assert.equal(tableOf(await on.listed(), 'silver', 'sankhya__notas').bytes, null)
  await on.copyEnded()
  const [run] = await on.treatRuns()
  assert.ok(run !== undefined)
  on.leaves(run.id, treatResult(run.id, [built(BOTH[0], 3, 6_100_000), built(BOTH[1])]))
  await consuming(t, on)
  await until(
    async () => (await on.treatRuns()).every((each) => each.state !== 'RUNNING'),
    'closed',
  )
  await on.hub.treatment.idle()
  const view = await on.listed()
  assert.equal(tableOf(view, 'silver', 'sankhya__notas').bytes, 6_100_000)
  assert.equal(tableOf(view, 'silver', 'sankhya__parceiros').bytes, null)
})

test('size of the published table: held, failed and skipped keep it; a built null serves null', async (t) => {
  const on = await treatmentOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')
  const [current] = await on.rows('select lake_id from lake.company_lake')
  const lake = String(current?.lake_id)
  const name = 'gold__venda'
  async function bytesOf() {
    return tableOf(await on.listed(), 'gold', 'venda').bytes
  }
  assert.equal(await bytesOf(), null)
  await plantRun(on, { lake, state: 'DONE', hours: 5, rows: 50, bytes: 6_100_000 }, name)
  assert.equal(await bytesOf(), 6_100_000)
  for (const [status, hours] of [
    ['HELD', 4],
    ['FAILED', 3],
    ['SKIPPED', 2],
  ] as const) {
    await plantRun(on, { lake, state: 'DONE', hours, rows: null, status }, name)
    assert.equal(await bytesOf(), 6_100_000, status)
  }
  await plantRun(on, { lake, state: 'DONE', hours: 1, rows: 60, bytes: null }, name)
  assert.equal(await bytesOf(), null)
})
