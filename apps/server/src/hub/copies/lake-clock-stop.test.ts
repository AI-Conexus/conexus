import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { setTimeout as sleep } from 'node:timers/promises'
import { finished, lakeCopyOn, NOTAS, runsOf } from './test-lake-copy.ts'

/** A point of a start the test holds: `reached` once a start waits there. */
function gate() {
  const reached = Promise.withResolvers<void>()
  const open = Promise.withResolvers<void>()
  const state = { armed: false }
  async function pass() {
    if (!state.armed) return
    reached.resolve()
    await open.promise
  }
  return {
    pass,
    reached: reached.promise,
    arm: () => {
      state.armed = true
    },
    release: () => open.resolve(),
  }
}

/** A copy whose scheduled round is due, on a Hub whose start stops before its round opens and before `RunTask`. */
async function dueCopy(t: TestContext) {
  const before = gate()
  const launching = gate()
  // Registered before the Hub's own cleanup, which would wait on a start a failed test still holds.
  t.after(() => {
    before.release()
    launching.release()
  })
  const on = await lakeCopyOn(t, {
    tasks: (real) => ({
      ...real,
      deleteRun: async (...asked) => {
        await before.pass()
        return real.deleteRun(...asked)
      },
      start: async (...asked) => {
        await launching.pass()
        return real.start(...asked)
      },
    }),
  })
  const connection = await on.linked()
  const put = await on.put(connection, { tables: [NOTAS], interval: '1h', startDate: null })
  assert.equal(put.statusCode, 200, put.body)
  await finished(on, connection, [NOTAS.name])
  await on.rows(`update copies.lake_copy set next_due_at = now() - interval '1 minute'`)
  return { on, connection, before, launching }
}

function watched(work: Promise<void>) {
  const state = { ended: false }
  const done = work.then(() => {
    state.ended = true
  })
  return { state, done }
}

test('parada normal: o Hub espera a partida em mãos até a tarefa ficar gravada', async (t) => {
  const { on, connection, before, launching } = await dueCopy(t)
  before.arm()
  launching.arm()
  void on.hub.lakeClock.wake()
  await before.reached

  const stop = watched(on.hub.settle(new AbortController().signal))
  await sleep(300)
  assert.equal(stop.state.ended, false, 'the clock has not opened its round yet')
  before.release()
  await launching.reached
  await sleep(300)
  assert.equal(stop.state.ended, false, 'AWS has not started the machine yet')
  launching.release()
  await stop.done

  const [, run] = await runsOf(on, connection)
  assert.match(String(run?.task_arn), /^arn:aws:ecs:/)
})

test('parada normal: passado o prazo do desligamento, o Hub não espera mais pela partida', async (t) => {
  const { on, connection, launching } = await dueCopy(t)
  launching.arm()
  void on.hub.lakeClock.wake()
  await launching.reached
  const bound = new AbortController()

  const stop = watched(on.hub.settle(bound.signal))
  bound.abort()
  await stop.done

  const [, run] = await runsOf(on, connection)
  assert.equal(run?.task_arn, null, 'the start is still in hand')
})
