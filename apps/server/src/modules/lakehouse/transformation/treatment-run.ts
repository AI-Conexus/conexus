import type { CompanyId, PersonId } from '@conexus/contracts'
import { TreatmentRunId } from '@conexus/contracts'
import type { Writer } from '../../../infra/database/database.ts'
import { databaseFailure } from '../../../infra/database/database.ts'
import { logFailure } from '../../../infra/failure.ts'
import { companiesWithConnections } from '../../connectors/index.ts'
import type { CompanyScope, TreatmentHooks } from '../ingestion/index.ts'
import { companyScope } from '../ingestion/index.ts'
import type { StartClock } from '../orchestration/index.ts'
import { MACHINE_CLOCK } from '../orchestration/index.ts'
import { dayRunsOf, runTaskOf } from './model-runs.ts'
import { companiesWithOpenRuns } from './open-run-companies.ts'
import { endNotedMove } from './table-move-note.ts'
import type { OpenAnswer, OpenAsk, OpenCause, TreatmentEnd } from './treatment-rows.ts'
import { closedIn, companyOfRun, openIn, openRunsOf, stoppedEnd } from './treatment-rows.ts'
import type { TreatmentRunDeps } from './treatment-start.ts'
import { startRun } from './treatment-start.ts'
import { sweepTreatment } from './treatment-sweep.ts'
import { dropUnmarkedSilver } from './unmarked-silver.ts'

export type { TreatmentEnd } from './treatment-rows.ts'
export type { TreatmentRunDeps } from './treatment-start.ts'

/** Opening tries again when the open run closed between the insert and the append to its `pending`. */
const OPEN_TRIES = 3

/** The runs' state: the starts in flight, which the sweeper leaves alone, and their promises. */
type Line = Readonly<{
  deps: TreatmentRunDeps
  clock: StartClock
  starting: Set<string>
  pending: Set<Promise<void>>
}>

function fieldsOf(companyId: CompanyId, run: TreatmentRunId) {
  return { companyId, runId: run }
}

function launched(line: Line, at: CompanyScope, run: TreatmentRunId) {
  line.deps.watch().opened(at.companyId, run, 'TREATMENT')
  line.starting.add(run)
  const starting = {
    ...line,
    close: (a: CompanyScope, r: TreatmentRunId, end: TreatmentEnd) => close(line, a, r, end),
  }
  const job: Promise<void> = startRun(starting, at, run)
    .catch((error: unknown) => logFailure(line.deps.log, databaseFailure(error)))
    .finally(() => {
      line.starting.delete(run)
      line.pending.delete(job)
    })
  line.pending.add(job)
}

function swept(line: Line, at: CompanyScope) {
  const sweep = { ...line.deps, starting: line.starting }
  return sweepTreatment({ ...sweep, close: (a, r, end) => close(line, a, r, end) }, at)
}

function told(line: Line, at: CompanyScope, cause: OpenCause, answer: OpenAnswer) {
  if (answer.kind === 'OPENED') {
    line.deps.log.info({ ...fieldsOf(at.companyId, answer.run), cause }, 'TREATMENT_RUN_OPENED')
    launched(line, at, answer.run)
  }
  if (answer.kind === 'COALESCED')
    line.deps.log.info(fieldsOf(at.companyId, answer.run), 'TREATMENT_RUN_COALESCED')
  return answer
}

async function opened(
  line: Line,
  at: CompanyScope,
  ask: OpenAsk,
  write: Writer = (work) => line.deps.database.command(at, work),
): Promise<OpenAnswer> {
  const { deps } = line
  await swept(line, at)
  for (let attempt = 1; ; attempt += 1) {
    const answer = await write((tx) => openIn(deps, tx, at.companyId, ask))
    if (answer !== null) return told(line, at, ask.cause, answer)
    if (attempt === OPEN_TRIES) {
      deps.log.error({ companyId: at.companyId, attempts: attempt }, 'TREATMENT_RUN_NOT_OPENED')
      return { kind: 'NOTHING_TO_TREAT' }
    }
  }
}

