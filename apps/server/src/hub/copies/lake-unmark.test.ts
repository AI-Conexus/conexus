import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { codeOf } from '../identity/test-library.ts'
import {
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  PARCEIROS,
  runsOf,
  wholeOf,
} from './test-lake-copy.ts'

const OF_PARCEIROS = ['raw', 'bronze', 'silver'].map((area) => `${area}/sankhya__parceiros`)

/** A copy of two tables, built, whose AWS stops answering while the second one is unmarked. */
async function halfDropped(t: TestContext) {
  const aws = { silent: false }
  const on = await lakeCopyOn(t, {
    tables: (real) => ({
      ...real,
      forget: async (...asked) => (aws.silent ? { kind: 'NO_ANSWER' } : real.forget(...asked)),
    }),
  })
  const id = await on.linked()
  on.viewOf(await on.put(id, { tables: [NOTAS, PARCEIROS], ...DAILY }))
  await finished(on, id, ['sankhya__notas', 'sankhya__notas_excluidas', 'sankhya__parceiros'])
  on.aws.seedTables(...OF_PARCEIROS)
  /** The screen that unmarks, kept to be sent again. */
  const unmark = await on.fromSaved(id, { tables: [NOTAS, EXCLUIDAS] })
  aws.silent = true
  const refused = await on.send(id, unmark)
  aws.silent = false
  assert.equal(codeOf(refused), 'COPY_AWS_UNAVAILABLE')
  function parceiros() {
    return on.rows(
      `select rows, unmarked_at is not null as unmarked from copies.lake_table
       where name = 'sankhya__parceiros'`,
    )
  }
  // The lake is empty, and the Hub no longer says the table is copied.
  assert.deepEqual(on.aws.tables(), [])
  assert.deepEqual(await parceiros(), [{ rows: null, unmarked: true }])
  return { ...on, id, unmark, parceiros }
}

test('desmarcar que parou no meio termina quando a pessoa repete, e a tabela remarcada é lida inteira', async (t) => {
  const on = await halfDropped(t)

  const again = await on.send(on.id, on.unmark)

  assert.equal(again.statusCode, 200, again.body)
  assert.deepEqual(await on.parceiros(), [])
  on.viewOf(await on.put(on.id, { tables: [NOTAS, EXCLUIDAS, PARCEIROS] }))
  await on.hub.lakeRuns.idle()
  const [round] = (await runsOf(on, on.id)).slice(-1)
  assert.equal(wholeOf(on, round?.id).sankhya__parceiros, true)
})

test('a rodada termina o desmarcar antes de ler a cópia', async (t) => {
  const on = await halfDropped(t)

  assert.equal((await on.run(on.id)).statusCode, 202)
  await on.hub.lakeRuns.idle()

  assert.deepEqual(await on.parceiros(), [])
  const [round] = (await runsOf(on, on.id)).slice(-1)
  assert.ok(!('sankhya__parceiros' in wholeOf(on, round?.id)))
})

test('o início do Hub termina o desmarcar, e a última tabela leva a cópia', async (t) => {
  const on = await halfDropped(t)
  await on.rows(`update copies.lake_table set unmarked_at = now() where connection_id = $1`, [
    on.id,
  ])

  await on.hub.lakeClock.start()

  assert.deepEqual(await on.rows('select 1 from copies.lake_table'), [])
  assert.deepEqual(await on.rows('select 1 from copies.lake_copy'), [])
})
