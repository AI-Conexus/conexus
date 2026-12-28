import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import { after, mock, test } from 'node:test'
import { setTimeout as delay } from 'node:timers/promises'
import { CompanyId, LabComparisonId, LabDraft, PersonId } from '@conexus/contracts'
import { Dataset } from '@mastra/core/datasets'
import { createTestDatabase, silent } from '../../../../testing/test-database.ts'
import {
  createComparisons,
  createDecide,
  createLabMastra,
  labQuestions,
  readComparison,
  seedQuestions,
} from '../index.ts'
import type { Behaviour } from './test-comparisons.ts'
import { figures, items, judgeRecord, lakeData, standInModels } from './test-comparisons.ts'

// Mastra prints a failing model call with `console.error`; some tests make the model fail on purpose.
const failed = mock.method(console, 'error', () => undefined)
after(() => {
  failed.mock.restore()
})

async function labOn(t: TestContext, behaviour: Behaviour = {}, extra: object = {}) {
  const database = await createTestDatabase(t)
  const mastra = createLabMastra(database.mastraPool, silent)
  await seedQuestions(mastra)
  const standIn = standInModels(behaviour)
  const deps = {
    mastra,
    models: standIn.models,
    data: () => lakeData(),
    lab: { companyId: CompanyId.parse('c'.repeat(32)), personId: PersonId.parse('p'.repeat(32)) },
    version: '1.0.0',
    judgeRecord,
    log: silent,
    ...extra,
  }
  const comparisons = createComparisons(deps)
  const decide = createDecide(mastra, comparisons, silent)
  const asked = {
    datasetId: (await labQuestions()).id,
    draft: LabDraft.parse({ instructions: 'DRAFT: answer the question.' }),
  }
  return { mastra, deps, comparisons, decide, asked, calls: standIn.calls }
}

async function ended(
  on: { mastra: Parameters<typeof readComparison>[0] },
  comparisons: ReturnType<typeof createComparisons>,
  id: Parameters<typeof readComparison>[2],
) {
  for (let tries = 0; tries < 600; tries += 1) {
    const state = await readComparison(on.mastra, comparisons, id)
    if (state.state !== 'running') return state
    // biome-ignore lint/plugin: the job has no event to await, and a shorter poll drains the database pool
    await new Promise((done) => setTimeout(done, 1_000))
  }
  throw new Error('the comparison did not end')
}

const KEY = '0b6c1a52-7c1f-4a7e-9a55-000000000001'
const OTHER = '0b6c1a52-7c1f-4a7e-9a55-000000000002'

function refusedWith(code: string) {
  return (error: unknown) => Object(error).code === code
}

test('an estimate calls no model and says its price is not measured yet', async (t) => {
  const on = await labOn(t)
  const estimate = await on.comparisons.estimate(on.asked)
  assert.equal(estimate.questions, 35)
  assert.equal(estimate.measured, false)
  assert.equal(estimate.maximumUsd, 15)
  assert.ok(estimate.expectedUsd >= 7 && estimate.expectedUsd < 15, String(estimate.expectedUsd))
  assert.deepEqual(on.calls, { agent: 0, judge: 0 })
})

test('a maximum under the estimate, no company and an uncalibrated judge refuse before any model call', async (t) => {
  const on = await labOn(t)
  await assert.rejects(on.comparisons.start(KEY, on.asked, 1), refusedWith('LAB_MAXIMUM_TOO_LOW'))
  const bare = createComparisons({ ...on.deps, lab: undefined })
  await assert.rejects(bare.estimate(on.asked), refusedWith('LAB_NOT_CONFIGURED'))
  await assert.rejects(bare.start(KEY, on.asked, 15), refusedWith('LAB_NOT_CONFIGURED'))
  const uncalibrated = createComparisons({
    ...on.deps,
    judgeRecord: async () => ({ ...(await judgeRecord()), record: null }),
  })
  await assert.rejects(uncalibrated.estimate(on.asked), refusedWith('LAB_JUDGE_NOT_CALIBRATED'))
  await assert.rejects(
    uncalibrated.start(KEY, on.asked, 15),
    refusedWith('LAB_JUDGE_NOT_CALIBRATED'),
  )
  assert.deepEqual(on.calls, { agent: 0, judge: 0 })
  await assert.rejects(
    readComparison(on.mastra, on.comparisons, LabComparisonId.parse(KEY)),
    refusedWith('NOT_FOUND'),
  )
})

test('an answer key the data does not hold fails the comparison before any model call', async (t) => {
  const on = await labOn(t, {}, { data: () => lakeData({ wrongGold: true }) })
  const id = await on.comparisons.start(KEY, on.asked, 15)
  assert.deepEqual(await ended(on, on.comparisons, id), { state: 'failed', code: 'GOLD_MISMATCH' })
  assert.deepEqual(on.calls, { agent: 0, judge: 0 })
})

