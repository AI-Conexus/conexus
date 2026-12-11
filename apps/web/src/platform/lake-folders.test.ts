import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LakeFolder, ListedFolder } from '@conexus/hub-api'
import { moveReach, tableCount } from './lake-folders.ts'

function folder(path: string | null) {
  return path === null ? null : LakeFolder.parse(path)
}

test('a contagem de vendas não soma a pasta irmã vendasx', () => {
  const listed = [
    { path: 'vendas', tables: ['vendas__metas'] },
    { path: 'vendas__norte', tables: ['vendas__norte__pedidos'] },
    { path: 'vendasx', tables: ['vendasx__notas'] },
  ].map((one) => ListedFolder.parse(one))
  assert.equal(tableCount(listed, LakeFolder.parse('vendas')), 2)
})

const MOVES = [
  [null, 'vendas', ['vendas'], []],
  ['sankhya', null, [], ['sankhya']],
  ['vendas', 'vendas__norte', ['vendas__norte'], []],
  ['vendas__norte', 'vendasx', ['vendasx'], ['vendas', 'vendas__norte']],
] as const

for (const [from, to, gains, loses] of MOVES) {
  test(`o que o mover de ${from} para ${to} ganha e perde`, () => {
    assert.deepEqual(moveReach(folder(from), folder(to)), { gains, loses })
  })
}
