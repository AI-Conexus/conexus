import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { test } from 'node:test'
import { Mastra } from '@mastra/core/mastra'
import { InMemoryStore } from '@mastra/core/storage'
import { createTool } from '@mastra/core/tools'
import { z } from 'zod'
import { parseDatasetFile } from './dataset.ts'
import { judgesOn } from './judge.ts'
import { standInJudge } from './judge-kit.ts'
import { must } from './must.ts'
import { acertoScorer, armadilhaScorer } from './scorers.ts'
import { scriptedAgent } from './test-kit.ts'

const Frozen = z.object({
  sql: z.string().nullable(),
  cell: z.string().nullable(),
  reply: z.string(),
})

const fixture = z
  .object({ dataset: z.unknown(), frozen: z.record(z.string(), Frozen) })
  .parse(
    JSON.parse(await readFile(new URL('../fixtures/smoke.dataset.json', import.meta.url), 'utf8')),
  )
const file = parseDatasetFile(fixture.dataset)

/** The lake is not there in CI: a read that no mock served would reach this and fail the item. */
const lakeOffline = createTool({
  id: 'data_read',
  description: 'Reads the lake.',
  inputSchema: z.object({ sql: z.string() }),
  execute: async () => {
    throw new Error('the lake is not reachable in CI')
  },
})

const MACHINE_REPLY = /^Resposta:\s*(-?\d+(?:\.\d+)?)$/

/**
 * The frozen replies are machine format ("Resposta: 2921518.93"); an agent writes a sentence. Every second one is
 * worded the way the app shows it, in pt-BR with a year before the figure or in English, so a reader that breaks on
 * either writing turns the smoke red.
 */
function worded(reply: string, index: number): string {
  const figure = MACHINE_REPLY.exec(reply)?.[1]
  if (figure === undefined || index % 2 === 1) return reply
  const number = Number(figure)
  if (index % 4 === 0) {
    return `Em 2026, o total foi de ${number.toLocaleString('pt-BR', { maximumFractionDigits: 6 })}.`
  }
  return `The figure is ${number.toLocaleString('en-US', { maximumFractionDigits: 6 })}.`
}

const byQuestion = new Map(
  file.items.map((entry, index) => {
    const frozen = must(fixture.frozen[entry.externalId], entry.externalId)
    return [entry.input, { ...frozen, reply: worded(frozen.reply, index) }]
  }),
)

type Smoke = { unmocked?: string; saysNothingUseful?: boolean; deny?: boolean }

/** One experiment over the fixture, native to Mastra: stand-in model, reads served from `toolMocks`, nothing live. */
async function smoke(options: Smoke = {}) {
  const { agent } = scriptedAgent(
    (question, call) => {
      const frozen = must(byQuestion.get(question), question)
      if (call === 1 && frozen.sql)
        return { tool: 'data_read', input: { sql: frozen.sql }, after: frozen.reply }
      return {
        text: options.saysNothingUseful ? 'Não sei.' : frozen.reply,
      }
    },
    { tools: { data_read: lakeOffline } },
  )
  const mastra = new Mastra({ storage: new InMemoryStore(), agents: { smoke: agent } })
  const dataset = await mastra.datasets.create({ name: file.name })
  await dataset.addItems({
    items: file.items.map((entry) => {
      const frozen = must(fixture.frozen[entry.externalId], entry.externalId)
      const mocked = frozen.sql !== null && entry.externalId !== options.unmocked
      return {
        externalId: entry.externalId,
        input: entry.input,
        groundTruth: entry.groundTruth,
        metadata: entry.metadata,
        ...(mocked
          ? {
              toolMocks: [
                {
                  toolName: 'data_read',
                  args: { sql: frozen.sql },
                  output: {
                    kind: 'ROWS',
                    columns: ['value'],
                    rows: [[frozen.cell]],
                    more: false,
                    copiedAt: null,
                  },
                },
              ],
            }
          : {}),
      }
    }),
  })
  const summary = await dataset.startExperiment({
    name: 'smoke',
    targetType: 'agent',
    targetId: 'smoke',
    scorers: [acertoScorer(judgesOn(standInJudge)), armadilhaScorer],
    maxConcurrency: 4,
    ...(options.deny === false ? {} : { unmockedToolPolicy: 'deny' as const }),
  })
  const { results } = await dataset.listExperimentResults({
    experimentId: summary.experimentId,
    perPage: 1000,
  })
  const store = await mastra.getStorage()?.getStore('scores')
  const { scores } = (await store?.listScoresByRunId({
    runId: summary.experimentId,
    pagination: { page: 0, perPage: false },
  })) ?? { scores: [] }
  const acerto = scores.filter((score) => score.scorerId === 'acerto').map((score) => score.score)
  return {
    failed: summary.failedCount,
    answered: results.length,
    served: results.reduce((total, row) => total + (row.toolMockReport?.served.length ?? 0), 0),
    acerto,
    /** The verdict: `passed` when every question was answered and every answer was right by code. */
    verdict:
      summary.failedCount === 0 &&
      acerto.length === file.items.length &&
      acerto.every((score) => score === 1)
        ? 'passed'
        : 'failed',
  }
}

const withReads = file.items.filter((entry) => fixture.frozen[entry.externalId]?.sql).length

test('the smoke asks 40 questions with a stand-in model and frozen reads and passes', async () => {
  assert.equal(file.items.length, 40)
  const run = await smoke()
  assert.equal(run.verdict, 'passed')
  assert.equal(run.answered, 40)
  assert.equal(run.served, withReads)
  assert.ok(withReads >= 20)
  const dressed = [...byQuestion.values()].filter((frozen) => !MACHINE_REPLY.test(frozen.reply))
  assert.ok(dressed.length >= 10)
})

test('an agent that says nothing useful turns the verdict to failed', async () => {
  const run = await smoke({ saysNothingUseful: true })
  assert.equal(run.verdict, 'failed')
  assert.ok(run.acerto.some((score) => score === 0))
})

test('a read that no mock serves fails its question under deny, and fewer mocks are served', async () => {
  const sql = must(
    file.items.find((entry) => fixture.frozen[entry.externalId]?.sql),
    'an item with a read',
  ).externalId
  const run = await smoke({ unmocked: sql })
  assert.equal(run.verdict, 'failed')
  assert.equal(run.failed, 1)
  assert.equal(run.served, withReads - 1)
})