test('a finished comparison says who was right, each price, the wrong ones and whether it is luck', async (t) => {
  const on = await labOn(t, {
    wrong: (version, index) => version === 'current' && figures.slice(0, 10).includes(index),
  })
  const id = await on.comparisons.start(KEY, on.asked, 15)
  const done = await ended(on, on.comparisons, id)
  assert.equal(done.state, 'finished')
  if (done.state !== 'finished') return
  assert.equal(done.candidate.correct - done.baseline.correct, 10)
  assert.equal(done.pair.verdict, 'distinguished')
  assert.equal(done.baseline.wrong.length, 10)
  assert.ok(done.baseline.wrong[0]?.traceId)
  assert.ok((done.baseline.costUsd ?? 0) > 0)
  assert.equal(done.decision, null)
  // The three lines: numbers, analyses and the total.
  assert.deepEqual(done.candidate.numbers, { correct: 20, answered: 20 })
  assert.deepEqual(done.candidate.analyses, { correct: 15, answered: 15 })
  assert.deepEqual([done.candidate.correct, done.candidate.answered], [35, 35])
  assert.deepEqual(done.baseline.numbers, { correct: 10, answered: 20 })
  // What the history tiles read per finished comparison, from the list the screen reads.
  const dataset = await on.mastra.datasets.get({ id: on.asked.datasetId })
  const { experiments } = await dataset.listExperiments({ comparisonId: id })
  const stored = Object(experiments.find((each) => each.id.endsWith('.current'))?.metadata)
  const { arms } = stored.outcome.report
  assert.deepEqual(
    arms.map((arm: Record<string, unknown>) => [arm.arm, arm.answered, arm.correct]).sort(),
    [
      ['current', 35, 25],
      ['draft', 35, 35],
    ],
  )
  assert.ok(arms.every((arm: Record<string, unknown>) => Number(arm.costUsd) > 0))
  const listed = await on.mastra.datasets.get({ id: on.asked.datasetId })
  assert.deepEqual(Object((await listed.getDetails()).metadata).title, {
    'pt-BR': 'Compras, vendas e estoque',
    en: 'Purchases, sales and stock',
  })
  // A second estimate takes the price this one measured.
  assert.equal((await on.comparisons.estimate(on.asked)).measured, true)
})

test('a small difference may be luck', async (t) => {
  const on = await labOn(t, {
    wrong: (version, index) => version === 'current' && figures.slice(0, 2).includes(index),
  })
  const done = await ended(on, on.comparisons, await on.comparisons.start(KEY, on.asked, 15))
  // A comparison that ended any other way shows how.
  const outcome = done.state === 'finished' ? done.pair.verdict : JSON.stringify(done)
  assert.equal(outcome, 'not_distinguished')
})

test('provider errors over 5% in one version give no verdict; at 5% the pairs both answered decide', async (t) => {
  const many = await labOn(t, { down: (version, index) => version === 'draft' && index < 2 })
  const invalid = await ended(
    many,
    many.comparisons,
    await many.comparisons.start(KEY, many.asked, 15),
  )
  assert.deepEqual(invalid, { state: 'invalid', providerErrors: 2, questions: 35 })
  const few = await labOn(t, { down: (version, index) => version === 'draft' && index < 1 })
  const done = await ended(few, few.comparisons, await few.comparisons.start(KEY, few.asked, 15))
  assert.equal(done.state, 'finished')
  if (done.state !== 'finished') return
  assert.equal(done.candidate.providerErrors, 1)
  assert.equal(done.pair.pairs, 34)
})

test('a comparison that reaches the maximum stops with no verdict', async (t) => {
  const on = await labOn(t, { inputTokens: 1_000_000 })
  const done = await ended(on, on.comparisons, await on.comparisons.start(KEY, on.asked, 15))
  assert.equal(done.state === 'stopped' && done.why, 'maximum')
  assert.ok(done.state === 'stopped' && done.answered > 0 && done.answered < done.total)
  assert.ok(done.state === 'stopped' && done.scored.length === done.answered)
  assert.ok(done.state === 'stopped' && (done.costUsd ?? 0) > 0)
})

test('one key twice, and twice at once, makes one comparison; another waits its turn; a restart interrupts it', async (t) => {
  const release = Promise.withResolvers<void>()
  const on = await labOn(t, { hold: release.promise })
  const [first, again] = await Promise.all([
    on.comparisons.start(KEY, on.asked, 15),
    on.comparisons.start(KEY, on.asked, 15),
  ])
  assert.equal(first, again)
  assert.equal(await on.comparisons.start(KEY, on.asked, 15), first)
  await assert.rejects(on.comparisons.start(KEY, on.asked, 14), refusedWith('IDEMPOTENCY_CONFLICT'))
  await assert.rejects(
    on.comparisons.start(OTHER, on.asked, 15),
    refusedWith('LAB_ALREADY_RUNNING'),
  )
  const running = await readComparison(on.mastra, on.comparisons, first)
  assert.equal(running.state, 'running')

  for (let tries = 0; tries < 100; tries += 1) {
    const dataset = await on.mastra.datasets.get({ id: on.asked.datasetId })
    const { experiments } = await dataset.listExperiments({ comparisonId: first })
    if (experiments.length === 2) break
    await new Promise((done) => setTimeout(done, 100))
  }
  const restarted = createComparisons(on.deps)
  const interrupted = await readComparison(on.mastra, restarted, first)
  assert.equal(interrupted.state === 'stopped' && interrupted.why, 'interrupted')
  assert.equal(await restarted.start(KEY, on.asked, 15), first)

  release.resolve()
  assert.equal((await ended(on, on.comparisons, first)).state, 'finished')
})

