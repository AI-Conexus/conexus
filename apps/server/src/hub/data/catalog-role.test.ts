import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Catalog, OperationId, PersonId } from '@conexus/contracts'
import type { Place, Principal } from '../../modules/access/index.ts'
import { readerAt, versionAt } from '../../modules/access/test-principal.ts'
import { OF_NOTAS } from '../../modules/lakehouse/transformation/test-treatment.ts'
import { changeRoleOf, memberOn } from '../../platform/identity/test-library.ts'
import { post } from '../../testing/test-hub.ts'
import type { CompanyOn } from './test-company.ts'
import { rolesWorld } from './test-company.ts'
import type { LakeReadingOn } from './test-lake-world.ts'
import { lakeReadingOn } from './test-lake-world.ts'

const BIA = { name: 'Bia Reis', email: 'bia@example.test' }

function scopeOf(on: CompanyOn, personId: PersonId, place: Place) {
  return readerAt({ companyId: on.companyId, personId, place })
}

async function systemsOf(on: CompanyOn, scope: Principal) {
  return Catalog.parse(await on.hub.data(scope, { thread: null }).describe()).systems
}

function readsOf(
  systems: readonly { connection: string; reads: readonly { operation: string }[] }[],
) {
  return systems.flatMap(({ connection, reads }) =>
    reads.map(({ operation }) => `${connection}:${operation}`),
  )
}

function grantSankhya(on: CompanyOn) {
  return on.hub.connectors.grants.grant({
    ...{ companyId: on.companyId, person: { id: on.anaId } },
    ...{ projectId: on.projectId, connectionId: on.connectionId },
  })
}

test('o catálogo de quem administra traz o sistema com as leituras; o do membro não traz sistema (1138)', async (t) => {
  const w = await rolesWorld(t)
  const place = { kind: 'COMPANY' } as const
  const systems = await systemsOf(w.on, scopeOf(w.on, w.brunoId, place))
  assert.deepEqual(
    systems.map(({ connector }) => connector),
    ['sankhya'],
  )
  assert.ok(readsOf(systems).includes(`${w.on.connectionId}:pedidos`))
  assert.deepEqual(await systemsOf(w.on, scopeOf(w.on, w.carlaId, place)), [])
})

test('o catálogo e as ferramentas do Assistente nomeiam as mesmas leituras', async (t) => {
  const w = await rolesWorld(t)
  const admin = await memberOn(w.on.hub, w.on.companyId, BIA, 'admin')
  for (const person of [w.on.anaId, PersonId.parse(admin.id), w.brunoId, w.carlaId]) {
    const scope = scopeOf(w.on, person, { kind: 'COMPANY' })
    const tools = await w.on.hub.connectors.assistant.connections(scope)
    const offered = tools.map(({ connectionId, reads }) => ({ connection: connectionId, reads }))
    assert.deepEqual(
      new Set(readsOf(await systemsOf(w.on, scope))),
      new Set(readsOf(offered)),
      person,
    )
  }
})

test('o papel se lê a cada pergunta: quem deixa de administrar não recebe mais o sistema', async (t) => {
  const w = await rolesWorld(t)
  const scope = scopeOf(w.on, w.brunoId, { kind: 'COMPANY' })
  assert.equal((await systemsOf(w.on, scope)).length, 1)
  const changed = await changeRoleOf(w.on.hub, w.on.ana, w.on.companyId, w.brunoId, 'developer')
  assert.equal(changed.statusCode, 200, changed.body)
  assert.deepEqual(await systemsOf(w.on, scope), [])
})

test('no Projeto, o sistema chega só depois de liberado', async (t) => {
  const w = await rolesWorld(t)
  const place = { kind: 'PROJECT', projectId: w.on.projectId } as const
  const scope = scopeOf(w.on, w.brunoId, place)
  assert.deepEqual(await systemsOf(w.on, scope), [])
  await grantSankhya(w.on)
  assert.ok(readsOf(await systemsOf(w.on, scope)).includes(`${w.on.connectionId}:pedidos`))
})

test('declara dentro do papel: o catálogo do agente é o declarado ∩ o papel de quem roda; vazio sem leitura', async (t) => {
  const w = await rolesWorld(t)
  await grantSankhya(w.on)
  const declared = [{ connectionId: w.on.connectionId, operation: OperationId.parse('pedidos') }]
  for (const [person, reads] of [
    [w.brunoId, [`${w.on.connectionId}:pedidos`]],
    [w.carlaId, []],
  ] as const) {
    const scope = versionAt(
      {
        companyId: w.on.companyId,
        personId: person,
        place: { kind: 'PROJECT', projectId: w.on.projectId },
      },
      declared,
      [w.on.connectionId],
    )
    assert.deepEqual(readsOf(await systemsOf(w.on, scope)), reads, person)
  }
})

async function tablesOf(on: LakeReadingOn, person = on.caio) {
  const described = await on.hub.data(on.principalOf(person), { thread: null }).describe()
  return Catalog.parse(described).tables.map(({ table }) => table)
}

const EVERY_TABLE = [
  'bronze.sankhya__notas',
  'bronze.sankhya__parceiros',
  'gold.venda',
  'silver.sankhya__notas',
  'silver.sankhya__parceiros',
]