function countsOf(end: TreatmentEnd) {
  const models = end.kind === 'RESULT' ? end.result.models : []
  function counted(status: string) {
    return models.filter((model) => model.status === status).length
  }
  return {
    built: counted('BUILT'),
    held: counted('HELD'),
    failed: counted('FAILED'),
    skipped: counted('SKIPPED'),
  }
}

async function close(
  line: Line,
  at: CompanyScope,
  run: TreatmentRunId,
  end: TreatmentEnd,
): Promise<'CLOSED' | 'ALREADY_CLOSED'> {
  const { deps } = line
  const { companyId } = at
  await dropUnmarkedSilver(deps, companyId, run)
  const closed = await deps.database.command(at, (tx) =>
    closedIn(deps, tx, { companyId, run, end }),
  )
  if (closed === null) return 'ALREADY_CLOSED'
  deps.watch().ended(run)
  deps.log.info(
    {
      ...fieldsOf(companyId, run),
      ...{ cause: end.kind, state: closed.state.state },
      ...(closed.state.failure === null ? {} : { failure: closed.state.failure }),
      ...countsOf(end),
    },
    'TREATMENT_RUN_CLOSED',
  )
  if (closed.next !== null) {
    deps.log.info({ ...fieldsOf(companyId, closed.next), cause: 'COPY' }, 'TREATMENT_RUN_OPENED')
    launched(line, at, closed.next)
  }
  if (closed.changes.length > 0) await deps.notify.treatmentChanged(closed.changes)
  return 'CLOSED'
}

function hooksOf(line: Line): TreatmentHooks {
  return {
    afterCopy: (companyId, copied) =>
      opened(line, companyScope(companyId), {
        cause: 'COPY',
        changed: copied.map((table) => ({ layer: 'bronze', table })),
      }),
    openRuns: () => openRunsOf(line.deps.database),
    companyOf: (run) => companyOfRun(line.deps.database, run),
    async closeStopped(companyId, run, stopped) {
      const end = stoppedEnd(stopped, 'ECS_STOPPED')
      await close(line, companyScope(companyId), TreatmentRunId.parse(run), end)
    },
    endMove: (tx, companyId) => endNotedMove(line.deps, tx, companyId),
    runsOn: dayRunsOf,
    taskOf: runTaskOf,
  }
}

/** The Hub's start: the move a stop left half way ends first, then the runs it lost. */
async function sweptAll(line: Line) {
  const { deps } = line
  for (const companyId of await companiesWithConnections(deps.database)) {
    const at = companyScope(companyId)
    // With AWS out the note stays for the next writer, and the runs are swept all the same.
    await deps.database
      .command(at, (tx) => endNotedMove(deps, tx, companyId))
      .catch((error: unknown) => logFailure(deps.log, databaseFailure(error)))
  }
  for (const companyId of await companiesWithOpenRuns(deps.database))
    await swept(line, companyScope(companyId))
}

/**
 * The company's treatment runs: one open at a time, by the open-run index; a copy that ends while
 * one is open adds its tables to that run's `pending`, and the run's close opens the next by them
 * in the same transaction, unless a person stopped it (decision F14).
 */
export function createTreatmentRuns(deps: TreatmentRunDeps) {
  const clock = deps.clock ?? MACHINE_CLOCK
  const line: Line = { deps, clock, starting: new Set(), pending: new Set() }
  return Object.freeze({
    hooks: hooksOf(line),
    /** Tratar agora: a run of every model of the company, opened by the person's admission (S8). */
    now: (at: CompanyScope, write: Writer, requestedBy: PersonId) =>
      opened(line, at, { cause: 'NOW', requestedBy }, write),
    close: (at: CompanyScope, run: TreatmentRunId, end: TreatmentEnd) => close(line, at, run, end),
    /** The runs whose task the Hub lost while it was down; a failure is logged, never thrown. */
    sweepAll: () =>
      sweptAll(line).catch((error: unknown) => logFailure(deps.log, databaseFailure(error))),
    /** Resolves when every start has ended: a test's wait, and the Hub's end. */
    async idle(): Promise<void> {
      while (line.pending.size > 0) await Promise.all(line.pending)
    },
  })
}

export type TreatmentRuns = ReturnType<typeof createTreatmentRuns>