test('a model no account serves refuses before any call', async (t) => {
  const on = await labOn(
    t,
    {},
    {
      models: async () => {
        throw Object.assign(new Error('no account'), { code: 'LAB_NO_MODEL_ACCOUNT' })
      },
    },
  )
  await assert.rejects(on.comparisons.estimate(on.asked), refusedWith('LAB_NO_MODEL_ACCOUNT'))
})

const FOLLOW = { kind: 'follow', reason: 'Acertou mais.', by: 'Ana' } as const
const DISCARD = { kind: 'discard', reason: 'Mudei de ideia.', by: 'Ana' } as const

test('a finished comparison takes one decision, the first stays, and a follow keeps the draft', async (t) => {
  const release = Promise.withResolvers<void>()
  const on = await labOn(t, { hold: release.promise })
  const id = await on.comparisons.start(KEY, on.asked, 15)
  await assert.rejects(on.decide(id, FOLLOW), refusedWith('LAB_NOT_FINISHED'))
  release.resolve()
  assert.equal((await ended(on, on.comparisons, id)).state, 'finished')

  // A slow write, so the second decision is made while the first is not yet stored.
  const write = Dataset.prototype.updateExperiment
  t.mock.method(
    Dataset.prototype,
    'updateExperiment',
    async function (this: Dataset, input: Parameters<typeof write>[0]) {
      await delay(500)
      return write.call(this, input)
    },
  )
  const [first, second] = await Promise.allSettled([on.decide(id, FOLLOW), on.decide(id, DISCARD)])
  assert.equal(first.status, 'fulfilled')
  assert.equal(second.status === 'rejected' && second.reason.code, 'LAB_ALREADY_DECIDED')
  await assert.rejects(on.decide(id, DISCARD), refusedWith('LAB_ALREADY_DECIDED'))

  const restarted = createComparisons(on.deps)
  const decideAfter = createDecide(on.mastra, restarted, silent)
  await assert.rejects(decideAfter(id, DISCARD), refusedWith('LAB_ALREADY_DECIDED'))
  const read = await readComparison(on.mastra, restarted, id)
  assert.equal(read.state, 'finished')
  if (read.state !== 'finished') return
  const { at, ...decision } = read.decision ?? { at: '' }
  assert.deepEqual(decision, { ...FOLLOW, draft: on.asked.draft })
  assert.ok(Date.parse(at) > 0)
})

test('a comparison nobody started takes no decision', async (t) => {
  const on = await labOn(t)
  await assert.rejects(on.decide(LabComparisonId.parse(OTHER), FOLLOW), refusedWith('NOT_FOUND'))
})

test('a running comparison says what each answered question got, its price and the one in progress; a restart keeps them', async (t) => {
  const release = Promise.withResolvers<void>()
  const [wrong = 0] = figures
  // Both versions answer up to the question after the wrong one, then the next call waits.
  const answered = 2 * (wrong + 2)
  const on = await labOn(t, {
    wrong: (version, index) => version === 'current' && index === wrong,
    down: (version, index) => version === 'draft' && index === wrong,
    hold: release.promise,
    // The provider's failure is asked twice more before it is stored.
    holdFrom: answered + 3,
  })
  const id = await on.comparisons.start(KEY, on.asked, 15)
  let running = await readComparison(on.mastra, on.comparisons, id)
  for (let tries = 0; tries < 300; tries += 1) {
    if (running.state === 'running' && running.scored.length === answered) break
    // biome-ignore lint/plugin: the job has no event to await
    await new Promise((done) => setTimeout(done, 200))
    running = await readComparison(on.mastra, on.comparisons, id)
  }
  assert.equal(running.state, 'running')
  if (running.state !== 'running') return
  assert.equal(running.answered, answered)
  assert.equal(running.asking, items[wrong + 2]?.externalId)
  assert.ok((running.costUsd ?? 0) > 0)
  const { scored } = running
  function got(index: number) {
    const own = scored.filter((each) => each.itemId === items[index]?.externalId)
    return Object.fromEntries(own.map((each) => [each.version, each.outcome]))
  }
  assert.deepEqual(got(wrong), { current: 'wrong', draft: 'error' })
  assert.deepEqual(got(wrong + 1), { current: 'right', draft: 'right' })

  const stopped = await readComparison(on.mastra, createComparisons(on.deps), id)
  assert.equal(stopped.state, 'stopped')
  if (stopped.state !== 'stopped') return
  assert.deepEqual(stopped.scored, running.scored)
  assert.equal(stopped.costUsd, running.costUsd)
  release.resolve()
  await ended(on, on.comparisons, id)
})
