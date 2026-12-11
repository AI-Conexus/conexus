import assert from 'node:assert/strict'
import { test } from 'node:test'
import { LakeFolder } from '@conexus/hub-api'
import { moveReach } from './lake-folders.ts'

function folder(path: string | null) {
  return path === null ? null : LakeFolder.parse(path)
}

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
