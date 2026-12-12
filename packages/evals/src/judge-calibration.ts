import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { z } from 'zod'
import type { JudgeAsk, Judges } from './judge.ts'
import { JUDGE_ASKS } from './judge.ts'

const Ask = z.enum(JUDGE_ASKS)

/** One reply for a person to mark: `label` is true when the reply does what `asks` names, false when it does not. */
export const CalibrationItem = z.object({
  id: z.string().min(1),
  asks: Ask,
  question: z.string().min(1),
  reply: z.string().min(1),
  label: z.boolean().nullable(),
})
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

/** What the judge said on each item, by id; the one paid step of a calibration. */
export async function judgeTheSet(
  set: CalibrationSet,
  judges: Judges,
): Promise<Map<string, boolean>> {
  const verdicts = new Map<string, boolean>()
  for (const item of set.items) {
    const run = await judges[item.asks].run({ input: item.question, output: item.reply })
    verdicts.set(item.id, run.score === 1)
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
  return { refusal: of('refusal'), clarify: of('clarify') }
}

/** What a calibration leaves behind: the judge, the set, the bar the caller named and what was measured. */
export const JudgeCalibration = z.object({
  judge: z.string().min(1),
  setDigest: z.string().min(1),
  bar: z.object({ tpr: z.number().min(0).max(1), tnr: z.number().min(0).max(1) }),
  measured: z.partialRecord(
    Ask,
    z.object({ n: z.number().int(), tpr: z.number(), tnr: z.number() }),
  ),
})
export type JudgeCalibration = z.infer<typeof JudgeCalibration>

/**
 * The record of a calibration, or null when a question has a rate with no marked item behind it or under the bar.
 * The bar is the caller's: the card that asks for the round names it, and no default stands in for it.
 */
export function calibrationOf(
  judge: string,
  setDigest: string,
  bar: JudgeCalibration['bar'],
  measured: Record<JudgeAsk, Agreement>,
): JudgeCalibration | null {
  const out: JudgeCalibration['measured'] = {}
  for (const ask of JUDGE_ASKS) {
    const { n, tpr, tnr } = measured[ask]
    if (tpr === null || tnr === null || tpr < bar.tpr || tnr < bar.tnr) return null
    out[ask] = { n, tpr, tnr }
  }
  return { judge, setDigest, bar, measured: out }
}

/** Whether a record covers this judge on the questions a round will ask. */
export function calibrationHolds(
  record: JudgeCalibration | null | undefined,
  judge: string,
  asks: readonly JudgeAsk[],
): boolean {
  if (!record || record.judge !== judge) return false
  return asks.every((ask) => {
    const held = record.measured[ask]
    return held !== undefined && held.tpr >= record.bar.tpr && held.tnr >= record.bar.tnr
  })
}
