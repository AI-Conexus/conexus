import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { ConnectionId, LakeRunFailureCode, LakeRunId } from '@conexus/contracts'
import type { LakeRunOn } from './test-lake-run.ts'
import { lakeRunOn, queued } from './test-lake-run.ts'

const NOTAS = { source: 'TGFCAB', name: 'sankhya__notas', done: true }
const LISTA = { source: 'TGFCAB_EXC', name: 'sankhya__notas_excluidas', done: true }

async function endedWith(on: LakeRunOn, connection: ConnectionId, code: LakeRunFailureCode) {
  const run: LakeRunId = queued(
    await on.runs.iniciarRodada(on.at, connection, 'NOW', { whole: false }),
  )
  await on.runs.idle()
  await on.runs.closeLakeRun(on.at, {
    run,
    end: { kind: 'ERROR', code, table: null, system: null },
    tables: [],
    cause: 'RESULT',
  })
  const [row] = await on.rows(
    'select retry_at is not null as retried from copies.lake_run where id = $1',
    [run],
  )
  return row?.retried
}

test('a dropped bridge round is tried again, not a first load', async (t) => {
  const on = await lakeRunOn(t)
  const read = await on.copied([NOTAS, LISTA])
  const fresh = await on.copied([{ ...NOTAS, name: 't_nova', done: false }], { name: 'Nova' })
  for (const code of ['COPY_SOURCE_BRIDGE_OFFLINE', 'COPY_SOURCE_CONNECTION_DROPPED'] as const) {
    assert.equal(await endedWith(on, read, code), true, code)
    assert.equal(await endedWith(on, fresh, code), false, code)
  }
})

test('the refusals of the database and the bridge are not tried again', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([NOTAS, LISTA])
  for (const code of [
    'COPY_SOURCE_ADDRESS_REFUSED',
    'COPY_SOURCE_TLS_REFUSED',
    'COPY_SOURCE_NOTHING_READABLE',
    'COPY_SOURCE_BRIDGE_REFUSED',
    // Last: it marks the connection, and a later round would end by itself.
    'COPY_SOURCE_LOGIN_REFUSED',
  ] as const)
    assert.equal(await endedWith(on, connection, code), false, code)
})
