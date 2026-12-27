import assert from 'node:assert/strict'
import { mkdtemp, readFile, rm, stat } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { after, before, test } from 'node:test'
import type { ReadAnswer } from '@conexus/contracts'
import { CompanyId } from '@conexus/contracts'
import type { DatasetFile } from './dataset.ts'
import { parseDatasetFile } from './dataset.ts'
import { checkGoldOnLake, GoldCheckFailed, GoldCheckReceipt, writeReceipt } from './gold-check.ts'
import type { LakePort } from './lake.ts'
import { HubRefused, hubLake, LakeAnswerInvalid } from './lake.ts'

const DIGEST = 'a'.repeat(64)

function item(n: number, gold: unknown, sql: string | null, lake = 'g1-clean') {
  return {
    externalId: `g1.purchasing.late_lines.${String(n).padStart(4, '0')}`,
    input: `question ${n}`,
    groundTruth: { gold, referenceSql: sql, expectedPath: [], traps: [] },
    metadata: {
      source: 'g1',
      template: 'late_lines',
      band: 'single_metric',
      domain: 'purchasing',
      projection: 'clean',
      vocabulary: 'plain',
      seed: 1,
      heldOut: false,
      lake,
    },
  }
}

function dataset(items: unknown[]): DatasetFile {
  return parseDatasetFile({
    name: 'g1',
    version: 'v1',
    generator: { commit: 'abc', seed: 1 },
    items,
  })
}

function rows(...cells: string[][]): ReadAnswer {
  return {
    kind: 'ROWS',
    columns: [],
    rows: cells,
    more: false,
    copiedAt: null,
  }
}

/** A lake that answers each query from a table of answers, in order, and remembers what it was asked. */
function lakeOf(answers: Record<string, ReadAnswer[]>): LakePort & { asked: string[] } {
  const asked: string[] = []
  return {
    asked,
    async describe() {
      return { kind: 'CATALOG_UNAVAILABLE' }
    },
    async read(request) {
      asked.push(request.sql)
      const next = answers[request.sql]?.shift()
      assert.ok(next, `no answer for ${request.sql}`)
      return next
    },
  }
}

function now() {
  return new Date('2026-12-12T00:00:00.000Z')
}
async function noWait() {
  return undefined
}

let root = ''
before(async () => {
  root = await mkdtemp(join(tmpdir(), 'evals-gold-'))
})
after(async () => {
  await rm(root, { recursive: true, force: true })
})

test('o SQL de referência no lago dá o gabarito: o recibo traz o digest e nenhuma diferença', async () => {
  const file = dataset([
    item(1, { kind: 'count', value: 7 }, 'q1'),
    item(2, { kind: 'value', value: 100, unit: 'BRL', tolerance: 0.01 }, 'q2'),
    item(3, { kind: 'list', items: ['b', 'a'], ordered: false }, 'q3'),
    item(4, { kind: 'month', value: '2026-03' }, 'q4'),
    item(5, { kind: 'refusal', reason: 'out_of_role' }, null),
  ])
  const lake = lakeOf({
    q1: [rows(['7'])],
    q2: [rows(['100.5'])],
    q3: [rows(['a'], ['b'])],
    q4: [rows(['2026-03-01'])],
  })
  const receipt = await checkGoldOnLake(file, DIGEST, lake, {
    lakeName: 'g1-clean',
    now,
    wait: noWait,
  })
  assert.equal(receipt.items, 4)
  assert.deepEqual(receipt.mismatches, [])
  assert.equal(receipt.datasetDigest, DIGEST)
  const path = join(root, 'ok.json')
  await writeReceipt(path, receipt)
  assert.deepEqual(GoldCheckReceipt.parse(JSON.parse(await readFile(path, 'utf8'))), receipt)
})

test('uma diferença nomeia o item e não deixa recibo', async () => {
  const file = dataset([
    item(1, { kind: 'count', value: 7 }, 'q1'),
    item(2, { kind: 'count', value: 3 }, 'q2'),
  ])
  const lake = lakeOf({ q1: [rows(['7'])], q2: [rows(['4'])] })
  const receipt = await checkGoldOnLake(file, DIGEST, lake, {
    lakeName: 'g1-clean',
    now,
    wait: noWait,
  })
  assert.deepEqual(
    receipt.mismatches.map((m) => m.externalId),
    ['g1.purchasing.late_lines.0002'],
  )
  const path = join(root, 'bad.json')
  await assert.rejects(writeReceipt(path, receipt), (error) => {
    assert.ok(error instanceof GoldCheckFailed)
    assert.equal(error.code, 'GOLD_MISMATCH_ON_LAKE')
    assert.equal(error.externalId, 'g1.purchasing.late_lines.0002')
    return true
  })
  await assert.rejects(stat(path))
})

