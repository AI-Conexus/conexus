import assert from 'node:assert/strict'
import { readdirSync, readFileSync } from 'node:fs'
import { join, relative } from 'node:path'
import { test } from 'node:test'
import { CONNECTOR_CATEGORIES, inProbeOrder } from '@conexus/connector-sdk'
import { PER_PROJECT } from './calls.ts'
import { CONNECTORS, connectorOf, DATABASES } from './index.ts'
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

test('nenhum tipo da lista fica sem conector: um tipo entra com o primeiro que precisa dele', () => {
  const used = new Set([...CONNECTORS, ...DATABASES].map(({ category }) => category))
  assert.deepEqual([...used].sort(), Object.keys(CONNECTOR_CATEGORIES).sort())
})

test('o que o app lê do kit diz, de cada conector que ele lê, quantas ligações um Projeto usa', () => {
  for (const [id, perProject] of Object.entries(PER_PROJECT))
    assert.equal(connectorOf(id)?.perProject, perProject, id)
})

/** Each line of a connector's folder that holds a `.invalid` address, which marks what the template invented. */
function inventedLines(folder: string): string[] {
  const root = join(import.meta.dirname, folder)
  return readdirSync(root, { recursive: true, withFileTypes: true })
    .filter((entry) => entry.isFile())
    .map((entry) => join(entry.parentPath, entry.name))
    .sort()
    .flatMap((file) =>
      readFileSync(file, 'utf8')
        .split('\n')
        .flatMap((line, at) =>
          /\.invalid\b/.test(line) ? [`${relative(import.meta.dirname, file)}:${at + 1}`] : [],
        ),
    )
}

test('nenhum conector guarda um endereço do modelo', () => {
  assert.notDeepEqual(inventedLines('meu-sistema'), [], 'the template holds its own')
  assert.equal(connectorOf('meu-sistema'), undefined, 'the template is never in CONNECTORS')
  const written = readdirSync(import.meta.dirname, { withFileTypes: true })
    .filter((entry) => entry.isDirectory() && entry.name !== 'meu-sistema')
    .flatMap((entry) => inventedLines(entry.name))
  assert.deepEqual(
    written,
    [],
    'these lines still hold what the template invented: put what the real system has, with its page (.agents/skills/conexus-connector/references/add.md)',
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
