import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LakeLayer } from '@conexus/contracts'
import { CompanyId, LakeFolder, LakeTableName, PersonId } from '@conexus/contracts'
import { lakeReaderOn } from '../../infra/aws/test-lake-reader.ts'
import { grantsOf, NO_LAKE } from '../../modules/access/test-grants.ts'
import type { AppCalls, Person } from '../../modules/connectors/test-app-calls.ts'
import { appCalls } from '../../modules/connectors/test-app-calls.ts'
import type { LakeContainer } from '../../platform/identity/index.ts'
import { lakeReachOf } from '../../platform/identity/index.ts'
import { plantLakeTable } from '../apps/test-versions.ts'
import type { LakeRead, ReadAccess } from './public.ts'
import { readerAccessOf } from './public.ts'

function table(layer: LakeLayer, name: string): LakeContainer {
  return { kind: 'TABLE', layer, name: LakeTableName.parse(name) }
}

/** The tables of a reader's policy, as the patterns after the catalog's and the databases'. */
function tablesOf(read: ReadAccess): readonly string[] | 'ALL' | 'QUERY_REFUSED' {
  if (read.kind === 'QUERY_REFUSED') return read.kind
  if (read.access.kind === 'ALL') return 'ALL'
  const [, glue] = JSON.parse(read.access.text).Statement
  return glue.Resource.slice(2)
}

const PATTERN = 'arn:aws:glue:*:*:table/*/'
/** Forty tables of long names, which no policy holds together, beside a folder and a layer. */
const NAMED = Array.from({ length: 40 }, (_, n) =>
  table('bronze', `relatorio_de_vendas_por_cliente_${String(n).padStart(2, '0')}`),
)
const VENDAS: LakeContainer = {
  kind: 'FOLDER',
  layer: 'silver',
  folder: LakeFolder.parse('vendas'),
}
const LARGE = lakeReachOf([...NAMED, VENDAS, { kind: 'LAYER', layer: 'gold' }])

function queried(...named: [LakeLayer, string][]): LakeRead {
  return {
    kind: 'QUERY',
    named: named.map(([layer, name]) => ({ layer, table: LakeTableName.parse(name) })),
  }
}

test('a política não cabe: a leitura de uma tabela leva só a tabela pedida (critério 16)', () => {
  const asked = {
    kind: 'TABLE',
    layer: 'bronze',
    name: LakeTableName.parse('relatorio_de_vendas_por_cliente_07'),
  } as const
  assert.deepEqual(tablesOf(readerAccessOf(LARGE, asked)), [
    `${PATTERN}bronze/relatorio_de_vendas_por_cliente_07`,
  ])
  const inFolder = {
    kind: 'TABLE',
    layer: 'silver',
    name: LakeTableName.parse('vendas__metas'),
  } as const
  assert.deepEqual(tablesOf(readerAccessOf(LARGE, inFolder)), [`${PATTERN}silver/vendas__metas`])
})

test('a política não cabe: uma consulta leva o contêiner de cada tabela que nomeia (critério 16)', () => {
  const read = queried(
    ['bronze', 'relatorio_de_vendas_por_cliente_03'],
    ['silver', 'vendas__metas'],
    ['silver', 'vendas__norte__metas'],
    ['gold', 'resumo'],
  )
  assert.deepEqual(tablesOf(readerAccessOf(LARGE, read)), [
    `${PATTERN}bronze/relatorio_de_vendas_por_cliente_03`,
    `${PATTERN}gold/*`,
    `${PATTERN}silver/vendas__*`,
  ])
})

test('a política não cabe: um nome fora do alcance não entra, nem na consulta nem na tabela (critério 16)', () => {
  const read = queried(
    ['bronze', 'relatorio_de_vendas_por_cliente_03'],
    ['bronze', 'rh__salarios'],
    ['silver', 'vendasx__metas'],
  )
  assert.deepEqual(tablesOf(readerAccessOf(LARGE, read)), [
    `${PATTERN}bronze/relatorio_de_vendas_por_cliente_03`,
  ])
  const outside = {
    kind: 'TABLE',
    layer: 'bronze',
    name: LakeTableName.parse('rh__salarios'),
  } as const
  assert.deepEqual(tablesOf(readerAccessOf(LARGE, outside)), [])
})

