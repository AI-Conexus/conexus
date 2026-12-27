import assert from 'node:assert/strict'
import { test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { queued, withOwnerLock } from '../../../testing/test-database.ts'
import { call } from '../../../testing/test-hub.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import { counts, DAILY, finished, lakeCopyOn, NOTAS } from './test-lake-copy.ts'
import { beforeEachDelete, leftRounds, marksOf, plantClosed } from './test-lake-parameters.ts'
import { silenceDelete } from './test-lake-queue.ts'

const GONE = { copies: 0, tables: 0, runs: 0, parameters: 0 }
/** Unmarking the last table takes the copy and its tables; the rounds that ran stay (card #2475). */
function unmarked(runs: number) {
  return { ...GONE, runs }
}

function unlink(on: LakeCopyOn, connection: string) {
  return call(on.hub, on.ana, 'DELETE', `${on.base}/${connection}`)
}

function unmarkAll(on: LakeCopyOn, connection: string) {
  return on.put(connection, { tables: [], ...DAILY })
}

/** A copy whose first round AWS refused to start and whose parameter it did not delete. */
async function leftByARefusedStart(on: LakeCopyOn) {
  const connection = await on.linked()
  on.aws.start.script('RunTask', 'REFUSED')
  silenceDelete(on)
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  assert.equal(on.aws.parameters().length, 1, 'the refused start left it')
  return connection
}

test('desligar apaga toda credencial esquecida; com a AWS calada, 503, a ligação fica e a repetição termina', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await leftByARefusedStart(on)
  on.aws.start.script('RunTask', 'REFUSED')
  silenceDelete(on) // the second start's pass over the first round
  silenceDelete(on) // the second round's own close
  assert.equal((await on.run(connection)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  const before = await counts(on)
  assert.equal(before.parameters, 2)

  silenceDelete(on)
  const refused = await unlink(on, connection)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [503, 'COPY_AWS_UNAVAILABLE'])
  assert.deepEqual(await counts(on), before)

  const answered = await unlink(on, connection)
  assert.equal(answered.statusCode, 200, answered.body)
  assert.deepEqual(await counts(on), GONE)
})

test('desmarcar a última tabela apaga a credencial esquecida; com a AWS calada, 503, a tabela fica e a repetição salva', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await leftByARefusedStart(on)

  silenceDelete(on)
  const refused = await unmarkAll(on, connection)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [503, 'COPY_AWS_UNAVAILABLE'])
  assert.deepEqual(await counts(on), { copies: 1, tables: 2, runs: 1, parameters: 1 })

  const saved = await unmarkAll(on, connection)
  assert.equal(saved.statusCode, 200, saved.body)
  assert.deepEqual(await counts(on), unmarked(1))
})

/** AWS taking 150 ms a delete, so 100 left parameters do not fit in one answer. */
const slow = beforeEachDelete(() => delay(150))

for (const [exit, ask, after] of [
  ['desligar', unlink, GONE],
  ['desmarcar a última tabela', unmarkAll, unmarked(100)],
] as const) {
  test(`cem rodadas antigas e a AWS lenta, ${exit}: cada resposta em menos de 9 s, cada 503 deixa menos, a repetição termina`, async (t) => {
    const on = await lakeCopyOn(t, { tasks: slow })
    const connection = await on.linked()
    assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
    await finished(on, connection, ['sankhya__notas'])
    await leftRounds(on, connection, 99)

    let left = await marksOf(on, connection)
    assert.equal(left, 100)
    let refusals = 0
    for (;;) {
      const began = performance.now()
      const answered = await ask(on, connection)
      const took = performance.now() - began
      assert.ok(took < 9_000, `answered in ${Math.round(took)} ms`)
      if (answered.statusCode === 200) break
      assert.deepEqual([answered.statusCode, codeOf(answered)], [503, 'COPY_AWS_UNAVAILABLE'])
      const now = await marksOf(on, connection)
      assert.ok(now < left, `${now} marks after ${left}`)
      left = now
      refusals += 1
    }
    assert.ok(refusals > 0, 'one answer was not enough')
    assert.deepEqual(await counts(on), after)
  })
}

test('a rodada que fechou depois do apagar segura a cópia: 503 e a cópia fica; a repetição salva', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas'])

  const refused = await withOwnerLock(
    on.hub.test,
    'select pg_advisory_xact_lock(hashtextextended($1, 0))',
    [`conexus.lake-copy:${connection}`],
    async (release) => {
      const saving = unmarkAll(on, connection)
      await queued(on.hub.test, 1, saving)
      assert.equal(await marksOf(on, connection), 0, 'drained before the transaction')
      await plantClosed(on, connection, 1)
      await release()
      return saving
    },
  )
  assert.deepEqual([refused.statusCode, codeOf(refused)], [503, 'COPY_AWS_UNAVAILABLE'])
  assert.equal(Object(await counts(on)).copies, 1)

  const saved = await unmarkAll(on, connection)
  assert.equal(saved.statusCode, 200, saved.body)
  assert.deepEqual(await counts(on), unmarked(2))
})

// The disconnection is held between its last check and the connection's delete.
test('uma rodada não abre entre a conferência e o apagar da ligação: ela espera e não acha mais a cópia', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas'])

  const [answered, opened] = await withOwnerLock(
    on.hub.test,
    'select id from connectors.connection where id = $1 for key share',
    [connection],
    async (release) => {
      const leaving = unlink(on, connection)
      await queued(on.hub.test, 1, leaving)
      const opening = plantClosed(on, connection, 1).then(
        () => 'opened',
        () => 'refused',
      )
      await queued(on.hub.test, 2, opening)
      await release()
      return Promise.all([leaving, opening])
    },
  )
  assert.equal(answered.statusCode, 200, answered.body)
  assert.equal(opened, 'refused')
  assert.deepEqual(await counts(on), GONE)
})
