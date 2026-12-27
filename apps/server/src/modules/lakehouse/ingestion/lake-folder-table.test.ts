import assert from 'node:assert/strict'
import { test } from 'node:test'
import { A, B, seeded } from './test-lake-tables.ts'

function folderOf(company: string, layer: string, path: string) {
  return `insert into copies.lake_folder(company_id, layer, path) values ('${company}', '${layer}', '${path}')`
}

test('a pasta guardada: uma por empresa, camada e caminho, com um ou dois níveis e até 57, e sai com a empresa', async (t) => {
  const { asOwner } = await seeded(t)
  for (const [company, layer, path] of [
    [A, 'silver', 'vendas'],
    [A, 'silver', 'vendas__norte'],
    [A, 'gold', 'vendas'],
    [B, 'silver', 'vendas'],
    [A, 'bronze', 'a'.repeat(57)],
  ] as const)
    await asOwner(folderOf(company, layer, path))
  await assert.rejects(asOwner(folderOf(A, 'silver', 'vendas')), {
    code: '23505',
    constraint: 'lake_folder_pkey',
  })
  await assert.rejects(asOwner(folderOf(A, 'raw', 'vendas')), {
    code: '23514',
    constraint: 'lake_folder_layer',
  })
  for (const path of ['Vendas', 'vendas__', '__vendas', 'vendas___norte', 'a__b__c'])
    await assert.rejects(
      asOwner(folderOf(A, 'silver', path)),
      { code: '23514', constraint: 'lake_folder_path' },
      path,
    )
  await assert.rejects(asOwner(folderOf(A, 'silver', 'a'.repeat(58))), {
    code: '23514',
    constraint: 'lake_folder_path_length',
  })
  await asOwner(`delete from auth.member where company_id = '${B}'`)
  await asOwner(`delete from auth.company where id = '${B}'`)
  assert.deepEqual(
    await asOwner(`select distinct company_id from copies.lake_folder`),
    [{ company_id: A }],
    'a empresa leva as pastas dela',
  )
})
