import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { CompanyId, LakeTableId, PersonId } from '@conexus/contracts'
import { plantLakeTable } from '../../hub/apps/test-versions.ts'
import type { AppCalls, Person } from '../../hub/connectors/test-app-calls.ts'
import { appCalls } from '../../hub/connectors/test-app-calls.ts'
import { Summaries } from '../../hub/copies/test-lake-list.ts'
import { groupsOf } from '../../platform/identity/test-teams.ts'
import { call } from '../../testing/test-hub.ts'
import { grantsOf, NO_LAKE } from './test-grants.ts'

const TABLES = [
  'vendas__pedidos',
  'vendas__norte__metas',
  'vendasx__fake',
  'rh__salarios',
  'solta',
] as const

async function lakeOn(on: AppCalls) {
  const ids = new Map<string, LakeTableId>()
  for (const name of TABLES)
    ids.set(name, LakeTableId.parse((await plantLakeTable(on, name, ['id'])).tableId))
  const modelId = randomUUID()
  await on.hub.test.asOwner(
    `insert into treatment.model (id, company_id, name, description, created_by, created_at)
      values ($1, $2, 'vendas__resumo', '', $3, now())`,
    [modelId, on.companyId, on.ana.id],
  )
  return { ids, modelId }
}

/** What the person reads of the lake, and which of the planted `bronze` tables, through identity's one door. */
async function reachOf(on: AppCalls, person: Person, ids: ReadonlyMap<string, LakeTableId>) {
  const companyId = CompanyId.parse(on.companyId)
  const personId = PersonId.parse(person.id)
  const reader = { companyId, personId, role: 'member' } as const
  const scope = { kind: 'COMPANY', companyId, personId } as const
  return on.hub.test.database.read(scope, async (tx) => {
    const lake = await on.hub.identity.mayReadLake(tx, reader)
    const read = await on.hub.identity.mayReadTables(tx, reader, [...ids.values()])
    const reads = [...ids].flatMap(([name, id]) =>
      read.kind === 'ALL' || read.tables.has(id) ? [name] : [],
    )
    return { lake, reads }
  })
}

test('as pastas: a empresa, o grupo e a pessoa somam camadas, pastas e tabelas; o que outra cobre sai', async (t) => {
  const on = await appCalls(t)
  const { ids, modelId } = await lakeOn(on)
  const grants = grantsOf(on.hub, on.companyId)
  const groups = groupsOf(on.hub, on.companyId)
  const vendas = await groups.made(on.ana, 'Vendas')
  assert.equal((await groups.add(on.ana, vendas, on.carla.id)).statusCode, 200)
  async function granted(to: object, lake: object) {
    const answered = await grants.lake(on.ana, to, { ...NO_LAKE, ...lake })
    assert.equal(answered.statusCode, 204, answered.body)
  }

  await granted(
    { kind: 'COMPANY' },
    { bronze: { kind: 'FOLDERS', folders: ['vendas'], tables: [] } },
  )
  await granted(
    { kind: 'TEAM', teamId: vendas },
    {
      bronze: {
        kind: 'FOLDERS',
        folders: ['vendas__norte'],
        tables: [ids.get('rh__salarios'), ids.get('vendas__pedidos')],
      },
    },
  )
  await granted(
    { kind: 'PERSON', personId: on.carla.id },
    {
      silver: { kind: 'FOLDERS', folders: ['vendas'], tables: [] },
      gold: { kind: 'LAYER' },
    },
  )
  const all = await reachOf(on, on.carla, ids)
  assert.deepEqual(all.lake, {
    kind: 'SOME',
    containers: [
      { kind: 'FOLDER', layer: 'bronze', folder: 'vendas' },
      { kind: 'TABLE', layer: 'bronze', name: 'rh__salarios' },
      { kind: 'LAYER', layer: 'gold' },
      { kind: 'FOLDER', layer: 'silver', folder: 'vendas' },
    ],
  })
  assert.deepEqual(all.reads, ['vendas__pedidos', 'vendas__norte__metas', 'rh__salarios'])

  // Without the company's folder, the group's subfolder and its tables stand, and the look-alike stays out.
  await granted({ kind: 'COMPANY' }, {})
  await granted(
    { kind: 'PERSON', personId: on.carla.id },
    { gold: { kind: 'MODELS', models: [modelId] } },
  )
  const group = await reachOf(on, on.carla, ids)
  assert.deepEqual(group.lake, {
    kind: 'SOME',
    containers: [
      { kind: 'FOLDER', layer: 'bronze', folder: 'vendas__norte' },
      { kind: 'TABLE', layer: 'bronze', name: 'rh__salarios' },
      { kind: 'TABLE', layer: 'bronze', name: 'vendas__pedidos' },
      { kind: 'TABLE', layer: 'gold', name: 'vendas__resumo' },
    ],
  })
  assert.deepEqual(group.reads, ['vendas__pedidos', 'vendas__norte__metas', 'rh__salarios'])

  // Out of the group, only the person's own mark is left; an owner reads the whole lake.
  assert.equal((await groups.take(on.ana, vendas, on.carla.id)).statusCode, 200)
  const own = await reachOf(on, on.carla, ids)
  assert.deepEqual(own.lake, {
    kind: 'SOME',
    containers: [{ kind: 'TABLE', layer: 'gold', name: 'vendas__resumo' }],
  })
  assert.deepEqual(own.reads, [])
  const ana = await on.hub.test.database.read(
    {
      kind: 'COMPANY',
      companyId: CompanyId.parse(on.companyId),
      personId: PersonId.parse(on.ana.id),
    },
    (tx) =>
      on.hub.identity.mayReadLake(tx, {
        companyId: CompanyId.parse(on.companyId),
        personId: PersonId.parse(on.ana.id),
        role: 'owner',
      }),
  )
  assert.deepEqual(ana, { kind: 'ALL' })
})

