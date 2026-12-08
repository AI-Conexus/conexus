// A whole read cut by month keeps the rows with no date (#1939).
import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tableReachOf, walkTable } from '@conexus/connector-sdk/testing'
import { discoverTables } from '../index.ts'
import { sankhyaFake } from '../testing.ts'
import { sankhya } from './definition.ts'

test('o corte por mês de uma data fora da chave: a linha sem data vem na primeira parte, e só nela', async () => {
  const reach = await tableReachOf(sankhya, sankhyaFake())
  const found = await discoverTables(reach)
  const items = found.find(({ declaration }) => declaration.name === 'notas_itens')
  const table = items?.declaration ?? assert.fail()
  const columns = items?.columns ?? assert.fail()
  function part(from: string | null, before: string | null) {
    return walkTable(reach, table, { kind: 'MONTHS', column: 'DTALTER', from, before }, columns)
  }
  const first = await part(null, '2026-10')
  const last = await part('2026-10', null)
  const everything = await walkTable(reach, table, { kind: 'ALL' }, columns)
  assert.equal(first.filter((row) => row.DTALTER === null).length, 1)
  assert.ok(last.length > 0)
  assert.deepEqual(
    [...first, ...last].map((row) => `${row.NUNOTA} ${row.SEQUENCIA}`).sort(),
    everything.map((row) => `${row.NUNOTA} ${row.SEQUENCIA}`).sort(),
  )
})
