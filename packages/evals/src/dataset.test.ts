import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import { QUERY_SQL_MAX } from '@conexus/contracts'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import {
  DATASET_SCHEMA_FILE,
  DatasetFile,
  DatasetItemInvalid,
  datasetJsonSchema,
  mastraDatasetName,
  parseDatasetFile,
  readDatasetFile,
  syncDataset,
} from './dataset.ts'

function item(n: number, gold: unknown = { kind: 'count', value: n }) {
  return {
    externalId: `g1.purchasing.late_lines.${String(n).padStart(4, '0')}`,
    input: `How many lines are late, case ${n}?`,
    groundTruth: {
      gold,
      referenceSql: 'SELECT count(*) FROM po_line',
      expectedPath: ['filter cancelled lines before aggregating'],
      traps: [{ id: 'fan_out', description: 'joined orders and receipts', naiveValue: n + 1 }],
    },
    metadata: {
      source: 'g1',
      template: 'late_lines',
      band: 'single_metric',
      domain: 'purchasing',
      projection: 'clean',
      vocabulary: 'plain',
      seed: 7,
      heldOut: false,
      lake: 'g1-clean',
    },
  }
}

function file(items: unknown[]) {
  return { name: 'g1', version: 'v1', generator: { commit: 'abc1234', seed: 7 }, items }
}

let root = ''
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'evals-dataset-'))
})
after(async () => {
  await rm(root, { recursive: true, force: true })
})

function mastra() {
  return new Mastra({ storage: new InMemoryStore() })
}

test('sincronizar duas vezes não duplica', async () => {
  const instance = mastra()
  const parsed = parseDatasetFile(file([item(1), item(2), item(3)]))
  const first = await syncDataset(instance, parsed)
  assert.equal(first.added, 3)
  assert.equal(first.unchanged, 0)
  const second = await syncDataset(instance, parsed)
  assert.equal(second.added, 0)
  assert.equal(second.unchanged, 3)
  assert.equal(second.datasetId, first.datasetId)
  assert.equal(second.version, first.version)
  const dataset = await instance.datasets.get({ id: first.datasetId })
  const { versions } = await dataset.listVersions()
  assert.equal(versions.length, 1)
})

test('um item novo sobe a versão uma vez', async () => {
  const instance = mastra()
  const first = await syncDataset(instance, parseDatasetFile(file([item(1)])))
  const next = await syncDataset(instance, parseDatasetFile(file([item(1), item(2)])))
  assert.equal(next.added, 1)
  assert.equal(next.unchanged, 1)
  assert.ok(next.version > first.version)
})

test('item inválido não entra', () => {
  const bad = file([item(1), item(2), item(3), item(4, { kind: 'pct', value: 1 })])
  assert.throws(
    () => parseDatasetFile(bad),
    (error) => {
      assert.ok(error instanceof DatasetItemInvalid)
      assert.equal(error.code, 'DATASET_ITEM_INVALID')
      assert.deepEqual(error.path, ['items', 3, 'groundTruth', 'gold', 'kind'])
      return true
    },
  )
})

test('tolerância acima de 5% e id fora do formato são recusados com o caminho', () => {
  const loose = item(1, { kind: 'value', value: 3, unit: 'BRL', tolerance: 0.06 })
  assert.throws(
    () => parseDatasetFile(file([loose])),
    (error) => {
      assert.ok(error instanceof DatasetItemInvalid)
      assert.deepEqual(error.path, ['items', 0, 'groundTruth', 'gold', 'tolerance'])
      return true
    },
  )
  const badId = { ...item(1), externalId: 'Q-1' }
  assert.throws(
    () => parseDatasetFile(file([badId])),
    (error) => {
      assert.ok(error instanceof DatasetItemInvalid)
      assert.deepEqual(error.path, ['items', 0, 'externalId'])
      return true
    },
  )
})

test('readDatasetFile lê os bytes e dá o digest SHA-256 deles', async () => {
  const path = join(root, 'dataset.json')
  await writeFile(path, JSON.stringify(file([item(1)])))
  const { file: read, digest } = await readDatasetFile(path)
  assert.equal(read.items.length, 1)
  assert.match(digest, /^[0-9a-f]{64}$/)
  await writeFile(path, JSON.stringify(file([item(1), item(2)])))
  assert.notEqual((await readDatasetFile(path)).digest, digest)
})

test('o JSON Schema guardado é o que o Zod gera hoje', async () => {
  const stored: unknown = JSON.parse(await readFile(DATASET_SCHEMA_FILE, 'utf8'))
  assert.deepEqual(stored, datasetJsonSchema())
})

