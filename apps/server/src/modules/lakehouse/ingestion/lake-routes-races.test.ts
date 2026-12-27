import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { demote, revokedMidway } from '../../../platform/identity/test-races.ts'
import { TEST_ORIGIN } from '../../../testing/test-database.ts'
import type { Person } from '../../../testing/test-hub.ts'
import { until } from '../../../testing/test-until.ts'
import type { LakeCopyOn } from './test-lake-copy.ts'
import {
  counts,
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  PARCEIROS,
  runsOf,
} from './test-lake-copy.ts'

function stopOf(on: LakeCopyOn, connection: string, who: Person) {
  return on.hub.app.inject({
    method: 'POST',
    url: `${on.base}/${connection}/lake-copy/run/stop`,
    headers: { origin: TEST_ORIGIN, cookie: who.cookie },
  })
}

/** A connection whose copy of two tables ran once, and an administrator who manages copies. */
async function copiedWithAdmin(on: LakeCopyOn) {
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })).statusCode, 200)
  await finished(on, connection, ['sankhya__notas', 'sankhya__parceiros'])
  // Its parameter is gone, so the next start's pass has nothing to ask AWS or write.
  await on.rows(`update copies.lake_run set parameter_left = false`)
  return { connection, bia: await on.member('Bia', 'admin') }
}

test('Rodar agora com o papel tirado ao mesmo tempo: a retirada espera a rodada abrir; tirado antes, 404 e nenhuma rodada', async (t) => {
  const on = await lakeCopyOn(t)
  const { connection, bia } = await copiedWithAdmin(on)
  const [run, taken] = await revokedMidway(
    on.hub,
    { text: 'lock table copies.lake_run in share mode' },
    () => on.run(connection, {}, bia),
    () => demote(on.hub, on.ana, on.companyId, bia),
  )
  assert.deepEqual([run.statusCode, taken.statusCode], [202, 200], run.body)
  await on.hub.lakeRuns.idle()
  await finished(on, connection, ['sankhya__notas', 'sankhya__parceiros'])
  const rounds = (await runsOf(on, connection)).length

  const refused = await on.run(connection, {}, bia)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  assert.equal((await runsOf(on, connection)).length, rounds, 'no round opened')
})

test('parar a cópia com o papel tirado ao mesmo tempo: a retirada espera a parada; tirado antes, 404 e a AWS não é chamada', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  assert.equal((await on.put(connection, { tables: [NOTAS], ...DAILY })).statusCode, 200)
  await on.hub.lakeRuns.idle()
  const [round] = await runsOf(on, connection)
  const bia = await on.member('Bia', 'admin')
  const [stopped, taken] = await revokedMidway(
    on.hub,
    { text: 'select 1 from copies.lake_run where id = $1 for update', values: [round?.id] },
    () => stopOf(on, connection, bia),
    () => demote(on.hub, on.ana, on.companyId, bia),
  )
  assert.deepEqual([stopped.statusCode, taken.statusCode], [202, 200], stopped.body)

  // The stopped task's event reaches the queue after the stop answers, and its close calls AWS.
  await until(() => on.aws.calls().includes('DeleteMessage'), 'the queue closed the stopped round')
  const calls = on.aws.calls().length
  const refused = await stopOf(on, connection, bia)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  assert.deepEqual(on.aws.calls().slice(calls), [], 'the writer is not silenced')
})

test('salvar a cópia com o papel tirado ao mesmo tempo: a retirada espera a gravação; tirado antes, 404 e nenhuma tabela apagada no lago', async (t) => {
  const on = await lakeCopyOn(t)
  const { connection, bia } = await copiedWithAdmin(on)
  const [saved, taken] = await revokedMidway(
    on.hub,
    {
      text: 'select pg_advisory_xact_lock(hashtextextended($1, 0))',
      values: [`conexus.lake-copy:${connection}`],
    },
    () =>
      on.put(
        connection,
        { tables: [NOTAS, EXCLUIDAS, PARCEIROS], interval: '6h', startDate: null },
        bia,
      ),
    () => demote(on.hub, on.ana, on.companyId, bia),
  )
  assert.deepEqual([saved.statusCode, taken.statusCode], [200, 200], saved.body)

  const before = await counts(on)
  const calls = on.aws.calls().length
  const refused = await on.put(connection, { tables: [NOTAS, EXCLUIDAS], ...DAILY }, bia)
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])
  assert.deepEqual(await counts(on), before)
  assert.deepEqual(on.aws.calls().slice(calls), [], 'no table dropped in the lake')
})
