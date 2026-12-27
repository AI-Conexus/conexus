import assert from 'node:assert/strict'
import { test } from 'node:test'
import { codeOf } from '../../../platform/identity/test-library.ts'
import { silent } from '../../../testing/test-database.ts'
import { clockOn } from './test-lake-clock.ts'
import { DAILY, finished, lakeCopyOn, NOTAS, PARCEIROS } from './test-lake-copy.ts'
import { lakeRunOn } from './test-lake-run.ts'

const LISTS = { source: 'TGFCAB_EXC', name: 'sankhya__notas_excluidas' }

async function copiedSources(
  rows: (sql: string, values: unknown[]) => Promise<unknown[]>,
  connection: string,
) {
  const found = await rows(
    `select source_table, name from copies.lake_table where connection_id = $1 order by source_table`,
    [connection],
  )
  return found.map((row) => [Object(row).source_table, Object(row).name])
}

test('a lista entra e sai junto com a tabela dela, e sozinha ela não sai', async (t) => {
  const on = await lakeCopyOn(t)
  const connection = await on.linked()
  const put = await on.put(connection, { tables: [NOTAS], ...DAILY })
  const view = on.viewOf(put)
  const list = view.tables.find((table) => table.source === 'TGFCAB_EXC')
  assert.equal(list?.comesWith, 'sankhya__notas')
  assert.equal(list?.copy.kind, 'MARKED')
  assert.equal(view.tables.find((table) => table.source === 'TGFCAB')?.comesWith, null)
  assert.deepEqual(await copiedSources(on.rows, connection), [
    ['TGFCAB', 'sankhya__notas'],
    ['TGFCAB_EXC', 'sankhya__notas_excluidas'],
  ])
  await on.hub.lakeRuns.idle()
  await finished(on, connection, [NOTAS.name, LISTS.name])

  const without = await on.put(connection, { tables: [NOTAS, PARCEIROS], ...DAILY })
  assert.deepEqual(
    [without.statusCode, codeOf(without)],
    [400, 'REQUEST_MALFORMED'],
    'the list may not leave while its table stays',
  )
  assert.equal((await copiedSources(on.rows, connection)).length, 2, 'nothing was written')

  const gone = await on.put(connection, { tables: [PARCEIROS, LISTS], ...DAILY })
  assert.equal(gone.statusCode, 200, gone.body)
  assert.deepEqual(
    (await copiedSources(on.rows, connection)).map(([source]) => source),
    ['TGFPAR'],
  )
})

test('o Hub que sobe completa a cópia que já tinha a tabela, uma vez, com dois Hubs', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([
    { source: 'TGFCAB', name: 'sankhya__notas', done: true },
    { source: 'TGFPAR', name: 'sankhya__notas_itens_excluidos' },
    { source: 'TGFITE', name: 'sankhya__itens' },
  ])
  await Promise.all([
    clockOn(t, on, { log: silent }).start(),
    clockOn(t, on, { log: silent }).start(),
  ])
  await clockOn(t, on).start()
  const rows = await copiedSources(on.rows, connection)
  assert.deepEqual(
    rows.map(([source]) => source),
    ['TGFCAB', 'TGFCAB_EXC', 'TGFITE', 'TGFITE_EXC', 'TGFPAR'],
  )
  assert.equal(rows[1]?.[1], 'sankhya__notas_excluidas')
  assert.notEqual(rows[3]?.[1], 'sankhya__notas_itens_excluidos', 'the name taken is not reused')
  const [fresh] = await on.rows(
    `select last_run_id from copies.lake_table where connection_id = $1 and source_table = 'TGFCAB_EXC'`,
    [connection],
  )
  assert.equal(fresh?.last_run_id, null, 'its first round is a first load')
})

test('o Hub que sobe não põe lista na cópia de uma ligação "Desligando"', async (t) => {
  const on = await lakeRunOn(t)
  const connection = await on.copied([{ source: 'TGFCAB', name: 'sankhya__notas', done: true }])
  await on.rows(`update connectors.connection set state = 'REMOVING' where id = $1`, [connection])

  await clockOn(t, on).start()

  assert.deepEqual(await copiedSources(on.rows, connection), [['TGFCAB', 'sankhya__notas']])
})
