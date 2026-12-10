import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TreatmentOn } from './test-treatment.ts'
import { built, treatmentOn, treatResult } from './test-treatment.ts'

/**
 * The open run of a Hub whose consumer of ECS's stops is out, as when the Hub was down while the
 * task stopped: the sweep is then the one reader of what the task left.
 */
async function open(on: TreatmentOn) {
  await on.hub.lakeRuns.queue.stop()
  await on.copyEnded()
  const [run] = (await on.treatRuns()).slice(-1)
  assert.ok(run !== undefined && run.state === 'RUNNING')
  return { run: run.id, arn: on.taskOf(run.id).arn }
}

async function stateOf(on: TreatmentOn, run: string) {
  const [row] = await on.rows(`select state, failure from treatment.run where id = $1`, [run])
  return row
}

function reasons(on: TreatmentOn) {
  return on.hub.lines
    .filter((line) => line.message === 'TREATMENT_RUN_SWEPT')
    .map(({ fields }) => fields.reason)
}

test('o varredor: a tarefa que a AWS não conhece fecha a rodada com TREAT_TASK_STOPPED', async (t) => {
  const on = await treatmentOn(t)
  const { run } = await open(on)
  const unknown = on.taskOf(run).arn.replace(/[0-9a-f]{32}$/, 'f'.repeat(32))
  await on.rows(`update treatment.run set task = $1 where id = $2`, [unknown, run])
  await on.hub.treatment.sweepAll()
  assert.deepEqual(await stateOf(on, run), { state: 'FAILED', failure: 'TREAT_TASK_STOPPED' })
  assert.deepEqual(reasons(on), ['MISSING'])
})

test('o varredor: a tarefa parada com o objeto deixado fecha a rodada com o resultado dele', async (t) => {
  const on = await treatmentOn(t)
  const { run } = await open(on)
  on.leaves(
    run,
    treatResult(
      run,
      ['silver__sankhya__notas', 'silver__sankhya__parceiros'].map((name) => built(name)),
    ),
  )
  await on.hub.treatment.sweepAll()
  assert.deepEqual(await stateOf(on, run), { state: 'DONE', failure: null })
  assert.deepEqual(reasons(on), ['STOPPED'])
})

test('o varredor não fecha pelo objeto que a AWS não respondeu: a rodada segue aberta e o varredor seguinte a fecha com o resultado', async (t) => {
  const on = await treatmentOn(t)
  const { run } = await open(on)
  on.leaves(
    run,
    treatResult(
      run,
      ['silver__sankhya__notas', 'silver__sankhya__parceiros'].map((name) => built(name)),
    ),
  )
  on.aws.silenceObjects({ gets: 3 })
  await on.hub.treatment.sweepAll()
  assert.deepEqual(await stateOf(on, run), { state: 'RUNNING', failure: null })

  on.aws.silenceObjects({ gets: 0 })
  await on.hub.treatment.sweepAll()
  assert.deepEqual(await stateOf(on, run), { state: 'DONE', failure: null })
})

test('o varredor: a tarefa parada sem objeto, ou com o sucesso e a saída diferente de 0, fecha a rodada com TREAT_TASK_STOPPED', async (t) => {
  const on = await treatmentOn(t)
  const { run, arn } = await open(on)
  on.aws.endTask(arn, 'EXITED')
  await on.hub.treatment.sweepAll()
  assert.deepEqual(await stateOf(on, run), { state: 'FAILED', failure: 'TREAT_TASK_STOPPED' })
  assert.deepEqual(reasons(on), ['STOPPED'])

  await on.copyEnded(['sankhya__notas'])
  const [, next] = await on.treatRuns()
  assert.ok(next !== undefined)
  on.leaves(next.id, treatResult(next.id, [built('silver__sankhya__notas')]), 1)
  await on.hub.treatment.sweepAll()
  assert.deepEqual(await stateOf(on, next.id), { state: 'FAILED', failure: 'TREAT_TASK_STOPPED' })
})

test('o varredor da cópia, ao abrir a rodada da ligação, não fecha a rodada de tratamento da empresa', async (t) => {
  const on = await treatmentOn(t)
  const { run } = await open(on)
  await on.rows(`update treatment.run set started_at = now() - interval '3 days' where id = $1`, [
    run,
  ])
  assert.equal((await on.run(on.connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  assert.deepEqual(await stateOf(on, run), { state: 'RUNNING', failure: null })
  await on.hub.treatment.sweepAll()
  assert.deepEqual(await stateOf(on, run), { state: 'FAILED', failure: 'TREAT_TASK_STOPPED' })
  assert.deepEqual(reasons(on), ['STALE'])
})
