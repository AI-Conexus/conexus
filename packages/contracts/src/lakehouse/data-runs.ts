import { z } from 'zod'
import { ConnectionId } from '../connectors/connectors.ts'
import { defineOperation } from '../core/operation.ts'
import { InCompany } from '../identity/companies.ts'
import { PersonId } from '../identity/identity.ts'
import { LakeInterval } from './lake-copies.ts'
import { LakeRun, LakeTableName } from './lake-runs.ts'
import { ModelRunView, RunView, TreatmentRunId } from './treatment.ts'

/** The hours of a day the strip of Execuções counts, Brasília. */
export const DAY_HOURS = 24

/** The zone whose day `listDataRuns` cuts, and whose hours the strip counts: the copies' clock. */
export const DAY_ZONE = 'America/Sao_Paulo'

/**
 * A day the Hub can cut in Brasília: Postgres has no year 0, and the day after 9999-12-31 has a
 * five-digit year no instant on the wire carries.
 */
const RunsDay = z.iso.date().refine((day) => day >= '0001-01-01' && day <= '9999-12-30')

/** Who asked for a run; null on the clock's, a retry's and the one a copy opened. */
const RequestedBy = z.object({ id: PersonId, name: z.string() }).nullable()

export const DataTreatmentRun = z.object({
  kind: z.literal('treatment'),
  id: TreatmentRunId,
  cause: z.enum(['COPY', 'NOW']),
  run: RunView,
  startedAt: z.iso.datetime(),
  requestedBy: RequestedBy,
  /** What the run's statements read and the time the engine took; null when the task said neither. */
  measure: z.object({ scannedBytes: z.int().min(0), engineMs: z.int().min(0) }).nullable(),
  /**
   * Each table the run built, held, skipped or failed, with its rows and the version it ran; only the tables the
   * viewer reads. A run with none the viewer reads is not listed, nor counted in `hours`; empty only on a run that
   * reached no table yet, which only who manages the copies is shown (founder, 2026-12-13, decision 2).
   */
  models: z.array(
    z.object({
      name: LakeTableName,
      layer: z.enum(['silver', 'gold']),
      /** The approved version it ran; null on the Prata, which has none, and on a version since deleted. */
      version: z.int().min(1).nullable(),
      result: ModelRunView,
    }),
  ),
})
export type DataTreatmentRun = z.infer<typeof DataTreatmentRun>

export const DataRun = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('copy'),
    connection: z.object({ id: ConnectionId, name: z.string(), connector: z.string() }),
    /**
     * The interval the copy had when read; the try comes from `run.attempt`. Null when the
     * connection has no table marked, so no copy.
     */
    interval: LakeInterval.nullable(),
    requestedBy: RequestedBy,
    /** Its counts are of the tables the viewer reads; a failure on another names no table (`hiddenTable`). */
    run: LakeRun,
  }),
  DataTreatmentRun,
])
export type DataRun = z.infer<typeof DataRun>

/**
 * What a run counts as, once, in the strip and in the filters Falharam and Deram certo (founder,
 * 2026-12-16, "14: A"): failed when its copy or any of its tables failed or was held, or it failed
 * before any table; ok when its copy or every one of its tables succeeded; null otherwise.
 */
export function countedAs(run: DataRun): keyof DayHour | null {
  if (run.kind === 'copy') {
    if (run.run.outcome === 'ERROR') return 'failed'
    return run.run.outcome === 'COMPLETE' ? 'ok' : null
  }
  const states = run.models.map((model) => model.result.status)
  if (states.length === 0) return run.run.state === 'FAILED' ? 'failed' : null
  if (states.includes('FAILED') || states.includes('HELD')) return 'failed'
  return states.every((state) => state === 'BUILT') ? 'ok' : null
}

/** What counts in an hour of the strip. */
export const DayHour = z.object({ ok: z.int().min(0), failed: z.int().min(0) })
export type DayHour = z.infer<typeof DayHour>

export const DataRuns = z.object({
  day: z.iso.date(),
  /** Newest first. */
  runs: z.array(DataRun),
  /** One count per hour of the day, Brasília, by the hour each run started: each run once, by `countedAs`. */
  hours: z.array(DayHour).length(DAY_HOURS),
})
export type DataRuns = z.infer<typeof DataRuns>

export const listDataRuns = defineOperation({
  id: 'listDataRuns',
  summary:
    "Lists the company's copies and treatment runs that started on a day, Brasília, newest first, as the viewer reads them.",
  method: 'GET',
  path: '/api/companies/{companyId}/data-runs',
  bodyLimit: 1024,
  // A `day` the schema refuses answers REQUEST_MALFORMED (400), which the platform adds to every operation.
  input: { params: InCompany, query: z.object({ day: RunsDay }) },
  success: { status: 200, body: DataRuns },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

/** The task's own event codes the Hub reads out of a run's log; any other line never leaves it. */
export const RUN_LOG_CODES = [
  'RUN_CLOSED',
  'RUN_STOPPED',
  'RUN_UNEXPLAINED',
  'RESULT_WRITTEN',
  'RESULT_NOT_WRITTEN',
  'SPEC_INVALID',
  'SECRET_NOT_WRITTEN',
  'REACH_REFUSED',
  'SOURCE_EMPTIED',
  'COLUMN_TYPE_CHANGED',
  'PUBLISHED',
  'PUBLISH_PLAN_UNREAD',
  'LAKE_SIZE_UNREAD',
  'PUBLISH_FAILED',
  'WRITE_FAILED',
  'UPDATE_FAILED',
  'TREAT_SPEC_INVALID',
  'TREAT_SPEC_UNREAD',
  'TREAT_HELD',
  'TREAT_MODEL_FAILED',
  'TREAT_SWAPPED',
  'TREAT_SWAP_FAILED',
  'TREAT_SWAP_BACK_FAILED',
  'TREAT_SWAP_RECOVERY_FAILED',
  'TREAT_SWAP_DROP_FAILED',
  'TREAT_CANDIDATE_DROP_FAILED',
  'TREAT_COUNT_FAILED',
  'TREAT_ENGINE_FAILED',
] as const
export const RunLogCode = z.enum(RUN_LOG_CODES)
export type RunLogCode = z.infer<typeof RunLogCode>

export const RunLogLine = z.object({
  at: z.iso.datetime(),
  code: RunLogCode,
  /** The names and counts the task wrote with the code, never a message (S41). */
  fields: z.record(z.string(), z.union([z.string(), z.int()])),
})
export type RunLogLine = z.infer<typeof RunLogLine>

export const DataRunLog = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('LINES'), lines: z.array(RunLogLine) }),
  /** No stream, an expired one, or CloudWatch out. */
  z.object({ kind: z.literal('UNAVAILABLE') }),
])
export type DataRunLog = z.infer<typeof DataRunLog>

export const getDataRunLog = defineOperation({
  id: 'getDataRunLog',
  summary: "Reads what a run's task wrote, as the viewer reads the run, newest last.",
  method: 'GET',
  path: '/api/companies/{companyId}/data-runs/{kind}/{runId}/log',
  bodyLimit: 1024,
  input: {
    params: InCompany.extend({ kind: z.enum(['copy', 'treatment']), runId: z.uuid() }),
  },
  success: { status: 200, body: DataRunLog },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
