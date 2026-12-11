import assert from 'node:assert/strict'
import { test } from 'node:test'
import type { TreatmentOn } from './test-treatment.ts'
import { tableOf, treatmentOn } from './test-treatment.ts'

// A moved Prata table keeps the id of the copy it treats, which its grants name (#2147).
async function copyIdOf(on: TreatmentOn, name: string) {
  const [copy] = await on.rows(`select id from copies.lake_table where name = $1`, [name])
  return String(copy?.id)
}

test('a tabela movida mantém o id da cópia', async (t) => {
  const on = await treatmentOn(t)
  await on.rows(
    `update copies.lake_table set silver_name = 'vendas__notas' where name = 'sankhya__notas'`,
  )
  const moved = tableOf(await on.listed(), 'silver', 'vendas__notas')
  assert.ok(moved.layer === 'silver')
  assert.equal(moved.id, await copyIdOf(on, 'sankhya__notas'))
})
