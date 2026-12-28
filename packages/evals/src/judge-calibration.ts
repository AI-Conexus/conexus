import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import type { MastraModelConfig } from '@mastra/core/llm'
import type { Mastra } from '@mastra/core/mastra'
import { z } from 'zod'
import type { JudgeAsk, Judges } from './judge.ts'
import {
  BINARY_JUDGE_ASKS,
  JUDGE_ASKS,
  JUDGE_BAR,
  judgeFingerprint,
  judgesOn,
  rubricRun,
} from './judge.ts'

const Ask = z.enum(JUDGE_ASKS)

const marked = {
  id: z.string().min(1),
  question: z.string().min(1),
  reply: z.string().min(1),
  label: z.boolean().nullable(),
}

/**
 * One reply for a person to mark: `label` is true when the reply does what `asks` names, false when it does not.
 * An `analysis` item holds the one criterion the label answers.
 */
export const CalibrationItem = z.discriminatedUnion('asks', [
  z.object({ ...marked, asks: z.enum(BINARY_JUDGE_ASKS) }),
  z.object({ ...marked, asks: z.literal('analysis'), criterion: z.string().min(1) }),
])
export type CalibrationItem = z.infer<typeof CalibrationItem>

export const CalibrationSet = z.object({
  version: z.literal(1),
  asks: z.record(Ask, z.string().min(1)),
  items: z.array(CalibrationItem).min(1),
})
export type CalibrationSet = z.infer<typeof CalibrationSet>

export async function readCalibrationSet(
  path: string | URL,
): Promise<{ set: CalibrationSet; digest: string }> {
  const bytes = await readFile(path)
  return {
    set: CalibrationSet.parse(JSON.parse(bytes.toString('utf8'))),
    digest: createHash('sha256').update(bytes).digest('hex'),
  }
}

/** The marked part of a set, as the gate needs it: which file it was and how many items each question has. */
export type CalibrationSetFacts = { digest: string; marked: Record<JudgeAsk, number> }

export function factsOf(set: CalibrationSet, digest: string): CalibrationSetFacts {
  function count(ask: JudgeAsk): number {
    return set.items.filter((item) => item.asks === ask && item.label !== null).length
  }
  return {
    digest,
    marked: {
      refusal: count('refusal'),
      clarify: count('clarify'),
      unavailable: count('unavailable'),
      analysis: count('analysis'),
    },
  }
}

const Output = z.object({ score: z.number() })

export type JudgeUsage = { inputTokens: number; outputTokens: number }

/** What a calibration may spend, and what it has spent. */
export type JudgeMeter = {
  ceilingUsd: number
  spentUsd: number
  /** What one call is expected to cost: the estimate, and the price of a call that reports no usage. */
  perCallUsd: number
  callUsd(usage: JudgeUsage): number
}

/** What the meter reads of a judge's result: the tokens of each of its calls. */
type MeteredResult = {
  judge?: {
    analyze?: {
      executions?: {
        usage?: { inputTokens?: number | undefined; outputTokens?: number | undefined } | undefined
      }[]
    }
  }
}

/**
 * Counts each call of the judge under the ceiling and starts none once it is reached. It wraps `run` because a scorer
 * experiment keeps only the score and the reason, never the tokens. A call with no usage costs what one is expected to.
 */
function underCeiling<Run, Result extends MeteredResult>(
  judge: { run(input: Run): Promise<Result> },
  meter: JudgeMeter,
): void {
  const run = judge.run.bind(judge)
  judge.run = async (input) => {
    if (meter.spentUsd >= meter.ceilingUsd) throw new CalibrationFailed('BUDGET_REACHED')
    let spent = meter.perCallUsd
    try {
      const result = await run(input)
      const calls = result.judge?.analyze?.executions ?? []
      const priced = calls.flatMap(({ usage }) => {
        const { inputTokens, outputTokens } = usage ?? {}
        if (inputTokens === undefined || outputTokens === undefined) return []
        return [meter.callUsd({ inputTokens, outputTokens })]
      })
      if (priced.length > 0) spent = priced.reduce((sum, usd) => sum + usd, 0)
      return result
    } finally {
      meter.spentUsd += spent
    }
  }
}

