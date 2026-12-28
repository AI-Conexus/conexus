import type { LabComparison, LabComparisonId, LabDecision } from '@conexus/contracts'
import type { Mastra } from '@mastra/core/mastra'
import type { FailureLog } from '../../../../infra/failure.ts'
import { Failure } from '../../../../infra/failure.ts'
import type { Comparisons } from './comparisons.ts'
import { writeMetadata } from './experiments.ts'
import { labQuestions } from './questions.ts'
import { readComparison } from './read.ts'

type Made = Pick<LabDecision, 'kind' | 'reason' | 'by'>

/** The mark is final. Decisions take turns in this process, so of two at once the first stays. */
export function createDecide(mastra: Mastra, comparisons: Comparisons, log: FailureLog) {
  let last: Promise<unknown> = Promise.resolve()

  async function mark(id: LabComparisonId, made: Made): Promise<LabComparison> {
    const held = await readComparison(mastra, comparisons, id)
    if (held.state !== 'finished') throw new Failure('LAB_NOT_FINISHED')
    if (held.decision) throw new Failure('LAB_ALREADY_DECIDED')
    const decision = { ...made, at: new Date().toISOString() }
    await writeMetadata(mastra, (await labQuestions()).id, id, { decision })
    log.info({ comparisonId: id, kind: made.kind }, 'LAB_DECISION')
    return readComparison(mastra, comparisons, id)
  }

  return (id: LabComparisonId, made: Made): Promise<LabComparison> => {
    const turn = last.then(() => mark(id, made))
    last = Promise.allSettled([turn])
    return turn
  }
}
