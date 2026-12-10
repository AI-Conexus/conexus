import assert from 'node:assert/strict'
import { test } from 'node:test'
import { Manifest, versionFiles } from './index.ts'

const GOOD = {
  contract: 1,
  entry: 'worker.js',
  migrations: [{ id: '001_recado', statements: ['CREATE TABLE recado (id int)'] }],
  assets: ['index.html', 'css/app.css'],
}

/** The shapes a manifest held before decision 0055's amendment, as the versions sent then keep them. */
const STORED_OPERATIONS = {
  escrever: {
    input: {
      type: 'object',
      properties: { texto: { type: 'string', minLength: 1, maxLength: 500 } },
      required: ['texto'],
    },
    output: { type: 'object', properties: { id: { type: 'integer' } }, required: ['id'] },
  },
}

function refuses(change: (manifest: typeof GOOD) => unknown) {
  const copy = structuredClone(GOOD)
  assert.equal(Manifest.safeParse(change(copy) ?? copy).success, false)
}

test('um manifesto do contrato 1 passa e diz os arquivos da pasta', () => {
  const manifest = Manifest.parse(GOOD)
  assert.deepEqual(versionFiles(manifest), ['worker.js', 'assets/index.html', 'assets/css/app.css'])
})

test('um manifesto guardado com operations segue válido, e nenhuma forma é lida', () => {
  assert.equal(Manifest.safeParse({ ...GOOD, operations: STORED_OPERATIONS }).success, true)
  assert.equal(Manifest.safeParse({ ...GOOD, operations: {} }).success, true)
  const unread = { escrever: { input: { type: 'date' } }, outra: 'qualquer' }
  assert.equal(Manifest.safeParse({ ...GOOD, operations: unread }).success, true)
})

test('recusa contract diferente de 1 e campo a mais', () => {
  refuses((m) => ({ ...m, contract: 2 }))
  refuses((m) => ({ ...m, extra: true }))
})

test('recusa caminho absoluto, com .., repetido, e entrada que não é .js', () => {
  refuses((m) => ({ ...m, assets: ['/index.html'] }))
  refuses((m) => ({ ...m, assets: ['../index.html'] }))
  refuses((m) => ({ ...m, assets: ['a/./b.css'] }))
  refuses((m) => ({ ...m, assets: ['index.html', 'index.html'] }))
  refuses((m) => ({ ...m, entry: 'worker.ts' }))
})

test('recusa migração sem comando e ids repetidos', () => {
  refuses((m) => ({ ...m, migrations: [{ id: '001', statements: [] }] }))
  refuses((m) => ({
    ...m,
    migrations: [
      { id: '001', statements: ['SELECT 1'] },
      { id: '001', statements: ['SELECT 2'] },
    ],
  }))
})

test('connectors é opcional, e um conector repetido ou uma lista vazia de operações não passa', () => {
  const connectors = [
    { connector: 'sankhya', operations: ['pedidos', 'consultar'] },
    { connector: 'mercado-livre', operations: ['perguntas'] },
  ]
  assert.deepEqual(Manifest.parse({ ...GOOD, connectors }).connectors, connectors)
  for (const bad of [
    [connectors[0], connectors[0]],
    [{ connector: 'sankhya', operations: [] }],
    [{ connector: 'sankhya', operations: [''] }],
    [{ connector: 'Sankhya', operations: ['pedidos'] }],
    [{ connector: 'sankhya', operations: ['pedidos'], extra: true }],
  ]) {
    assert.equal(Manifest.safeParse({ ...GOOD, connectors: bad }).success, false)
  }
})

test('roles é opcional, e um papel repetido ou de nome inválido não passa', () => {
  assert.equal(Manifest.safeParse(GOOD).success, true)
  const roles = [
    { name: 'vendedor', label: 'Vendedor' },
    { name: 'gerente', label: 'Gerente' },
  ]
  assert.deepEqual(Manifest.parse({ ...GOOD, roles }).roles, roles)
  for (const bad of [
    [roles[0], roles[0]],
    [{ name: 'Chefe', label: 'Chefe' }],
    [{ name: 'a', label: ' ' }],
  ]) {
    assert.equal(Manifest.safeParse({ ...GOOD, roles: bad }).success, false)
  }
})

test('data é opcional', () => {
  assert.equal(Manifest.safeParse(GOOD).success, true)
  const pedidos = { alias: 'pedidos', table: 'sankhya__tgfcab', columns: ['nunota'] }
  const dated = { ...pedidos, alias: 'notas_2', window: { column: 'dtneg', months: 12 } }
  assert.equal(Manifest.safeParse({ ...GOOD, data: [pedidos, dated] }).success, true)
  const refused = [
    [pedidos, pedidos],
    [{ ...pedidos, alias: 'pedidos__cx' }],
    [{ ...pedidos, alias: 'pedidos_' }],
    [{ ...pedidos, alias: 'Pedidos' }],
    [{ ...pedidos, alias: `a${'b'.repeat(48)}` }],
    [{ ...pedidos, table: 'Sankhya.TGFCAB' }],
    [{ ...pedidos, columns: [] }],
    [{ ...pedidos, window: { column: 'dtneg', months: 0 } }],
    [{ ...pedidos, window: { column: 'dtneg', months: 121 } }],
    Array.from({ length: 51 }, (_, index) => ({ ...pedidos, alias: `p${index}` })),
  ]
  for (const data of refused)
    assert.equal(Manifest.safeParse({ ...GOOD, data }).success, false, JSON.stringify(data[0]))
})
