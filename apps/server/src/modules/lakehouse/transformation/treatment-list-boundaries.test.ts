import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { PAGE_SIZE } from '@conexus/contracts'
import type { Hub } from '../../../testing/test-hub.ts'
import { call } from '../../../testing/test-hub.ts'
import { lakeWorld } from '../provisioning/test-lake.ts'
import { OF_NOTAS, tableRuns, treatmentOn } from './test-treatment.ts'

async function plantTreatment(hub: Hub, company: string, person: string) {
  const [model, version, run] = [randomUUID(), randomUUID(), randomUUID()]
  await hub.test.asOwner(
    `insert into treatment.model (id, company_id, name, description, created_by, created_at)
     values ($1, $2, 'venda', '', $3, now())`,
    [model, company, person],
  )
  await hub.test.asOwner(
    `insert into treatment.version (id, model_id, company_id, number, sql, inputs, hash, proposed_by, proposed_at)
     values ($1, $2, $3, 1, 'select 1', '[]', repeat('c', 64), $4, now())`,
    [version, model, company, person],
  )
  await hub.test.asOwner(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, started_at, ended_at)
     values ($1, $2, 'lago', 'NOW', 'DONE', '[]', 1, now(), now())`,
    [run, company],
  )
  await hub.test.asOwner(
    `insert into treatment.model_run (run_id, company_id, name, version_id, status, rows)
     values ($1, $2, 'gold__venda', $3, 'BUILT', 1)`,
    [run, company, version],
  )
}

test('apagar o cliente leva os tratamentos da empresa, e só os dela', async (t) => {
  const { hub, ana, a, b } = await lakeWorld(t)
  for (const client of [a, b]) await plantTreatment(hub, client.companyId, ana.id)
  const deleted = await call(hub, ana, 'DELETE', `/api/clients/${b.companyId}`, {
    name: b.name,
    revision: 0,
  })
  assert.equal(deleted.statusCode, 204, deleted.body)
  const left = await hub.test.asOwner(
    `select 'model' as of, company_id from treatment.model
     union all select 'version', company_id from treatment.version
     union all select 'run', company_id from treatment.run
     union all select 'model_run', company_id from treatment.model_run`,
  )
  assert.deepEqual(
    left.map((row) => Object(row).company_id),
    Array(4).fill(a.companyId),
  )
})

test('rodadas de uma tabela: no máximo uma página', async (t) => {
  const on = await treatmentOn(t)
  await on.proposed(OF_NOTAS)
  const [lake] = await on.rows('select lake_id from lake.company_lake')
  const lakeId = String(Object(lake).lake_id)
  await on.rows(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, started_at, ended_at)
     select gen_random_uuid(), $1, $2, 'NOW', 'DONE', '[]', 1,
            now() - make_interval(mins => n), now() - make_interval(mins => n)
     from generate_series(1, $3::int) n`,
    [on.companyId, lakeId, PAGE_SIZE + 5],
  )
  await on.rows(
    `insert into treatment.model_run (run_id, company_id, name, status, rows)
     select id, company_id, 'gold__venda', 'BUILT', 1 from treatment.run`,
  )
  const response = await tableRuns(on, 'gold', 'venda')
  assert.equal(response.statusCode, 200, response.body)
  assert.equal(response.json().length, PAGE_SIZE)
})

test('a lista diz silver e gold, e a camada com o nome antigo é um pedido malformado', async (t) => {
  const on = await treatmentOn(t)
  await on.proposed(OF_NOTAS)
  const layers = new Set((await on.listed()).tables.map((table) => table.layer))
  assert.deepEqual([...layers].toSorted(), ['gold', 'silver'])
  function relation(layer: string) {
    return {
      id: 'parceiro_existe',
      level: 'WARN',
      kind: 'RELATIONSHIP',
      column: 'codparc',
      to: { layer, table: 'sankhya__parceiros', column: 'codparc' },
    }
  }
  const accepted = await on.propose(OF_NOTAS, 'com_silver', on.ana, 'Vendas', [relation('silver')])
  assert.equal(accepted.statusCode, 201, accepted.body)
  const refused = await on.propose(OF_NOTAS, 'com_tratado', on.ana, 'Vendas', [relation('tratado')])
  const { code, path } = refused.json()
  assert.deepEqual(
    [refused.statusCode, code, path],
    [400, 'REQUEST_MALFORMED', '/tests/0/to/layer'],
  )
})