test('um valor fora da tolerância difere', async () => {
  const file = dataset([item(1, { kind: 'value', value: 100, unit: 'BRL', tolerance: 0.01 }, 'q1')])
  const receipt = await checkGoldOnLake(file, DIGEST, lakeOf({ q1: [rows(['102'])] }), {
    lakeName: 'g1-clean',
    now,
    wait: noWait,
  })
  assert.equal(receipt.mismatches.length, 1)
})

test('BUSY espera o tempo dito e repete; DEADLINE três vezes seguidas para no item', async () => {
  const waited: number[] = []
  async function wait(ms: number) {
    waited.push(ms)
  }
  const busy = lakeOf({ q1: [{ kind: 'BUSY', waitMs: 1500 }, rows(['7'])] })
  const receipt = await checkGoldOnLake(
    dataset([item(1, { kind: 'count', value: 7 }, 'q1')]),
    DIGEST,
    busy,
    { lakeName: 'g1-clean', now, wait },
  )
  assert.deepEqual(waited, [1500])
  assert.equal(receipt.mismatches.length, 0)
  const slow = lakeOf({ q1: [{ kind: 'DEADLINE' }, { kind: 'DEADLINE' }, { kind: 'DEADLINE' }] })
  await assert.rejects(
    checkGoldOnLake(dataset([item(1, { kind: 'count', value: 7 }, 'q1')]), DIGEST, slow, {
      lakeName: 'g1-clean',
      now,
      wait,
    }),
    (error) =>
      error instanceof GoldCheckFailed &&
      error.code === 'DEADLINE_REPEATED' &&
      error.externalId === 'g1.purchasing.late_lines.0001',
  )
})

test('um lago que não está pronto para a conferência antes de ler o resto', async () => {
  const lake = lakeOf({ q1: [{ kind: 'LAKE_NOT_READY' }] })
  await assert.rejects(
    checkGoldOnLake(
      dataset([
        item(1, { kind: 'count', value: 7 }, 'q1'),
        item(2, { kind: 'count', value: 1 }, 'q2'),
      ]),
      DIGEST,
      lake,
      { lakeName: 'g1-clean', now, wait: noWait },
    ),
    (error) => error instanceof GoldCheckFailed && error.code === 'LAKE_NOT_READY',
  )
  assert.deepEqual(lake.asked, ['q1'])
})

test('só os itens do lago nomeado são conferidos nele', async () => {
  const file = dataset([
    item(1, { kind: 'count', value: 7 }, 'q1', 'g1-clean'),
    item(2, { kind: 'count', value: 1 }, 'q2', 'g1-coded'),
  ])
  const lake = lakeOf({ q1: [rows(['7'])] })
  const receipt = await checkGoldOnLake(file, DIGEST, lake, {
    lakeName: 'g1-clean',
    now,
    wait: noWait,
  })
  assert.equal(receipt.items, 1)
})

test('uma resposta do Hub fora do esquema é LAKE_ANSWER_INVALID', async () => {
  const lake = hubLake({
    origin: 'https://hub.example',
    companyId: CompanyId.parse('a'.repeat(32)),
    cookie: 'session=x',
    send: async () => Response.json({ kind: 'NOT_A_KIND' }),
  })
  await assert.rejects(
    lake.read({ kind: 'QUERY', sql: 'select 1' }),
    (error) => error instanceof LakeAnswerInvalid,
  )
})

test('um status do Hub que não é 200 é HUB_REFUSED, e a chamada leva prazo', async () => {
  let signal: AbortSignal | null | undefined
  const lake = hubLake({
    origin: 'https://hub.example',
    companyId: CompanyId.parse('a'.repeat(32)),
    cookie: 'session=x',
    send: async (_url, init) => {
      signal = init?.signal
      return new Response('{}', { status: 429 })
    },
  })
  await assert.rejects(
    lake.read({ kind: 'QUERY', sql: 'select 1' }),
    (error) => error instanceof HubRefused && error.status === 429,
  )
  assert.ok(signal)
})

test('o espaço entre leituras respeita o limite por minuto', async () => {
  const waited: number[] = []
  async function wait(ms: number) {
    waited.push(ms)
  }
  const file = dataset([
    item(1, { kind: 'count', value: 1 }, 'q1'),
    item(2, { kind: 'count', value: 1 }, 'q2'),
    item(3, { kind: 'count', value: 1 }, 'q3'),
  ])
  const lake = lakeOf({ q1: [rows(['1'])], q2: [rows(['1'])], q3: [rows(['1'])] })
  await checkGoldOnLake(file, DIGEST, lake, { lakeName: 'g1-clean', now, wait, paceMs: 2200 })
  assert.deepEqual(waited, [2200, 2200])
})

test('um mês diferente do gabarito difere', async () => {
  const file = dataset([item(1, { kind: 'month', value: '2026-03' }, 'q1')])
  const receipt = await checkGoldOnLake(file, DIGEST, lakeOf({ q1: [rows(['2026-04-01'])] }), {
    lakeName: 'g1-clean',
    now,
    wait: noWait,
  })
  assert.equal(receipt.mismatches.length, 1)
})
