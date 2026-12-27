import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { lakeCopyOn, openRound, rowOf } from './test-lake-copy.ts'
import { answerOf, consumed, INTERRUPTED, linesOf, OPEN, stop } from './test-lake-stop.ts'

const SILENT = { kind: 'NO_ANSWER' } as const

test('parar com o parâmetro que a AWS não apaga: 503 e nada escrito', async (t) => {
  const on = await lakeCopyOn(t, {
    tasks: (real) => ({ ...real, deleteRun: async () => SILENT }),
  })
  const { connection, run, arn } = await openRound(on)

  const answered = await stop(on, connection)

  assert.deepEqual([answered.statusCode, codeOf(answered)], [503, 'COPY_AWS_UNAVAILABLE'])
  assert.deepEqual(await rowOf(on, run), { ...OPEN, stopped_by: null })
  assert.deepEqual(on.aws.tasks(), [{ arn, startedBy: run, stopped: false }])
})

test('parar com o StopTask sem resposta: 503, o pedido fica, a repetição pede de novo', async (t) => {
  let down = true
  const on = await lakeCopyOn(t, {
    tasks: (real) => ({
      ...real,
      stop: async (...asked) => (down ? SILENT : real.stop(...asked)),
    }),
  })
  const { connection, run } = await openRound(on)

  const refused = await stop(on, connection)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [503, 'COPY_AWS_UNAVAILABLE'])
  assert.deepEqual(await rowOf(on, run), { ...OPEN, stopped_by: on.ana.id })

  down = false
  assert.deepEqual(await answerOf(stop(on, connection)), [202, { stopping: true }])
  assert.equal(on.aws.tasks()[0]?.stopped, true)
})

test('a tarefa que sai sozinha depois do pedido de parar fecha INTERRUPTED, não como tarefa perdida', async (t) => {
  const on = await lakeCopyOn(t, { tasks: (real) => ({ ...real, stop: async () => SILENT }) })
  const { connection, run, arn } = await openRound(on)
  assert.equal((await stop(on, connection)).statusCode, 503)

  on.aws.endTask(arn, 'EXITED')
  await consumed(t, on, run)

  assert.deepEqual(await rowOf(on, run), { ...INTERRUPTED, stopped_by: on.ana.id })
  const [ended] = linesOf(on, 'COPY_RUN_ENDED')
  assert.deepEqual(
    [ended?.outcome, ended?.cause, ended?.asked, ended?.code],
    ['INTERRUPTED', 'ECS_STOPPED', true, undefined],
  )
})
