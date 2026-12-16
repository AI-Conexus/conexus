import { z } from 'zod'
import { InCompany } from './companies.ts'
import { ConnectionId } from './connectors.ts'
import { LakeInterval } from './lake-copies.ts'
import { LakeRun, LakeTableName } from './lake-runs.ts'
import { defineOperation } from './operation.ts'
import { ModelRunView, RunView, TreatmentRunId } from './treatment.ts'

/** The hours of a day the strip of Execuções counts, Brasília. */
export const DAY_HOURS = 24

/**
 * A day the Hub can cut in Brasília: Postgres has no year 0, and the day after 9999-12-31 has a
 * five-digit year no instant on the wire carries.
 */
const RunsDay = z.iso.date().refine((day) => day >= '0001-01-01' && day <= '9999-12-30')

export const DataTreatmentRun = z.object({
  kind: z.literal('treatment'),
  id: TreatmentRunId,
  cause: z.enum(['COPY', 'NOW']),
  run: RunView,
  startedAt: z.iso.datetime(),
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
    /** The interval the copy had when read; the try comes from `run.attempt`. */
    interval: LakeInterval,
    /** Its counts are of the tables the viewer reads; a failure on another names no table (`hiddenTable`). */
    run: LakeRun,
  }),
  DataTreatmentRun,
])
export type DataRun = z.infer<typeof DataRun>

/** What counts in an hour of the strip, as the filters Falharam and Deram certo count. */
export const DayHour = z.object({ ok: z.int().min(0), failed: z.int().min(0) })
export type DayHour = z.infer<typeof DayHour>

export const DataRuns = z.object({
  day: z.iso.date(),
  /** Newest first. */
  runs: z.array(DataRun),
  /**
   * One count per hour of the day, Brasília, by the hour each run started: a copy `COMPLETE` or `ERROR`, each
   * table of a treatment `BUILT`, or `FAILED` and `HELD`, and a treatment run that failed before any table.
   */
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
