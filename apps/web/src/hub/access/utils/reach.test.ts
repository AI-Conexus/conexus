import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { DataGrantTarget, GrantTo, LakeAccess, TeamView } from '@conexus/contracts'
import {
  LakeFolder,
  LakeTableId,
  LakeTableName,
  PersonId,
  TeamId,
  TreatmentModelId,
} from '@conexus/contracts'
import type { LakeNames, Place } from './reach.ts'
import { holds, originOf } from './reach.ts'

const PEDIDOS = LakeTableId.parse('11111111-1111-4111-8111-111111111111')
const METAS = LakeTableId.parse('22222222-2222-4222-8222-222222222222')
const LOOK_ALIKE = LakeTableId.parse('33333333-3333-4333-8333-333333333333')
const VENDA = TreatmentModelId.parse('44444444-4444-4444-8444-444444444444')
const NAMES: LakeNames = {
  bronze: new Map(),
  silver: new Map([
    [PEDIDOS, LakeTableName.parse('vendas__pedidos')],
    [METAS, LakeTableName.parse('vendas__norte__metas')],
    [LOOK_ALIKE, LakeTableName.parse('vendasx__metas')],
  ]),
  gold: new Map([[VENDA, LakeTableName.parse('venda')]]),
}
const ANA = PersonId.parse('person-ana')
const BRUNO = PersonId.parse('person-bruno')
const VENDAS_TEAM: TeamView = {
  id: TeamId.parse('v'.repeat(32)),
  name: 'Vendas',
  members: [{ personId: ANA, name: 'Ana Lima' }],
}
const NO_LAKE: LakeAccess = {
  bronze: { kind: 'NONE' },
  silver: { kind: 'NONE' },
  gold: { kind: 'NONE' },
}

function folder(path: string, layer: 'bronze' | 'silver' | 'gold' = 'silver'): Place {
  return { kind: 'FOLDER', layer, folder: LakeFolder.parse(path) }
}
function silverTable(id: LakeTableId): Place {
  const name = NAMES.silver.get(id)
  if (name === undefined) throw new Error(`no name for ${id}`)
  return { kind: 'TABLE', layer: 'silver', id, name }
}
function grant(to: GrantTo, lake: Partial<LakeAccess>): DataGrantTarget {
  return { to, connections: [], lake: { ...NO_LAKE, ...lake } }
}
const VENDAS_FOLDERS: LakeAccess['silver'] = {
  kind: 'FOLDERS',
  folders: [LakeFolder.parse('vendas')],
  tables: [],
}
const PERSON = { kind: 'PERSON', personId: ANA } as const
const TEAM = { kind: 'TEAM', teamId: VENDAS_TEAM.id } as const

function origin(target: GrantTo, place: Place, grants: DataGrantTarget[]) {
  return originOf(target, place, grants, [VENDAS_TEAM], NAMES)
}

test('de onde vem: marcado aqui', () => {
  assert.deepEqual(origin(PERSON, folder('vendas'), [grant(PERSON, { silver: VENDAS_FOLDERS })]), {
    kind: 'HERE',
  })
  const table = silverTable(PEDIDOS)
  assert.deepEqual(
    origin(PERSON, table, [grant(PERSON, { silver: { kind: 'TABLES', tables: [PEDIDOS] } })]),
    { kind: 'HERE' },
  )
})

test('de onde vem: herdado da pasta e da camada', () => {
  assert.deepEqual(
    origin(PERSON, silverTable(METAS), [grant(PERSON, { silver: VENDAS_FOLDERS })]),
    { kind: 'ABOVE', at: folder('vendas') },
  )
  assert.deepEqual(
    origin(PERSON, folder('vendas__norte'), [grant(PERSON, { silver: { kind: 'LAYER' } })]),
    { kind: 'ABOVE', at: { kind: 'LAYER', layer: 'silver' } },
  )
})

