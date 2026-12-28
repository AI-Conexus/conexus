import { createHash } from 'node:crypto'
import type {
  LabComparison,
  LabDatasetId,
  LabDecision,
  LabEstimate,
  LabFailureCode,
} from '@conexus/contracts'
import { LabComparisonId } from '@conexus/contracts'
import { databaseFailure } from '../../../../infra/database/database.ts'
import { Failure, logFailure } from '../../../../infra/failure.ts'
import { experimentsOf, metadataOf, writeMetadata } from './experiments.ts'
import type { JobDeps } from './job.ts'
import { runComparison } from './job.ts'
import type { Asked, Ready } from './preflight.ts'
import { preflight } from './preflight.ts'
import { labQuestions } from './questions.ts'
import { readComparison } from './read.ts'

export type ComparisonDeps = JobDeps

type Made = Pick<LabDecision, 'kind' | 'reason' | 'by'>

type Job = { id: LabComparisonId; fingerprint: string; ready: Promise<Ready> }

function fingerprintOf(asked: Asked, maximumUsd: number): string {
  const { datasetId, draft } = asked
  return createHash('sha256')
    .update(JSON.stringify([datasetId, draft.instructions, draft.model, maximumUsd]))
    .digest('hex')
}

/** The Lab's one job: one comparison at a time in this process, and the failures no experiment holds. */
export function createComparisons(deps: ComparisonDeps) {
  let running: Job | null = null
  const failures = new Map<LabComparisonId, LabFailureCode>()

  /** An accepted comparison broke: the experiment holds it, or this process when none opened. */
  async function failed(id: LabComparisonId, set: LabDatasetId, error: unknown): Promise<void> {
    logFailure(deps.log, databaseFailure(error), { comparisonId: id }, 'LAB_COMPARISON_FAILED')
    const kept = await writeMetadata(deps.mastra, set, id, { outcome: { kind: 'failed' } }).catch(
      (cause: unknown) => {
        const about = { comparisonId: id }
        logFailure(deps.log, databaseFailure(cause), about, 'LAB_OUTCOME_WRITE_FAILED')
        return false
      },
    )
    if (!kept) failures.set(id, 'RUN_FAILED')
  }

  async function accepted(asked: Asked, maximumUsd: number): Promise<Ready> {
    const ready = await preflight(deps, asked)
    if (ready.estimate.expectedUsd > maximumUsd) throw new Failure('LAB_MAXIMUM_TOO_LOW')
    return ready
  }

  /**
   * The start this key already made, running, done or refused after its acceptance; none for a new key. Not async,
   * so no other start runs between this answer and the claim.
   */
  function alreadyAsked(
    id: LabComparisonId,
    fingerprint: string,
    held: { metadata?: unknown } | undefined,
  ): Promise<unknown> | null {
    const mine = running?.id === id ? running : null
    const known = mine?.fingerprint ?? (held ? metadataOf(held).lab?.fingerprint : undefined)
    if (known !== undefined && known !== fingerprint) throw new Failure('IDEMPOTENCY_CONFLICT')
    if (mine) return mine.ready
    return held || failures.has(id) ? Promise.resolve() : null
  }

  let lastDecision: Promise<unknown> = Promise.resolve()

  async function mark(id: LabComparisonId, made: Made): Promise<LabComparison> {
    const held = await readComparison(deps.mastra, comparisons, id)
    if (held.state !== 'finished') throw new Failure('LAB_NOT_FINISHED')
    if (held.decision) throw new Failure('LAB_ALREADY_DECIDED')
    const decision = { ...made, at: new Date().toISOString() }
    await writeMetadata(deps.mastra, (await labQuestions()).id, id, { decision })
    deps.log.info({ comparisonId: id, kind: made.kind }, 'LAB_DECISION')
    return readComparison(deps.mastra, comparisons, id)
  }

  const comparisons = {
    failures,
    running: (): LabComparisonId | undefined => running?.id,
    async estimate(asked: Asked): Promise<LabEstimate> {
      return (await preflight(deps, asked)).estimate
    },
    /** One comparison per attempt key: a retry finds the one it already started, running or done. */
    async start(key: string, asked: Asked, maximumUsd: number): Promise<LabComparisonId> {
      const id = LabComparisonId.parse(key)
      const fingerprint = fingerprintOf(asked, maximumUsd)
      if (asked.datasetId !== (await labQuestions()).id) throw new Failure('NOT_FOUND')
      const [held] = await experimentsOf(deps.mastra, asked.datasetId, id)
      const started = alreadyAsked(id, fingerprint, held)
      if (started) return started.then(() => id)
      if (running) throw new Failure('LAB_ALREADY_RUNNING')
      const job: Job = { id, fingerprint, ready: accepted(asked, maximumUsd) }
      running = job
      const ready = await job.ready.catch((error: unknown) => {
        running = null
        const code = error instanceof Failure ? error.code : 'INTERNAL_UNEXPECTED'
        deps.log.info({ code }, 'LAB_COMPARISON_REFUSED')
        throw error
      })
      function refuse(code: LabFailureCode): void {
        failures.set(id, code)
      }
      void runComparison(deps, { id, fingerprint, asked, maximumUsd, ready, refuse })
        .catch((error: unknown) => failed(id, ready.set.id, error))
        .finally(() => {
          running = null
        })
      return id
    },
    /** The mark is final. Decisions take turns in this process, so of two at once the first stays. */
    decide(id: LabComparisonId, made: Made): Promise<LabComparison> {
      const turn = lastDecision.then(() => mark(id, made))
      lastDecision = turn.catch(() => undefined)
      return turn
    },
  }
  return comparisons
}

export type Comparisons = ReturnType<typeof createComparisons>