test('a política não cabe: a consulta que nomeia mais do que cabe é recusada (critério 16)', () => {
  const read = queried(
    ...NAMED.map((each): [LakeLayer, string] => [
      each.layer,
      each.kind === 'TABLE' ? each.name : '',
    ]),
  )
  assert.equal(tablesOf(readerAccessOf(LARGE, read)), 'QUERY_REFUSED')
})

test('a política que cabe é a do alcance inteiro, qualquer que seja a leitura', () => {
  const reach = lakeReachOf([table('bronze', 'pedidos'), VENDAS])
  const whole = [`${PATTERN}bronze/pedidos`, `${PATTERN}silver/vendas__*`]
  assert.deepEqual(tablesOf(readerAccessOf(reach, queried(['bronze', 'pedidos']))), whole)
  const asked = { kind: 'TABLE', layer: 'bronze', name: LakeTableName.parse('pedidos') } as const
  assert.deepEqual(tablesOf(readerAccessOf(reach, asked)), whole)
})

const TABLES = ['vendas__pedidos', 'rh__salarios'] as const

async function planted(on: AppCalls) {
  const planted = []
  for (const name of TABLES) planted.push(await plantLakeTable(on, name, ['id']))
  return planted
}

/** The reader access of one person for a read of `vendas__pedidos`, from the reach identity reads now. */
async function accessOf(on: AppCalls, person: Person, role: 'owner' | 'admin' | 'member') {
  const companyId = CompanyId.parse(on.companyId)
  const personId = PersonId.parse(person.id)
  const scope = { kind: 'COMPANY', companyId, personId } as const
  const reach = await on.hub.test.database.read(scope, (tx) =>
    on.hub.identity.mayReadLake(tx, { companyId, personId, role }),
  )
  const read = queried(['bronze', 'vendas__pedidos'], ['bronze', 'rh__salarios'])
  const access = readerAccessOf(reach, read)
  assert.equal(access.kind, 'READER')
  return access.access
}

test('o dono e o administrador leem com o papel; a pessoa, com a política das suas marcas', async (t) => {
  const on = await appCalls(t)
  const ids = await planted(on)
  const grants = grantsOf(on.hub, on.companyId)
  const marked = await grants.lake(
    on.ana,
    { kind: 'PERSON', personId: on.carla.id },
    { ...NO_LAKE, bronze: { kind: 'TABLES', tables: ids.map(({ tableId }) => tableId) } },
  )
  assert.equal(marked.statusCode, 204, marked.body)
  assert.deepEqual(await accessOf(on, on.ana, 'owner'), { kind: 'ALL' })
  assert.deepEqual(await accessOf(on, on.bruno, 'admin'), { kind: 'ALL' })
  const carla = await accessOf(on, on.carla, 'member')
  assert.equal(carla.kind, 'POLICY')
})

test('uma marca tirada vale na próxima leitura, sem outra chamada à AWS além do AssumeRole dela (critério 14)', async (t) => {
  const on = await appCalls(t)
  const reader = await lakeReaderOn(t)
  const [pedidos, salarios] = await planted(on)
  assert.ok(pedidos !== undefined && salarios !== undefined)
  const grants = grantsOf(on.hub, on.companyId)
  const carla = PersonId.parse(on.carla.id)
  async function marked(tables: string[]) {
    const bronze = { kind: 'TABLES', tables }
    const answered = await grants.lake(
      on.ana,
      { kind: 'PERSON', personId: carla },
      { ...NO_LAKE, bronze },
    )
    assert.equal(answered.statusCode, 204, answered.body)
  }
  async function read() {
    await reader.read(carla, await accessOf(on, on.carla, 'member'))
    return reader.entered().map(({ policy }) => policy ?? '')
  }

  await marked([pedidos.tableId, salarios.tableId])
  const [both] = await read()
  assert.ok(both?.includes('bronze/rh__salarios') && both.includes('bronze/vendas__pedidos'))
  assert.equal((await read()).length, 1, 'the same marks read with the same session')

  const hubCalls = on.hub.aws.calls.length
  const wire = reader.requests().length
  await marked([pedidos.tableId])
  assert.equal(on.hub.aws.calls.length, hubCalls, 'the mark change calls no AWS')
  assert.equal(reader.requests().length, wire, 'nor enters a reader')

  const [, without] = await read()
  assert.ok(without?.includes('bronze/vendas__pedidos'))
  assert.ok(!without?.includes('rh__salarios'), 'the next read enters without the removed table')
  assert.deepEqual(reader.requests(), ['AssumeRole', 'AssumeRole'])
})
