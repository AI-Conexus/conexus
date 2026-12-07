import assert from 'node:assert/strict'
import { test } from 'node:test'
import { inProbeOrder } from '@conexus/connector-sdk'
import { PER_PROJECT } from './calls.ts'
import { CONNECTORS, connectorOf } from './index.ts'
import { mercadoLivre } from './mercado-livre/definition.ts'
import { mercadoLivreReads } from './mercado-livre/operations/index.ts'
import { sankhya } from './sankhya/definition.ts'
import { sankhyaReads } from './sankhya/operations/index.ts'

test('o catálogo acha cada conector pelo id, e nenhum id se repete', () => {
  const ids = CONNECTORS.map((connector) => connector.id)
  assert.equal(new Set(ids).size, ids.length)
  for (const connector of CONNECTORS) assert.equal(connectorOf(connector.id), connector)
  assert.equal(connectorOf('sankhya'), sankhya)
  assert.equal(connectorOf('Sankhya'), undefined)
  assert.equal(connectorOf('nope'), undefined)
})

test('o que o app lê do kit diz, de cada conector, quantas ligações um Projeto usa', () => {
  assert.deepEqual(
    Object.fromEntries(CONNECTORS.map(({ id, perProject }) => [id, perProject])),
    PER_PROJECT,
  )
})

test('o registro de leituras de um conector é a porta mais as operações, e o Testar é uma delas', () => {
  for (const [connector, reads] of [
    [sankhya, sankhyaReads],
    [mercadoLivre, mercadoLivreReads],
  ] as const)
    assert.deepEqual(Object.values(reads), inProbeOrder(connector), connector.id)
  assert.equal(sankhya.check.id, 'empresas')
  assert.equal(mercadoLivre.check.id, 'conta')
})

test('a classe da credencial: o Sankhya compartilhável, o Mercado Livre e o HubSpot exclusiva', () => {
  assert.partialDeepStrictEqual(
    Object.fromEntries(CONNECTORS.map(({ id, auth }) => [id, auth.credentialClass])),
    { sankhya: 'SHAREABLE', 'mercado-livre': 'EXCLUSIVE', hubspot: 'EXCLUSIVE' },
  )
})