test('de onde vem: a marca mais perto é a que conta', () => {
  const both = grant(PERSON, {
    silver: {
      kind: 'FOLDERS',
      folders: [LakeFolder.parse('vendas'), LakeFolder.parse('vendas__norte')],
      tables: [],
    },
  })
  assert.deepEqual(origin(PERSON, silverTable(METAS), [both]), {
    kind: 'ABOVE',
    at: folder('vendas__norte'),
  })
})

test('de onde vem: pela empresa toda e pelo grupo de quem está nele', () => {
  const company = grant({ kind: 'COMPANY' }, { gold: { kind: 'LAYER' } })
  const venda: Place = {
    kind: 'TABLE',
    layer: 'gold',
    id: VENDA,
    name: LakeTableName.parse('venda'),
  }
  assert.deepEqual(origin(PERSON, venda, [company]), {
    kind: 'THROUGH',
    to: { kind: 'COMPANY' },
    at: { kind: 'LAYER', layer: 'gold' },
  })
  assert.partialDeepStrictEqual(origin(TEAM, venda, [company]), {
    kind: 'THROUGH',
    to: { kind: 'COMPANY' },
  })
  const team = grant(TEAM, { silver: VENDAS_FOLDERS })
  assert.deepEqual(origin(PERSON, silverTable(PEDIDOS), [team]), {
    kind: 'THROUGH',
    to: TEAM,
    at: folder('vendas'),
  })
  assert.deepEqual(origin({ kind: 'PERSON', personId: BRUNO }, silverTable(PEDIDOS), [team]), {
    kind: 'NONE',
  })
  assert.deepEqual(origin({ kind: 'COMPANY' }, silverTable(PEDIDOS), [team]), { kind: 'NONE' })
})

test('de onde vem: ninguém marcou, e vendasx__metas não está em vendas', () => {
  assert.deepEqual(origin(PERSON, silverTable(PEDIDOS), []), { kind: 'NONE' })
  assert.deepEqual(
    origin(PERSON, silverTable(LOOK_ALIKE), [grant(PERSON, { silver: VENDAS_FOLDERS })]),
    { kind: 'NONE' },
  )
})

// The server's own cases (apps/server/src/modules/data/lake-view.test.ts, lakeReachOf and readerAccessOf):
// a reach of named Bronze tables, the Prata folder vendas and the Ouro layer.
const REPORT = LakeTableId.parse('55555555-5555-4555-8555-555555555555')
const SALARIES = LakeTableId.parse('66666666-6666-4666-8666-666666666666')
function bronze(id: LakeTableId, name: string): Place {
  return { kind: 'TABLE', layer: 'bronze', id, name: LakeTableName.parse(name) }
}
const LARGE: readonly Place[] = [
  bronze(REPORT, 'relatorio_de_vendas_por_cliente_03'),
  folder('vendas'),
  { kind: 'LAYER', layer: 'gold' },
]
const SERVER_CASES: readonly [Place, boolean][] = [
  [bronze(REPORT, 'relatorio_de_vendas_por_cliente_03'), true],
  [bronze(SALARIES, 'rh__salarios'), false],
  [silverTable(METAS), true],
  [silverTable(PEDIDOS), true],
  [silverTable(LOOK_ALIKE), false],
  [folder('vendas'), true],
  [folder('vendas__norte'), true],
  [folder('vendasx'), false],
  [folder('vendas', 'bronze'), false],
  [{ kind: 'TABLE', layer: 'gold', id: VENDA, name: LakeTableName.parse('venda') }, true],
  [folder('vendas', 'gold'), true],
]

for (const [place, held] of SERVER_CASES) {
  test(`o alcance do servidor: ${place.layer} ${place.kind === 'FOLDER' ? place.folder : place.kind === 'TABLE' ? place.name : ''} ${held ? 'lê' : 'não lê'}`, () => {
    assert.equal(
      LARGE.some((wider) => holds(wider, place)),
      held,
    )
  })
}
