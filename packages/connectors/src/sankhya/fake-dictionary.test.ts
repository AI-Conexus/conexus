import assert from 'node:assert/strict'
import { test } from 'node:test'
import { tableReachOf } from '@conexus/connector-sdk/testing'
import { discoverTables } from '../index.ts'
import { sankhya } from './definition.ts'
import { sankhyaFake } from './fake.ts'

test('o double esconde e devolve uma tabela do dicionário, e a tabela que não existe é 404', async () => {
  const fake = sankhyaFake()
  const reach = await tableReachOf(sankhya, fake)
  function route(table: string, tem: boolean) {
    const url = `${sankhya.origin}/__teste/dicionario/${table}`
    return fake.handle(new Request(url, { method: 'POST', body: JSON.stringify({ tem }) }))
  }
  async function answered(source: string) {
    const found = await discoverTables(reach)
    const own = found.find(
      ({ declaration }) =>
        declaration.source.kind === 'TABLE' && declaration.source.table === source,
    )
    return own?.columns ?? null
  }
  assert.notEqual(await answered('TGFCAB_EXC'), null)
  assert.equal((await route('TGFCAB_EXC', false)).status, 200)
  assert.equal(await answered('TGFCAB_EXC'), null, 'o dicionário não tem a tabela')
  assert.notEqual(await answered('TGFCAB'), null, 'as outras continuam')
  assert.equal((await route('TGFCAB_EXC', false)).status, 200, 'esconder duas vezes é o mesmo')
  assert.equal((await route('TGFCAB_EXC', true)).status, 200)
  assert.notEqual(await answered('TGFCAB_EXC'), null)
  assert.equal((await route('NAOEXISTE', false)).status, 404)
})
