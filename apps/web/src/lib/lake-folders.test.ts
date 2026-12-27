import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LakeFolder, ListedFolder } from '@conexus/contracts'
import { tableCount } from './lake-folders.ts'

test('a contagem de vendas não soma a pasta irmã vendasx', () => {
  const listed = [
    { path: 'vendas', tables: ['vendas__metas'] },
    { path: 'vendas__norte', tables: ['vendas__norte__pedidos'] },
    { path: 'vendasx', tables: ['vendasx__notas'] },
  ].map((one) => ListedFolder.parse(one))
  assert.equal(tableCount(listed, LakeFolder.parse('vendas')), 2)
})
