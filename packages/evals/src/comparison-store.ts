import { readAnswer } from './answer.ts'
import type { Answered, Comparison, Where } from './comparison-types.ts'
import type { EvalItem } from './dataset.ts'
import { judgeOutageOf } from './judge.ts'
import { must } from './must.ts'
import { trapFallenInto } from './scorers.ts'
import type { Target, TurnResult } from './targets.ts'

/** One passing database error must not lose a paid comparison; the write is an upsert, so it is safe to make again. */
async function submit(
  comparison: Comparison,
  row: Parameters<Comparison['dataset']['submitExperimentResult']>[0],
) {
  for (let left = 2; ; left -= 1) {
    try {
      return await comparison.dataset.submitExperimentResult(row)
    } catch (error) {
      if (left === 0) throw error
      comparison.log(`RESULT_WRITE_RETRIED ${row.itemId}`)
    }
  }
}

/**
 * Every turn that ran a model is paid for, answered or not: a deadline or a thrown agent still spent the tokens.
 * The cost is whatever the trace says, and null stays null in the report; the ceiling counts the variant's expected
 * price for it, so a model no one priced still stops.
 */
export async function priceTurn(
  comparison: Comparison,
  variant: Target,
  turn: TurnResult,
  threadId: string,
): Promise<void> {
  const cost = await comparison.costOf({ traceId: turn.traceId, threadId })
  comparison.costs.get(variant.id)?.push(cost)
  comparison.spent += cost ?? variant.perQuestionUsd ?? comparison.args.perQuestionUsd
}

/**
 * A judge call spends like a variant turn and is priced the same way, from its trace; the scorer's own list is the
 * fallback, and the expected price of a judge call when neither says anything.
 */
export async function priceJudgeCall(
  comparison: Pick<Comparison, 'spent' | 'costOf'>,
  call: { traceId: string | null; listedUsd: number },
  expectedUsd = 0,
): Promise<void> {
  const priced =
    call.traceId === null ? null : await comparison.costOf({ traceId: call.traceId, threadId: '' })
  comparison.spent += priced ?? (call.listedUsd || expectedUsd)
}

export async function storeAnswered(
  comparison: Comparison,
  item: EvalItem,
  variant: Target,
  attempt: number,
  turn: Answered,
  where: Where,
): Promise<void> {
  const run = { input: item.input, output: turn.output, groundTruth: item.groundTruth }
  const [first, ...beside] = comparison.scorers
  // `acerto` is first and must fail loudly, except for the judge's provider failing; the checks beside it are a signal and never stop a comparison.
  const acerto = await acertoRun(must(first, 'acerto'), run)
  if ('outage' in acerto) {
    comparison.log(`PROVIDER_ERROR ${acerto.outage} ${item.externalId}`)
    await storeUnanswered(
      comparison,
      item,
      variant,
      { kind: 'provider_error', code: acerto.outage, traceId: turn.traceId },
      where,
    )
    return
  }
  const scored = [
    { scorer: must(first, 'acerto'), result: acerto },
    ...(await Promise.all(
      beside.map(async (scorer) => ({ scorer, result: await signal(comparison, scorer, run) })),
    )),
  ]
  const unscored = typeof acerto?.score !== 'number'
  if (unscored) {
    bump(comparison.harnessErrors, variant.id)
    comparison.log(`HARNESS_ERROR NO_ANSWER ${item.externalId}`)
  }
  const scores = scored.flatMap(({ scorer, result }) =>
    typeof result?.score === 'number'
      ? [{ scorerId: scorer.id, score: result.score, reason: stringOrUndefined(result.reason) }]
      : [],
  )
  comparison.expectedScores.set(
    where.experimentId,
    (comparison.expectedScores.get(where.experimentId) ?? 0) + scores.length,
  )
  const stored = await submit(comparison, {
    ...where,
    output: readAnswer(turn.output),
    completedAt: new Date(),
    ...(turn.traceId ? { traceId: turn.traceId } : {}),
    scores,
    error: unscored ? { message: 'no answer to read', code: 'NO_ANSWER' } : null,
  })
  if (unscored) return
  const correct = acerto?.score === 1
  const tried = scored.find(({ scorer }) => scorer.id === 'tentou')?.result?.score !== 0
  recordMark(comparison, item, variant, correct)
  if (!tried) bump(comparison.notAttempted, variant.id)
  if (!correct) {
    await recordWrong(
      comparison,
      item,
      variant,
      attempt,
      turn,
      tried,
      where.experimentId,
      stored.id,
    )
  }
}

