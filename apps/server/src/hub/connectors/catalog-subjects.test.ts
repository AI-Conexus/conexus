import assert from 'node:assert/strict'
import { test } from 'node:test'
import { CONNECTORS, TEXT_LANGUAGES as KIT_LANGUAGES } from '@conexus/connectors'
import { TEXT_LANGUAGES } from '@conexus/hub-api'
import { ConnectorApps } from '../../platform/config-connectors.ts'
import { connectorEntryOf, subjectsOf } from './public.ts'

test('o catálogo traz os assuntos do kit com as operações, e marca as da porta de leitura', () => {
  const sankhya = CONNECTORS.find(({ id }) => id === 'sankhya')
  assert.ok(sankhya)
  const subjects = subjectsOf(sankhya)
  const porta = subjects.find(({ id }) => id === 'porta')
  assert.deepEqual(porta?.label, { 'pt-BR': 'Porta de leitura', en: 'Read door' })
  const entry = connectorEntryOf(sankhya, new Map())
  assert.deepEqual(entry.category, { id: 'erp', label: { 'pt-BR': 'ERP', en: 'ERP' } })
  assert.deepEqual(entry.summary, sankhya.summary)
  assert.deepEqual(Object.keys(entry.summary), ['pt-BR', 'en'])
  assert.deepEqual(
    porta?.operations.map(({ id, door, effect }) => [id, door, effect]),
    [
      ['consultar', true, 'READ'],
      ['carregar', true, 'READ'],
    ],
  )
  const vendas = subjects.find(({ id }) => id === 'vendas')
  const pedidos = vendas?.operations.find(({ id }) => id === 'pedidos')
  assert.deepEqual([pedidos?.door, pedidos?.effect], [false, 'READ'])
  const every = subjects.flatMap(({ operations }) => operations.map(({ id }) => id))
  const kit = [...Object.values(sankhya.readDoor ?? {}), ...sankhya.operations].map(({ id }) => id)
  assert.deepEqual([...every].sort(), [...kit].sort())
})

test('o catálogo diz por que um conector não copia para o lago: a regra única de copy-source', () => {
  const reasons = Object.fromEntries(
    CONNECTORS.map((connector) => [
      connector.id,
      connectorEntryOf(connector, new Map()).lakeUnavailable,
    ]),
  )
  assert.partialDeepStrictEqual(reasons, {
    sankhya: null,
    'mercado-livre': 'EXCLUSIVE_CREDENTIAL',
    hubspot: 'EXCLUSIVE_CREDENTIAL',
  })
})

test('um conector de credencial compartilhável sem tabela declarada não copia para o lago', () => {
  const sankhya = CONNECTORS.find(({ id }) => id === 'sankhya')
  assert.ok(sankhya)
  assert.equal(
    connectorEntryOf({ ...sankhya, tables: undefined }, new Map()).lakeUnavailable,
    'NO_TABLES',
  )
})

test('o kit e o contrato do Hub carregam a mesma lista de idiomas', () => {
  assert.deepEqual(KIT_LANGUAGES, TEXT_LANGUAGES)
})

test('um conector que entra com a conta só está disponível com a chave do aplicativo instalada', () => {
  const drive = CONNECTORS.find(({ id }) => id === 'google-drive')
  assert.ok(drive)
  assert.equal(connectorEntryOf(drive, new Map()).available, false)
  const app = ConnectorApps.parse(
    JSON.stringify({ [drive.id]: { clientId: 'id', clientSecret: 'segredo' } }),
  ).get(drive.id)
  assert.ok(app)
  assert.equal(connectorEntryOf(drive, new Map([[drive.id, app]])).available, true)
})