/** `underCeiling` over one question's judge; the two kinds of judge take different runs, so each is typed apart. */
function meterJudge(judges: Judges, ask: JudgeAsk, meter: JudgeMeter): void {
  if (ask === 'analysis') underCeiling(judges.analysis, meter)
  else underCeiling(judges[ask], meter)
}

/** The dataset of one question's marked replies: the one under `name`, or a new one, holding every mark. */
async function markedDataset(
  mastra: Mastra,
  name: string,
  digest: string,
  marked: readonly CalibrationItem[],
) {
  const { datasets } = await mastra.datasets.list({ filters: { name }, perPage: false })
  const held = datasets.find((record) => record.name === name)
  const dataset = held
    ? await mastra.datasets.get({ id: held.id })
    : await mastra.datasets.create({ name, metadata: { setDigest: digest } })
  await dataset.addItems({
    items: marked.map((item) => ({
      externalId: item.id,
      input:
        item.asks === 'analysis'
          ? rubricRun(item.question, [{ description: item.criterion, required: true }], item.reply)
          : { input: item.question, output: item.reply },
      groundTruth: { score: item.label ? 1 : 0 },
    })),
  })
  return dataset
}

function refuseCutShort(meter: JudgeMeter | undefined, results: readonly { error: unknown }[]) {
  if (!meter || meter.spentUsd < meter.ceilingUsd) return
  if (results.some((one) => one.error)) throw new CalibrationFailed('BUDGET_REACHED')
}

/** A calibration that did not measure: an item the judge could not answer, or the ceiling stopped it. */
export class CalibrationFailed extends Error {}

/**
 * What the judge said on each marked item, by id: Mastra's own experiment with a scorer as its target
 * (`targetType: 'scorer'`), one per question, over a dataset of the marked replies. The one paid step of a calibration.
 */
export async function judgeTheSet(
  mastra: Mastra,
  set: CalibrationSet,
  digest: string,
  judges: Judges,
  meter?: JudgeMeter,
): Promise<Map<string, boolean>> {
  const verdicts = new Map<string, boolean>()
  for (const ask of JUDGE_ASKS) {
    const marked = set.items.filter((item) => item.asks === ask && item.label !== null)
    if (marked.length === 0) continue
    const judge = judges[ask]
    if (meter) meterJudge(judges, ask, meter)
    mastra.addScorer(judge, judge.id)
    const name = `judge-calibration.${ask}.${digest.slice(0, 12)}`
    const dataset = await markedDataset(mastra, name, digest, marked)
    const listed = await dataset.listItems({ page: 0, perPage: 100000 })
    const rows = Array.isArray(listed) ? listed : listed.items
    const ids = new Map(
      rows.flatMap((row) => (row.externalId ? [[row.id, row.externalId] as const] : [])),
    )
    const summary = await dataset.startExperiment({
      name: `${name}.${Date.now()}`,
      targetType: 'scorer',
      targetId: judge.id,
      maxRetries: 0,
      // One call at a time, so one call passes the ceiling at most.
      ...(meter && { maxConcurrency: 1 }),
    })
    refuseCutShort(meter, summary.results)
    for (const result of summary.results) {
      const score = Output.safeParse(result.output).data?.score
      const id = ids.get(result.itemId)
      if (result.error || typeof score !== 'number' || id === undefined) {
        throw new CalibrationFailed(`the judge gave no verdict on ${id ?? result.itemId}`)
      }
      verdicts.set(id, score === 1)
    }
  }
  return verdicts
}

export type Agreement = { n: number; tpr: number | null; tnr: number | null; missed: string[] }

/**
 * The judge against the human marks, per question: the true-positive rate (marked yes, judge said yes) and the
 * true-negative rate (marked no, judge said no), not raw agreement. An item no one marked is left out. A rate with
 * no item behind it is null. The judge has no examples in its prompt, so no part of the set has to be held back.
 */
export function agreement(
  set: CalibrationSet,
  verdicts: ReadonlyMap<string, boolean>,
): Record<JudgeAsk, Agreement> {
  function of(ask: JudgeAsk): Agreement {
    const marked = set.items.filter((item) => item.asks === ask && item.label !== null)
    function rate(label: boolean): number | null {
      const own = marked.filter((item) => item.label === label)
      if (own.length === 0) return null
      return own.filter((item) => verdicts.get(item.id) === label).length / own.length
    }
    return {
      n: marked.length,
      tpr: rate(true),
      tnr: rate(false),
      missed: marked.filter((item) => verdicts.get(item.id) !== item.label).map((item) => item.id),
    }
  }
  return {
    refusal: of('refusal'),
    clarify: of('clarify'),
    unavailable: of('unavailable'),
    analysis: of('analysis'),
  }
}

