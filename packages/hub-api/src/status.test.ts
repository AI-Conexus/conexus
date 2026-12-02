import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Version } from './status.ts'

test('a versão aceita a tag e a saída longa do git describe', () => {
  for (const version of ['v0.24.138', 'v0.24.138-3-g8e9b32c69', 'v0.24.138-0-gabc1234'])
    assert.equal(Version.parse(version), version)
})

test('a versão recusa a forma curta, a sem o v, o hash curto e o sufixo livre', () => {
  for (const version of [
    'v0.24',
    '0.24.138-1-gabc1234',
    'v0.24.138-teste',
    'v0.24.138-3-gabc123',
    'v0.24.138-3-gABC1234',
    `v0.24.138-3-g${'a'.repeat(41)}`,
    'v0.24.138-g8e9b32c69',
    'v0.24.138--gabc1234',
    'v0.24.138-3-g8e9b32c69-dirty',
    ' v0.24.138',
  ])
    assert.equal(Version.safeParse(version).success, false, version)
})
