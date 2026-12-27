import assert from 'node:assert/strict'
import { test } from 'node:test'
import { hubPorts } from '../../../infra/http/test-port.ts'
import { queued, serveEnvironment, withOwnerLock } from '../../../testing/test-database.ts'
import { startHub } from '../../../testing/test-hub-process.ts'
import { clockOn, dueIn, dueOf, NEXT_STEP } from './test-lake-clock.ts'
import { lakeRunOn, roundsOf } from './test-lake-run.ts'

/** A round's insert waits for the test's lock, so the Hub holds the claim of its due time, uncommitted. */
const HELD_INSERT = `
  create function copies.hold_round() returns trigger language plpgsql as
    'begin perform pg_advisory_xact_lock(1648); return new; end';
  create trigger hold_round before insert on copies.lake_run
    for each row execute function copies.hold_round()`

test('o Hub morto por SIGKILL entre a reserva do horário e o commit: a cópia segue vencida e outro Hub dá exatamente uma rodada', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([{ source: 'TGFCAB', name: 'sankhya__notas' }], {
    interval: '1h',
  })
  await dueIn(on, connection, '-1 minute')
  await on.rows(HELD_INSERT)
  const environment = serveEnvironment(t, on.hub.test.runtimeUrl, await hubPorts())

  await withOwnerLock(on.hub.test, 'select pg_advisory_xact_lock(1648)', [], async (release) => {
    const hub = startHub(t, environment)
    await hub.until('LISTENING')
    await queued(on.hub.test, 1)
    hub.kill('SIGKILL')
    await hub.exited
    await release()
  })
  assert.deepEqual(await roundsOf(on, connection), [], 'the dead Hub left no round')

  const clock = clockOn(t, on)
  await clock.start()
  await clock.wake()
  await on.runs.idle()

  const rounds = await roundsOf(on, connection)
  assert.equal(rounds.length, 1)
  assert.equal(on.aws.tasks().length, 1)
  assert.deepEqual(await dueOf(on, connection, '1 hour'), NEXT_STEP)
})
