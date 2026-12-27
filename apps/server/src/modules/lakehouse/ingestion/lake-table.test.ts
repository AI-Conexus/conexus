import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import type { TestContext } from 'node:test'
import { test } from 'node:test'
import { LakeTableView } from '@conexus/contracts'
import { codeOf } from '../../../platform/identity/test-library.ts'
import type { Person } from '../../../testing/test-hub.ts'
import { call, personOn } from '../../../testing/test-hub.ts'
import { grantsOf, NO_LAKE } from '../../access/test-grants.ts'
import { plantRun, treatmentOn } from '../transformation/test-treatment.ts'

async function tableOn(t: TestContext) {
  const on = await treatmentOn(t)
  const company = `/api/companies/${on.companyId}`
  function ask(who: Person, layer: string, name: string) {
    return call(on.hub, who, 'GET', `${company}/lake-layers/${layer}/tables/${name}`)
  }
  async function opened(who: Person, layer: string, name: string) {
    const answered = await ask(who, layer, name)
    assert.equal(answered.statusCode, 200, answered.body)
    return LakeTableView.parse(answered.json())
  }
  async function idOf(name: string) {
    const [row] = await on.rows('select id from copies.lake_table where name = $1', [name])
    return String(row?.id)
  }
  async function mark(who: Person, lake: object) {
    const to = { kind: 'PERSON', personId: who.id }
    const answered = await grantsOf(on.hub, on.companyId).lake(on.ana, to, { ...NO_LAKE, ...lake })
    assert.equal(answered.statusCode, 204, answered.body)
  }
  return { ...on, ask, opened, idOf, mark }
}

test('uma tabela: o dono lê as três camadas, com colunas, tamanho e criação', async (t) => {
  const on = await tableOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')
  const [row] = await on.rows('select lake_id from lake.company_lake')
  const run = { lake: String(row?.lake_id), state: 'DONE', hours: 1, rows: 7, bytes: 4096 } as const
  await plantRun(on, run, 'silver__sankhya__notas')

  const bronze = await on.opened(on.ana, 'bronze', 'sankhya__notas')
  assert.ok(bronze.columns.some((column) => column.name === 'NUNOTA'))
  assert.equal(bronze.connection?.connector, 'sankhya')
  assert.equal(bronze.created?.by?.name, 'Ana Lima')

  const silver = await on.opened(on.ana, 'silver', 'sankhya__notas')
  assert.ok(silver.columns.length > 0)
  assert.deepEqual([silver.rows, silver.bytes], [7, 4096])
  assert.equal(silver.freshness.kind, 'BUILD')
  assert.equal(silver.created?.by?.name, 'Ana Lima')

  const gold = await on.opened(on.ana, 'gold', 'venda')
  assert.deepEqual([gold.columns, gold.bytes, gold.created?.by?.name], [[], null, 'Ana Lima'])
})

test('uma tabela: o membro lê só a que lhe deram, com tamanho e criação', async (t) => {
  const on = await tableOn(t)
  await on.markCopiedWithoutRun('sankhya__notas')
  const member = await on.member('Bia', 'member')
  const id = await on.idOf('sankhya__notas')
  await on.mark(member, {
    bronze: { kind: 'TABLES', tables: [id] },
    silver: { kind: 'TABLES', tables: [id] },
  })

  for (const layer of ['bronze', 'silver']) {
    const table = await on.opened(member, layer, 'sankhya__notas')
    assert.ok(table.columns.length > 0, layer)
    assert.ok(table.created !== null, layer)
  }
})

test('uma tabela fora do acesso e uma que não existe: o mesmo NOT_FOUND, sem nome de coluna', async (t) => {
  const on = await tableOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')
  const member = await on.member('Bia', 'member')
  await on.mark(member, {
    silver: { kind: 'TABLES', tables: [await on.idOf('sankhya__parceiros')] },
  })
  const stranger = await personOn(on.hub, { name: 'Fora', email: 'fora@example.test' })
  await on.opened(member, 'silver', 'sankhya__parceiros')

  const refused = []
  for (const layer of ['bronze', 'silver', 'gold']) {
    const name = layer === 'gold' ? 'venda' : 'sankhya__notas'
    refused.push(await on.ask(member, layer, name))
    refused.push(await on.ask(member, layer, 'sankhya__nada'))
    refused.push(await on.ask(on.ana, layer, 'sankhya__nada'))
    refused.push(await on.ask(stranger, layer, name))
  }
  for (const answered of refused) {
    assert.deepEqual([answered.statusCode, codeOf(answered)], [404, 'NOT_FOUND'])
    assert.ok(!answered.body.toLowerCase().includes('nunota'), answered.body)
  }
  const bodies = new Set(
    refused.map((answered) => JSON.stringify({ ...answered.json(), traceId: undefined })),
  )
  assert.equal(bodies.size, 1, [...bodies].join('\n'))
})

test('o Ouro ainda não aprovado: a página dele só abre para quem lê tratamentos', async (t) => {
  const on = await tableOn(t)
  const { id, version } = await on.proposed('select nunota from silver.sankhya__notas')
  const member = await on.member('Bia', 'member')
  await on.mark(member, { gold: { kind: 'LAYER' } })

  await on.opened(on.ana, 'gold', 'venda')
  const refused = await on.ask(member, 'gold', 'venda')
  assert.deepEqual([refused.statusCode, codeOf(refused)], [404, 'NOT_FOUND'])

  await on.approved(id, version)
  await on.opened(member, 'gold', 'venda')
})

test('uma tabela da Prata diz que um tratamento roda só enquanto a rodada está aberta', async (t) => {
  const on = await tableOn(t)
  await on.proposed('select nunota from silver.sankhya__notas')
  const [row] = await on.rows('select lake_id from lake.company_lake')
  const lake = String(row?.lake_id)
  await plantRun(on, { lake, state: 'DONE', hours: 1, rows: 7 }, 'silver__sankhya__notas')
  assert.equal((await on.opened(on.ana, 'silver', 'sankhya__notas')).treating, false)
  await on.rows(
    `insert into treatment.run (id, company_id, lake_id, cause, state, "select", attempt, started_at)
     values ($1, $2, $3, 'NOW', 'RUNNING', '[]', 1, now())`,
    [randomUUID(), on.companyId, lake],
  )
  assert.equal((await on.opened(on.ana, 'silver', 'sankhya__notas')).treating, true)
  assert.equal((await on.opened(on.ana, 'bronze', 'sankhya__notas')).treating, false)
})