test('as tabelas do lago: o catálogo lista exatamente as que o alcance da pessoa cobre, nas três camadas (critério 12)', async (t) => {
  const on = await lakeReadingOn(t)
  await on.proposed(OF_NOTAS, 'rascunho')
  assert.deepEqual(await tablesOf(on, on.ana), EVERY_TABLE, 'a model nobody approved is not listed')
  assert.deepEqual(await tablesOf(on), [], 'a member with no mark sees none')
  await on.giveCompras({
    bronze: { kind: 'TABLES', tables: [on.parceiros] },
    silver: { kind: 'TABLES', tables: [on.notas] },
    gold: { kind: 'MODELS', models: [on.venda.id] },
  })
  assert.deepEqual(await tablesOf(on), [
    'bronze.sankhya__parceiros',
    'gold.venda',
    'silver.sankhya__notas',
  ])
  await on.giveCompras({
    ...on.noLake,
    bronze: { kind: 'FOLDERS', folders: ['sankhya'], tables: [] },
    gold: { kind: 'LAYER' },
  })
  assert.deepEqual(await tablesOf(on), [
    'bronze.sankhya__notas',
    'bronze.sankhya__parceiros',
    'gold.venda',
  ])
  const described = await on.hub.data(on.principalOf(on.caio), { thread: null }).describe()
  assert.equal(Catalog.parse(described).dialect, 'TRINO')
  await on.rows(`update copies.lake_table set rows = null where name = 'sankhya__parceiros'`)
  assert.deepEqual(
    await tablesOf(on, on.ana),
    ['bronze.sankhya__notas', 'gold.venda', 'silver.sankhya__notas'],
    'a table no round applied is in no layer',
  )
})

test('as tabelas do lago: cada uma traz a camada, o rótulo, as colunas da cópia e a hora, e a tratada não traz colunas', async (t) => {
  const on = await lakeReadingOn(t)
  const described = await on.hub.data(on.principalOf(on.ana), { thread: null }).describe()
  const tables = new Map(Catalog.parse(described).tables.map((table) => [table.table, table]))
  const bronze = tables.get('bronze.sankhya__parceiros')
  assert.equal(bronze?.area, 'bronze')
  assert.ok(bronze?.columns && bronze.columns.length > 0)
  assert.ok(bronze.copiedAt !== null)
  const gold = tables.get('gold.venda')
  assert.deepEqual([gold?.area, gold?.label, gold?.columns], ['gold', 'venda', null])
  assert.ok(gold?.copiedAt !== null)
  assert.equal(tables.get('silver.sankhya__parceiros')?.copiedAt, null, 'no run built it yet')
})

const NOTES = { 'pt-BR': 'Notas e pedidos', en: 'Invoices and orders' }
const PARTNERS = {
  'pt-BR': 'Parceiros (clientes e fornecedores)',
  en: 'Partners (customers and suppliers)',
}

test('as tabelas do lago: o membro recebe o nome nos dois idiomas da cópia e da tratada, e o rótulo dos agentes segue em português (2047)', async (t) => {
  const on = await lakeReadingOn(t)
  await on.giveCompras({
    bronze: { kind: 'TABLES', tables: [on.parceiros] },
    silver: { kind: 'TABLES', tables: [on.notas] },
    gold: { kind: 'MODELS', models: [on.venda.id] },
  })
  async function named() {
    const described = await on.hub.data(on.principalOf(on.caio), { thread: null }).describe()
    return Catalog.parse(described).tables.map(({ table, label, localizedLabel }) => [
      table,
      label,
      localizedLabel,
    ])
  }
  assert.deepEqual(await named(), [
    ['bronze.sankhya__parceiros', PARTNERS['pt-BR'], PARTNERS],
    ['gold.venda', 'venda', null],
    ['silver.sankhya__notas', NOTES['pt-BR'], NOTES],
  ])
  await on.rows(
    `update copies.lake_table set source_table = 'GONE' where name = 'sankhya__parceiros'`,
  )
  assert.deepEqual(
    (await named())[0],
    ['bronze.sankhya__parceiros', PARTNERS['pt-BR'], null],
    'a table the connector no longer declares has only the label the copy kept',
  )
})

test('as tabelas do lago: a tabela movida para uma pasta aparece e se lê pelo nome novo, e a marca nela continua', async (t) => {
  const on = await lakeReadingOn(t)
  await on.giveCompras({ ...on.noLake, silver: { kind: 'TABLES', tables: [on.notas] } })
  const layer = `/api/companies/${on.companyId}/lake-layers/silver`
  const folder = await post(on.hub, on.ana, `${layer}/folders`, { path: 'vendas' })
  assert.equal(folder.statusCode, 204, folder.body)
  on.aws.seedTables('bronze/sankhya__notas', 'silver/sankhya__notas')
  // The copy's end and the approval asked for a treatment, and a table moves only with none running.
  await on.rows(`update treatment.run set state = 'DONE', ended_at = now() where ended_at is null`)
  const moved = await post(on.hub, on.ana, `${layer}/tables/sankhya__notas/move`, {
    folder: 'vendas',
    tableId: on.notas,
  })
  assert.equal(moved.statusCode, 200, moved.body)
  assert.deepEqual(await tablesOf(on), ['silver.vendas__notas'])
  const read = await on.ask(on.caio, { kind: 'TABLE', table: 'silver.vendas__notas' })
  assert.equal(read.kind, 'ROWS', JSON.stringify(read))
  assert.equal(on.started()[0]?.QueryString, 'select * from "vendas__notas" limit 201')
})

test('uma cópia sem colunas registradas diz colunas desconhecidas, nunca zero colunas', async (t) => {
  const on = await lakeReadingOn(t)
  await on.rows(`update copies.lake_table set columns = '[]' where name = 'sankhya__parceiros'`)
  const described = await on.hub.data(on.principalOf(on.ana), { thread: null }).describe()
  const tables = Catalog.parse(described).tables
  assert.equal(tables.find((each) => each.table === 'bronze.sankhya__parceiros')?.columns, null)
})
