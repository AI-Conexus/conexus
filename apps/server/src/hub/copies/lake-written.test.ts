import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { LakeCatalog, LakeTableView } from '@conexus/contracts'
import { lakeCopyOn, NOTAS } from './test-lake-copy.ts'
import { read as get } from './test-lake-list.ts'
import { again, closed, counted, opened } from './test-lake-rounds.ts'

const COMPLETE = { kind: 'COMPLETE' } as const
const FAILED = {
  kind: 'ERROR',
  code: 'COPY_SOURCE_UNREACHABLE',
  table: null,
  system: null,
} as const

async function writtenOn(t: TestContext) {
  const on = await lakeCopyOn(t)
  const connection = await opened(on, 'Matriz', [NOTAS])
  const company = `/api/companies/${on.companyId}`

  async function read(path: string) {
    const answered = await get(on, `${company}/${path}`)
    assert.equal(answered.statusCode, 200, answered.body)
    return answered.json()
  }

  /** The hour the catalog and the table's own read say, which must agree. */
  async function writtenAt() {
    const listed = LakeCatalog.parse(await read('lake-catalog')).tables.find(
      (table) => table.layer === 'bronze' && table.name === NOTAS.name,
    )
    const own = LakeTableView.parse(await read(`lake-layers/bronze/tables/${NOTAS.name}`))
    assert.equal(own.writtenAt, listed?.writtenAt)
    return own.writtenAt
  }

  /** When the connection's newest round ended. */
  async function newestEnd() {
    const [row] = await on.rows(
      `select ended_at from copies.lake_run where connection_id = $1 order by started_at desc limit 1`,
      [connection],
    )
    assert.ok(row?.ended_at instanceof Date)
    return row.ended_at.toISOString()
  }

  return { ...on, connection, writtenAt, newestEnd }
}

test('a última escrita fica na hora da rodada que aplicou a tabela quando as seguintes falham', async (t) => {
  const on = await writtenOn(t)
  assert.equal(await on.writtenAt(), null)

  await closed(on, on.connection, COMPLETE, [counted(NOTAS, 3, undefined, undefined, true)])
  const written = await on.newestEnd()
  assert.equal(await on.writtenAt(), written)

  await again(on, on.connection)
  await closed(on, on.connection, FAILED, [counted(NOTAS, 0)])
  assert.notEqual(await on.newestEnd(), written)
  assert.equal(await on.writtenAt(), written)
})

test('uma rodada completa que trouxe linhas e segurou as exclusões conta como escrita', async (t) => {
  const on = await writtenOn(t)
  await closed(on, on.connection, COMPLETE, [counted(NOTAS, 2)])
  assert.equal(await on.writtenAt(), await on.newestEnd())
})

test('cem falhas seguidas não apagam a última escrita', async (t) => {
  const on = await writtenOn(t)
  await closed(on, on.connection, COMPLETE, [counted(NOTAS, 3, undefined, undefined, true)])
  await on.rows(
    // The first round is opened with the parameter still owed, which alone would keep it from retention.
    `update copies.lake_run set started_at = started_at - interval '1 day', ended_at = ended_at - interval '1 day',
            parameter_left = false where connection_id = $1`,
    [on.connection],
  )
  const written = await on.newestEnd()
  await on.rows(
    `insert into copies.lake_run (id, company_id, connection_id, started_at, ended_at, outcome, code, whole, attempt, parameter_left)
     select gen_random_uuid(), $1, $2, now() - interval '1 hour' + make_interval(secs => n), now() - interval '1 hour' + make_interval(secs => n),
            'ERROR', 'COPY_SOURCE_UNREACHABLE', false, 1, false
     from generate_series(1, 100) as n`,
    [on.companyId, on.connection],
  )

  await again(on, on.connection)
  await closed(on, on.connection, FAILED, [counted(NOTAS, 0)])

  assert.equal(await on.writtenAt(), written)
})
