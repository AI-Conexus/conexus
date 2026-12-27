import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { ConnectionId, LakeTableName, LakeTablesOfConnection } from '@conexus/contracts'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { queued, withOwnerLock } from '../../../testing/test-database.ts'
import {
  DAILY,
  EXCLUIDAS,
  finished,
  lakeCopyOn,
  NOTAS,
  PARCEIROS,
  PRODUTOS,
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

/** A copy of two tables where a round opens after the next save read the copy and before it commits. */
async function roundInTheSave(t: TestContext) {
  const on = await lakeCopyOn(t)
  const id = await on.linked()
  on.viewOf(await on.put(id, { tables: [NOTAS, EXCLUIDAS, PARCEIROS], ...DAILY }))
  const first = ['sankhya__notas', 'sankhya__notas_excluidas', 'sankhya__parceiros']
  await finished(on, id, first)
  const only = first.map((name) => LakeTableName.parse(name))
  // Held, the row the save unmarks stops it at that write, past its read of the open rounds.
  const saved = await withOwnerLock(
    on.hub.test,
    `select 1 from copies.lake_table where connection_id = $1 and source_table = 'TGFPAR'
     for no key update`,
    [id],
    async (release) => {
      const saving = on.put(id, { tables: [NOTAS, EXCLUIDAS, PRODUTOS] })
      await queued(on.hub.test, 1, saving)
      const connection = ConnectionId.parse(id)
      await on.hub.lakeRuns.iniciarRodada(on.at, connection, 'NOW', { whole: false, only })
      await release()
      return saving
    },
  )
  return { ...on, id, saved, first }
}

function savedNames(response: { json(): unknown }) {
  return LakeTablesOfConnection.parse(response.json())
    .saved.tables.map((table) => table.name)
    .toSorted()
}

test('a tabela desmarcada com uma rodada aberta no meio não conta como marcada, e remarcar espera a remoção', async (t) => {
  const on = await roundInTheSave(t)
  const kept = ['sankhya__notas', 'sankhya__notas_excluidas', 'sankhya__produtos']
  assert.equal(on.saved.statusCode, 200, on.saved.body)
  assert.deepEqual(savedNames(on.saved), kept)

  const early = await on.put(on.id, { tables: [NOTAS, EXCLUIDAS, PRODUTOS, PARCEIROS] })
  assert.equal(codeOf(early), 'COPY_MARK_AGAIN_RUN_OPEN')

  // The round ends; the next one drops what was unmarked, and then it is marked again.
  await finished(on, on.id, on.first)
  assert.equal((await on.run(on.id)).statusCode, 202)
  await finished(on, on.id, kept)
  const again = await on.put(on.id, { tables: [NOTAS, EXCLUIDAS, PRODUTOS, PARCEIROS] })
  assert.equal(again.statusCode, 200, again.body)
  await on.hub.lakeRuns.idle()
  await finished(on, on.id, ['sankhya__parceiros'])
  assert.equal((await on.run(on.id)).statusCode, 202)
  await on.hub.lakeRuns.idle()
  assert.deepEqual(savedNames(await on.get(on.id)), [...kept, 'sankhya__parceiros'].toSorted())
})
