// What the Hub keeps of a table of an account (#1876): the columns a read leaves out, and the
// declaration made again from the source and label, with no call to the source.
import assert from 'node:assert/strict'
import { test } from 'node:test'
import {
  copiedDeclarationOf,
  discoverTables,
  sourceOf,
  withAccountTables,
} from '@conexus/connector-sdk'
import { CONTA_DOIS, caderno, cadernoFake, tableReachOf } from '@conexus/connector-sdk/testing'
import { armazem } from './test-connector.ts'

async function listed(notebooks: Parameters<typeof cadernoFake>[0]) {
  const reach = await withAccountTables(await tableReachOf(caderno, cadernoFake(notebooks)))
  return 'connector' in reach ? reach : assert.fail(reach.code)
}

test('as colunas que a leitura deixa de fora saem com a tabela', async () => {
  const [notebook] = CONTA_DOIS
  assert.ok(notebook)
  const gapped = { ...notebook, folhas: notebook.folhas.map((sheet) => ({ ...sheet, fora: 2 })) }
  const found = await discoverTables(await listed([gapped]))
  assert.deepEqual(
    found.map(({ declaration, skipped }) => [sourceOf(declaration), skipped]),
    [
      ['NOTAS', undefined],
      ['TITULOS', undefined],
      ['C3_F1', 2],
    ],
  )
})

test('uma tabela copiada é declarada de novo pelo que se guardou dela, sem pedido à fonte', () => {
  const fixed = copiedDeclarationOf(caderno, 'NOTAS', 'outro nome')
  assert.equal(fixed?.label['pt-BR'], 'Notas')
  const own = copiedDeclarationOf(caderno, 'C1_F1', 'Preços: Atual')
  assert.deepEqual([own && sourceOf(own), own?.label['pt-BR']], ['C1_F1', 'Preços: Atual'])
  assert.equal(copiedDeclarationOf(armazem, 'C1_F1', 'Preços: Atual'), undefined)
  assert.equal(copiedDeclarationOf(caderno, 'C1-F1', 'x'), undefined)
})
