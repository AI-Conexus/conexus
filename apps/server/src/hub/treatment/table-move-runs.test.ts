import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { LakeCatalog } from '@conexus/hub-api'
import { call } from '../identity/test-hub.ts'
import { moveOn } from './test-table-move.ts'
import { plantRun } from './test-treatment.ts'

const RENAME = 'update (name) on treatment.model_run'

/** A moved Silver table with one built run and one failed after it, on a Hub with or without the grant. */
async function moved(t: TestContext, granted: boolean) {
  const on = await moveOn(t)
  await on.rows(granted ? `grant ${RENAME} to hub_company` : `revoke ${RENAME} from hub_company`)
  const [row] = await on.rows('select lake_id from lake.company_lake')
  const lake = String(row?.lake_id)
  await plantRun(on, { lake, state: 'DONE', hours: 2, rows: 7 }, 'silver__sankhya__notas')
  await plantRun(
    on,
    { lake, state: 'DONE', hours: 1, rows: null, status: 'FAILED' },
    'silver__sankhya__notas',
  )
  await on.folder('silver', 'vendas')
  on.aws.seedTables('bronze/sankhya__notas', 'silver/sankhya__notas')

  async function silver(name: string) {
    const answered = await call(
      on.hub,
      on.ana,
      'GET',
      `/api/companies/${on.companyId}/lake-catalog`,
    )
    assert.equal(answered.statusCode, 200, answered.body)
    return LakeCatalog.parse(answered.json()).tables.find(
      (table) => table.layer === 'silver' && table.name === name,
    )
  }
  const before = await silver('sankhya__notas')
  await on.moved('silver', 'sankhya__notas', 'vendas')
  const runs = await on.rows(`select name from treatment.model_run order by name`)
  return { before, after: await silver('vendas__notas'), names: runs.map((run) => run.name) }
}

test('mover leva o histórico: a tabela movida mantém as linhas, a última rodada e a hora em que foi escrita', async (t) => {
  const { before, after, names } = await moved(t, true)

  assert.equal(before?.rows, 7)
  assert.equal(typeof before?.writtenAt, 'string')
  assert.deepEqual(
    [after?.rows, after?.writtenAt, after?.freshness],
    [before?.rows, before?.writtenAt, before?.freshness],
  )
  assert.deepEqual(names, ['silver__vendas__notas', 'silver__vendas__notas'])
})

test('sem a permissão de renomear, mover continua funcionando e o histórico fica no nome antigo', async (t) => {
  const { after, names } = await moved(t, false)

  assert.deepEqual([after?.rows, after?.writtenAt], [null, null])
  assert.deepEqual(names, ['silver__sankhya__notas', 'silver__sankhya__notas'])
})

test('mover para um nome que já tem o registro da mesma rodada não falha: aquele registro fica', async (t) => {
  const on = await moveOn(t)
  await on.rows(`grant ${RENAME} to hub_company`)
  const [row] = await on.rows('select lake_id from lake.company_lake')
  const lake = String(row?.lake_id)
  await plantRun(on, { lake, state: 'DONE', hours: 2, rows: 7 }, 'silver__sankhya__notas')
  await on.rows(
    `insert into treatment.model_run (run_id, company_id, name, status, rows)
     select run_id, company_id, 'silver__vendas__notas', 'BUILT', 3 from treatment.model_run`,
  )
  await on.folder('silver', 'vendas')
  on.aws.seedTables('bronze/sankhya__notas', 'silver/sankhya__notas')

  await on.moved('silver', 'sankhya__notas', 'vendas')

  const runs = await on.rows(`select name, rows from treatment.model_run order by name`)
  assert.deepEqual(
    runs.map((run) => [run.name, run.rows]),
    [
      ['silver__sankhya__notas', 7],
      ['silver__vendas__notas', 3],
    ],
  )
})