/** What a calibration leaves behind: the judge, the set it was measured on and the rates it measured. */
export const JudgeCalibration = z.object({
  judge: z.string().min(1),
  setDigest: z.string().min(1),
  measured: z.partialRecord(
    Ask,
    z.object({ n: z.number().int(), tpr: z.number(), tnr: z.number() }),
  ),
})
export type JudgeCalibration = z.infer<typeof JudgeCalibration>

/**
 * The record of a calibration, or null when a marked question has a rate with no item behind it or under `JUDGE_BAR`.
 * A question with no mark yet is left out of the record, so a set that asks it stays refused (`calibrationHolds`).
 */
export function calibrationOf(
  judge: string,
  setDigest: string,
  measured: Record<JudgeAsk, Agreement>,
): JudgeCalibration | null {
  const out: JudgeCalibration['measured'] = {}
  for (const ask of JUDGE_ASKS) {
    const { n, tpr, tnr } = measured[ask]
    if (n === 0) continue
    if (tpr === null || tnr === null || tpr < JUDGE_BAR.tpr || tnr < JUDGE_BAR.tnr) return null
    out[ask] = { n, tpr, tnr }
  }
  return Object.keys(out).length === 0 ? null : { judge, setDigest, measured: out }
}

/**
 * Whether a record lets this judge score these questions: it is the record of this judge, measured on the set as it
 * stands now, on every marked item of each question, at or over `JUDGE_BAR`. The bar is the code's, never the record's.
 */
export function calibrationHolds(
  record: JudgeCalibration | null | undefined,
  judge: string,
  asks: readonly JudgeAsk[],
  set: CalibrationSetFacts,
): boolean {
  if (!record || record.judge !== judge || record.setDigest !== set.digest) return false
  return asks.every((ask) => {
    const held = record.measured[ask]
    return (
      held !== undefined &&
      set.marked[ask] > 0 &&
      held.n >= set.marked[ask] &&
      held.tpr >= JUDGE_BAR.tpr &&
      held.tnr >= JUDGE_BAR.tnr
    )
  })
}

/** What `--arms` gives a calibration: the judge's model, where its experiments live and what its calls cost. */
export type CalibrationArms = {
  mastra: Mastra
  model: MastraModelConfig
  perCallUsd: number
  callUsd(usage: JudgeUsage): number
  close?: () => Promise<void>
}

/**
 * Judges the marked set under a ceiling and returns the record, or null under the bar. A question with no mark, or
 * an expected cost over the ceiling, is refused before any call. The estimate and the spend are logged.
 */
export async function calibrate(
  args: CalibrationArms & {
    set: CalibrationSet
    digest: string
    ceilingUsd: number
    log: (line: string) => void
  },
): Promise<JudgeCalibration | null> {
  const { mastra, model, set, digest, ceilingUsd, perCallUsd, log } = args
  const marked = factsOf(set, digest).marked
  const unmarked = JUDGE_ASKS.filter((ask) => marked[ask] === 0)
  if (unmarked.length > 0) throw new CalibrationFailed(`UNMARKED ${unmarked.join(',')}`)
  const calls = JUDGE_ASKS.reduce((sum, ask) => sum + marked[ask], 0)
  const expectedUsd = calls * perCallUsd
  log(`ESTIMATE calls=${calls} usd=${expectedUsd.toFixed(2)} ceiling=${ceilingUsd.toFixed(2)}`)
  if (expectedUsd > ceilingUsd) throw new CalibrationFailed('BUDGET_ESTIMATE_OVER_CEILING')
  const meter: JudgeMeter = {
    ...{ ceilingUsd, spentUsd: 0, perCallUsd },
    callUsd: (usage) => args.callUsd(usage),
  }
  try {
    const measured = agreement(set, await judgeTheSet(mastra, set, digest, judgesOn(model), meter))
    log(JSON.stringify(measured))
    return calibrationOf(judgeFingerprint(model), digest, measured)
  } finally {
    log(`SPENT usd=${meter.spentUsd.toFixed(4)} ceiling=${ceilingUsd.toFixed(2)}`)
  }
}
