import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { LakeAccess } from '@conexus/hub-api'
import { LakeFolder, LakeTableId, LakeTableName, TreatmentModelId } from '@conexus/hub-api'
import { withMark, withoutMark } from './marks.ts'
import type { Place } from './reach.ts'

const T1 = LakeTableId.parse('11111111-1111-4111-8111-111111111111')
const M1 = TreatmentModelId.parse('44444444-4444-4444-8444-444444444444')
const VENDAS = LakeFolder.parse('vendas')
const NORTE = LakeFolder.parse('vendas__norte')
const NO_LAKE: LakeAccess = {
  bronze: { kind: 'NONE' },
  silver: { kind: 'NONE' },
  gold: { kind: 'NONE' },
}
const FOLDER: Place = { kind: 'FOLDER', layer: 'silver', folder: VENDAS }
const TABLE: Place = {
  kind: 'TABLE',
  layer: 'silver',
  id: T1,
  name: LakeTableName.parse('vendas__pedidos'),
}
const LAYER: Place = { kind: 'LAYER', layer: 'silver' }

function silver(access: LakeAccess['silver']): LakeAccess {
  return { ...NO_LAKE, silver: access }
}

test('marcar e tirar um lugar', () => {
  assert.deepEqual(
    withMark(silver({ kind: 'TABLES', tables: [T1] }), FOLDER),
    silver({ kind: 'FOLDERS', folders: [VENDAS], tables: [T1] }),
  )
  assert.deepEqual(withMark(NO_LAKE, TABLE), silver({ kind: 'TABLES', tables: [T1] }))
  assert.deepEqual(
    withMark(silver({ kind: 'FOLDERS', folders: [NORTE], tables: [] }), TABLE),
    silver({ kind: 'FOLDERS', folders: [NORTE], tables: [T1] }),
  )
  assert.deepEqual(
    withMark(silver({ kind: 'TABLES', tables: [T1] }), LAYER),
    silver({ kind: 'LAYER' }),
  )
  assert.deepEqual(
    withMark(silver({ kind: 'FOLDERS', folders: [VENDAS], tables: [] }), FOLDER),
    silver({ kind: 'FOLDERS', folders: [VENDAS], tables: [] }),
  )

  assert.deepEqual(
    withoutMark(silver({ kind: 'FOLDERS', folders: [VENDAS], tables: [T1] }), FOLDER),
    silver({ kind: 'TABLES', tables: [T1] }),
  )
  assert.deepEqual(
    withoutMark(silver({ kind: 'FOLDERS', folders: [VENDAS], tables: [] }), FOLDER),
    NO_LAKE,
  )
  assert.deepEqual(
    withoutMark(silver({ kind: 'FOLDERS', folders: [VENDAS, NORTE], tables: [] }), FOLDER),
    silver({ kind: 'FOLDERS', folders: [NORTE], tables: [] }),
  )
  assert.deepEqual(withoutMark(silver({ kind: 'TABLES', tables: [T1] }), TABLE), NO_LAKE)
  assert.deepEqual(withoutMark(silver({ kind: 'LAYER' }), LAYER), NO_LAKE)
  assert.deepEqual(withoutMark(silver({ kind: 'LAYER' }), FOLDER), silver({ kind: 'LAYER' }))
})

test('no Ouro, o que se marca são modelos', () => {
  const venda: Place = { kind: 'TABLE', layer: 'gold', id: M1, name: LakeTableName.parse('venda') }
  const gold: Place = { kind: 'FOLDER', layer: 'gold', folder: VENDAS }
  assert.deepEqual(withMark(NO_LAKE, venda), { ...NO_LAKE, gold: { kind: 'MODELS', models: [M1] } })
  assert.deepEqual(withMark({ ...NO_LAKE, gold: { kind: 'MODELS', models: [M1] } }, gold), {
    ...NO_LAKE,
    gold: { kind: 'FOLDERS', folders: [VENDAS], models: [M1] },
  })
  assert.deepEqual(
    withoutMark({ ...NO_LAKE, gold: { kind: 'FOLDERS', folders: [VENDAS], models: [M1] } }, gold),
    { ...NO_LAKE, gold: { kind: 'MODELS', models: [M1] } },
  )
  assert.deepEqual(
    withoutMark({ ...NO_LAKE, gold: { kind: 'MODELS', models: [M1] } }, venda),
    NO_LAKE,
  )
})