/** `acerto`, with the judge's provider failure handed back as a value so the item is counted apart. */
async function acertoRun(
  scorer: Comparison['scorers'][number],
  run: Parameters<Comparison['scorers'][number]['run']>[0],
) {
  try {
    return await scorer.run(run)
  } catch (error) {
    const outage = judgeOutageOf(error)
    if (outage === null) throw error
    return { outage }
  }
}

/** A check beside `acerto` is a signal: when it throws, the comparison logs it and goes on without that score. */
async function signal(
  comparison: Comparison,
  scorer: Comparison['scorers'][number],
  run: Parameters<Comparison['scorers'][number]['run']>[0],
) {
  try {
    return await scorer.run(run)
  } catch (error) {
    comparison.log(
      `CHECK_FAILED ${scorer.id} ${error instanceof Error ? error.message : String(error)}`,
    )
    // biome-ignore lint/plugin: a scorer that throws is a failed check, logged, and the comparison goes on (C53)
    return null
  }
}

function stringOrUndefined(value: unknown): string | undefined {
  return typeof value === 'string' ? value : undefined
}

function bump<K>(counts: Map<K, number>, key: K): void {
  counts.set(key, (counts.get(key) ?? 0) + 1)
}

function recordMark(
  comparison: Comparison,
  item: EvalItem,
  variant: Target,
  correct: boolean,
): void {
  const held = must(comparison.marks.get(variant.id), `marks of ${variant.id}`)
  const own = held.get(item.externalId) ?? { cluster: item.metadata.template, marks: [] }
  own.marks.push(correct ? 1 : 0)
  held.set(item.externalId, own)
}

/** A wrong or not attempted answer names the trap it fell into, if any, and waits in the Studio's review queue with that tag. */
async function recordWrong(
  comparison: Comparison,
  item: EvalItem,
  variant: Target,
  attempt: number,
  turn: Answered,
  tried: boolean,
  experimentId: string,
  resultId: string,
): Promise<void> {
  const trap = trapFallenInto(
    item.groundTruth.gold,
    item.groundTruth.traps,
    readAnswer(turn.output),
    item.input,
  )
  comparison.failures.push({
    externalId: item.externalId,
    arm: variant.id,
    attempt,
    traceId: turn.traceId,
    trapId: trap?.id ?? null,
    outcome: tried ? 'wrong' : 'not_attempted',
    expectedPath: item.groundTruth.expectedPath,
    description: trap?.description ?? null,
  })
  await comparison.dataset
    .updateExperimentResult({
      experimentId,
      id: resultId,
      status: 'needs-review',
      tags: [trap?.id ?? (tried ? 'wrong_answer' : 'not_attempted')],
    })
    .catch(() => comparison.log(`REVIEW_MARK_FAILED ${item.externalId}`))
}

/** A provider error or a harness error: stored with its code, counted apart, never scored. */
export async function storeUnanswered(
  comparison: Comparison,
  item: EvalItem,
  variant: Target,
  turn: Exclude<TurnResult, { kind: 'answered' }>,
  where: Where,
): Promise<void> {
  if (turn.kind === 'provider_error') {
    const held = must(comparison.providerCodes.get(variant.id), `provider codes of ${variant.id}`)
    held[turn.code] = (held[turn.code] ?? 0) + 1
  } else {
    bump(comparison.harnessErrors, variant.id)
    comparison.log(`HARNESS_ERROR ${turn.code} ${item.externalId}`)
  }
  await submit(comparison, {
    ...where,
    completedAt: new Date(),
    ...(turn.traceId ? { traceId: turn.traceId } : {}),
    error: { message: `${turn.kind}: ${turn.code}`, code: turn.code },
  })
}
