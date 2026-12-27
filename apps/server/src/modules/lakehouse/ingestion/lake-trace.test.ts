import assert from 'node:assert/strict'
import { test } from 'node:test'
import { exported, trace, tracing } from '../../../infra/tracing/test-tracing.ts'
import { until } from '../../../testing/test-until.ts'

// Loaded after recording starts, as `--import` loads them in the program.
const { lakeCopyOn, NOTAS, runsOf } = await import('./test-lake-copy.ts')
const { drained, leave, result, running } = await import('./test-lake-queue.ts')
const { lakeRunOn } = await import('./test-lake-run.ts')

const { currentTraceId, inTrace } = trace

test('a rodada guarda o rastro do pedido que a abriu', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const traceId = await inTrace(null, 'request', async () => {
    const put = await on.put(connection, { tables: [NOTAS], interval: '24h', startDate: null })
    assert.equal(put.statusCode, 200, put.body)
    await on.hub.lakeRuns.idle()
    return currentTraceId()
  })

  const [run] = await runsOf(on, connection)
  const [row] = await on.rows(`select trace_parent from copies.lake_run where id = $1`, [run?.id])
  assert.equal(String(row?.trace_parent).split('-')[1], traceId)
  await tracing.flush()
  assert.ok(
    exported.some(
      (span) =>
        span.spanContext().traceId === traceId && span.attributes['conexus.run.id'] === run?.id,
    ),
    'the round is named on the trace of the request',
  )
  assert.ok(
    exported.some((span) => span.spanContext().traceId === traceId && span.name === 'aws RunTask'),
    'the start of the task in AWS is a span of the same trace',
  )
})

test('o fim da rodada volta ao rastro de quem a abriu, e a escuta da fila fica fora dele', async (t) => {
  const on = await lakeRunOn(t)
  await on.queue.start()
  const { traceId, round } = await inTrace(null, 'request', async () => ({
    traceId: currentTraceId(),
    round: await running(on),
  }))
  leave(on, round.run, result(round.run))
  on.aws.endTask(round.arn, 'EXITED', 0)
  await drained(on)

  function names() {
    return exported
      .filter((span) => span.spanContext().traceId === traceId)
      .map((span) => span.name)
  }
  // The message is acknowledged just before its span ends.
  await until(async () => {
    await tracing.flush()
    return names().includes('round.end')
  }, 'the end of the round joined the trace')
  assert.ok(!names().includes('aws ReceiveMessage'), 'the long poll hung on the request')
})