test('o Zod recusa um arquivo sem itens e aceita um com itens', () => {
  assert.equal(DatasetFile.safeParse(file([item(1)])).success, true)
  assert.equal(DatasetFile.safeParse(file([])).success, false)
})

test('um G1 regenerado, com o mesmo id e outro gabarito, sincroniza em outro dataset', async () => {
  const instance = mastra()
  const first = await syncDataset(instance, parseDatasetFile(file([item(1), item(2)])))
  const regenerated = parseDatasetFile({
    ...file([item(1, { kind: 'count', value: 99 }), item(2)]),
    generator: { commit: 'def5678', seed: 7 },
  })
  const second = await syncDataset(instance, regenerated)
  assert.notEqual(second.datasetId, first.datasetId)
  assert.equal(second.added, 2)
  assert.equal(
    mastraDatasetName(regenerated) === mastraDatasetName(parseDatasetFile(file([item(1)]))),
    false,
  )
})

test('o dataset do Mastra recusa um item fora da união, venha de onde vier', async () => {
  const instance = mastra()
  const { datasetId } = await syncDataset(instance, parseDatasetFile(file([item(1)])))
  const dataset = await instance.datasets.get({ id: datasetId })
  const bad = item(2, { kind: 'pct', value: 1 })
  await assert.rejects(
    dataset.addItem({ externalId: bad.externalId, input: bad.input, groundTruth: bad.groundTruth }),
  )
  const held = await dataset.listItems({ page: 0, perPage: 100 })
  assert.equal(Array.isArray(held) ? held.length : held.items.length, 1)
})

test('a data do "hoje" do item é uma data ISO, e uma data solta é recusada', () => {
  const withDate = { ...item(1), metadata: { ...item(1).metadata, asOf: '2026-03-31' } }
  assert.equal(parseDatasetFile(file([withDate])).items[0]?.metadata.asOf, '2026-03-31')
  const loose = { ...item(1), metadata: { ...item(1).metadata, asOf: 'ontem' } }
  assert.throws(() => parseDatasetFile(file([loose])), DatasetItemInvalid)
})

function analysisGold() {
  return {
    kind: 'analysis',
    numbers: [
      {
        anyOf: [
          { value: 23.9, tolerance: 0.04 },
          { value: 292249, tolerance: 0.02 },
        ],
        referenceSql: 'SELECT 23.9',
      },
    ],
    rubric: [
      { description: 'Says three lamps ran out of stock.', required: true },
      { description: 'Proposes to chase the supplier.', required: false },
    ],
  }
}

function analysisItem(gold: unknown) {
  const base = item(1, gold)
  return {
    ...base,
    groundTruth: { ...base.groundTruth, referenceSql: null, traps: [] },
    metadata: { ...base.metadata, band: 'analysis' },
  }
}

test('an analysis question holds its numbers and its rubric', () => {
  const parsed = parseDatasetFile(file([analysisItem(analysisGold())]))
  assert.deepEqual(parsed.items[0]?.groundTruth.gold, analysisGold())
  assert.equal(parsed.items[0]?.metadata.band, 'analysis')
})

test('an analysis question without a number, a criterion or a reference SQL is refused', () => {
  const gold = analysisGold()
  const [number] = gold.numbers
  for (const broken of [
    { ...gold, numbers: [] },
    { ...gold, rubric: [] },
    { ...gold, numbers: [{ ...number, anyOf: [] }] },
    { ...gold, numbers: [{ ...number, referenceSql: '' }] },
    { ...gold, rubric: ['Says three lamps ran out of stock.'] },
    { ...gold, rubric: [{ description: 'Proposes to chase the supplier.', required: false }] },
  ]) {
    assert.throws(() => parseDatasetFile(file([analysisItem(broken)])), DatasetItemInvalid)
  }
})

test('every reference SQL of the set the Lab asks fits the query the Hub accepts', async () => {
  const { file } = await readDatasetFile(
    new URL('../fixtures/lab-pt.dataset.json', import.meta.url),
  )
  const queries = file.items.flatMap(({ groundTruth: { gold, referenceSql } }) => [
    ...(referenceSql === null ? [] : [referenceSql]),
    ...(gold.kind === 'analysis' ? gold.numbers.map((number) => number.referenceSql) : []),
  ])
  assert.ok(queries.length > file.items.length)
  assert.deepEqual(
    queries.filter((sql) => sql.length > QUERY_SQL_MAX),
    [],
  )
})