test('as pastas: uma pasta cobre o que é copiado depois, sem nova marca; a tabela de mesmo nome não a cobre', async (t) => {
  const on = await appCalls(t)
  const { ids } = await lakeOn(on)
  const person = { kind: 'PERSON', personId: on.carla.id }
  // A folder with the same name as a loose table: the mark is on the folder.
  await on.hub.test.asOwner(
    `insert into copies.lake_folder (company_id, layer, path) values ($1, 'bronze', 'solta')`,
    [on.companyId],
  )
  const bronze = { kind: 'FOLDERS', folders: ['solta', 'vendas'], tables: [ids.get('solta')] }
  const marked = await grantsOf(on.hub, on.companyId).lake(on.ana, person, { ...NO_LAKE, bronze })
  assert.equal(marked.statusCode, 204, marked.body)
  const later = await plantLakeTable(on, 'vendas__devolucoes', ['id'])
  const reads = new Map([...ids, ['vendas__devolucoes', LakeTableId.parse(later.tableId)]])
  const reach = await reachOf(on, on.carla, reads)
  assert.deepEqual(reach.lake, {
    kind: 'SOME',
    containers: [
      { kind: 'FOLDER', layer: 'bronze', folder: 'solta' },
      { kind: 'FOLDER', layer: 'bronze', folder: 'vendas' },
      { kind: 'TABLE', layer: 'bronze', name: 'solta' },
    ],
  })
  assert.deepEqual(reach.reads, [
    'vendas__pedidos',
    'vendas__norte__metas',
    'solta',
    'vendas__devolucoes',
  ])
})

test('as tabelas do lago: a lista de Dados traz exatamente as tabelas que as marcas cobrem', async (t) => {
  const on = await appCalls(t)
  const { ids } = await lakeOn(on)
  const person = { kind: 'PERSON', personId: on.carla.id }
  async function listedWith(lake: object) {
    const marked = await grantsOf(on.hub, on.companyId).lake(on.ana, person, {
      ...NO_LAKE,
      ...lake,
    })
    assert.equal(marked.statusCode, 204, marked.body)
    const answered = await call(
      on.hub,
      on.carla,
      'GET',
      `/api/companies/${on.companyId}/lake-tables`,
    )
    assert.equal(answered.statusCode, 200, answered.body)
    return Summaries.parse(answered.json())
      .map((table) => table.name)
      .toSorted()
  }
  function folders(...each: string[]) {
    return { kind: 'FOLDERS', folders: each, tables: [] }
  }
  assert.deepEqual(await listedWith({ bronze: folders('vendas') }), [
    'vendas__norte__metas',
    'vendas__pedidos',
  ])
  assert.deepEqual(await listedWith({ bronze: folders('vendas__norte') }), ['vendas__norte__metas'])
  assert.deepEqual(
    await listedWith({
      bronze: { kind: 'FOLDERS', folders: ['vendas'], tables: [ids.get('rh__salarios')] },
    }),
    ['rh__salarios', 'vendas__norte__metas', 'vendas__pedidos'],
  )
  assert.deepEqual(await listedWith({ silver: folders('vendas'), gold: { kind: 'LAYER' } }), [])
  assert.deepEqual(await listedWith({ bronze: { kind: 'LAYER' } }), [...TABLES].toSorted())
})
