import { LAKE_TABLE_NAME_MAX, LAKE_TABLE_NAME_PATTERN } from '@conexus/app-contract'
import { z } from 'zod'
import { ConnectionId, LakeUnavailable } from '../connectors/connectors.ts'
import { LocalizedText } from '../core/localized-text.ts'
import { defineOperation } from '../core/operation.ts'
import { edit, setOf } from '../core/write.ts'
import { CompanyId } from '../identity/companies.ts'
import { LakeTableProgress } from './lake-run-parts.ts'
import { LakeRun, LakeTableName } from './lake-runs.ts'
import { LakeMode, LakeTableDictionary, LakeTableMissing } from './lake-source-table.ts'

export type { LakeRetriedCode } from './lake-runs.ts'
export {
  LAKE_ATTEMPTS,
  LAKE_REFUSED_LOGIN_CODES,
  LAKE_RETRIED_CODES,
  LAKE_RUN_FAILURE_CODES,
  LakeRun,
  LakeRunFailureCode,
  LakeRunId,
  LakeTableName,
} from './lake-runs.ts'
export { LAKE_TABLE_NAME_MAX, LAKE_TABLE_NAME_PATTERN }
export const SOURCE_TABLE_ID_PATTERN = /^[A-Za-z][A-Za-z0-9_]{0,59}$/

export const LakeTableId = z.uuid().brand('LakeTableId')
export type LakeTableId = z.infer<typeof LakeTableId>
export const SourceTableId = z.string().regex(SOURCE_TABLE_ID_PATTERN).brand('SourceTableId')
export type SourceTableId = z.infer<typeof SourceTableId>

export const LAKE_INTERVALS = ['15m', '30m', '1h', '2h', '6h', '24h', 'MANUAL'] as const
export const LakeInterval = z.enum(LAKE_INTERVALS)
export type LakeInterval = z.infer<typeof LakeInterval>
/** Founder, 2026-11-23: "24 h, como a Nekt". */
export const LAKE_INTERVAL_DEFAULT = '24h' satisfies LakeInterval

/** When a copy reads every table again by itself: each Sunday before dawn, or never. */
export const LAKE_FULL_READS = ['WEEKLY', 'OFF'] as const
export const LakeFullRead = z.enum(LAKE_FULL_READS)
export type LakeFullRead = z.infer<typeof LakeFullRead>
/** Founder, 2026-12-08: it starts on. */
export const LAKE_FULL_READ_DEFAULT = 'WEEKLY' satisfies LakeFullRead

/**
 * A whole read of one table: the system's count before its first page and after its last, and the
 * rows of that read the lake holds.
 */
export const LakeTableTotals = z.object({
  before: z.int().min(0),
  after: z.int().min(0),
  lake: z.int().min(0),
})
export type LakeTableTotals = z.infer<typeof LakeTableTotals>

/**
 * How one table went in one round of its connection's copy. An open round says the states of
 * `LakeTableProgress`; a closed one says copied, failed, stopped half way or not reached.
 */
export const LakeCopyRunTable = z.object({
  id: LakeTableId,
  name: LakeTableName,
  label: LocalizedText,
  /** Null: not known, in an open round the Hub cannot read and in a closed one with no times. */
  state: z.enum([...LakeTableProgress.shape.state.options, 'STOPPED', 'NOT_REACHED']).nullable(),
  /** Rows read; null when the round has not come to the table. */
  read: z.int().min(0).nullable(),
  startedAt: z.iso.datetime().nullable(),
  endedAt: z.iso.datetime().nullable(),
  /** Null: not a whole read of a system that counts, or the count failed. */
  totals: LakeTableTotals.nullable(),
})
export type LakeCopyRunTable = z.infer<typeof LakeCopyRunTable>

export const LakeCopyRun = z.object({
  run: LakeRun,
  /** The tables the viewer reads; null when the round closed without its tables' result. */
  tables: z.array(LakeCopyRunTable).nullable(),
})
export type LakeCopyRun = z.infer<typeof LakeCopyRun>

/** The most tables one connection's copy marks in one write; a stored copy above it is still read. */
export const LAKE_COPY_TABLES_MAX = 60

/** The longest text of a table's source or name the wire carries; the Hub refuses a longer one as a bad name (422) or an undeclared table (422). */
const TABLE_TEXT_MAX = 120

// Both are plain text here: a name off the pattern is 422 `COPY_NAME_INVALID` and a source the kit
// does not declare is 422 `COPY_TABLE_NOT_DECLARED`, which only the Hub's checks answer (criterion 38).
const CopiedTable = z.object({
  source: z.string().max(TABLE_TEXT_MAX),
  name: z.string().max(TABLE_TEXT_MAX),
})

/**
 * What a person decides about a connection's copy, part by part (code C38): the marked tables, how
 * often, from which date and whether a whole read comes each week. Every part is null or empty when
 * nobody chose it: `startDate` null is the whole history, and a date after today is 422
 * `COPY_START_DATE_INVALID`.
 */
export const LakeCopyState = z.object({
  tables: setOf(CopiedTable, (table) => table.source),
  interval: LakeInterval.nullable(),
  startDate: z.iso.date().nullable(),
  fullRead: LakeFullRead.nullable(),
})
export type LakeCopyState = z.infer<typeof LakeCopyState>

export const ColumnsChanged = z.object({
  at: z.iso.datetime(),
  added: z.array(z.string()),
  removed: z.array(z.string()),
})
export type ColumnsChanged = z.infer<typeof ColumnsChanged>

export const LakeTablesOfConnection = z.object({
  lake: z.discriminatedUnion('kind', [
    z.object({ kind: z.literal('READY') }),
    z.object({ kind: z.literal('NOT_READY') }),
    z.object({ kind: z.literal('UNAVAILABLE'), reason: LakeUnavailable }),
    // The source answered something that proves the copy cannot read it; `tables` then holds only the copied ones.
    z.object({ kind: z.literal('NOT_SERVED'), reason: LocalizedText }),
  ]),
  interval: LakeInterval.nullable(),
  /** The copy's; null: the whole history. */
  startDate: z.iso.date().nullable(),
  fullRead: LakeFullRead.nullable(),
  /** When the clock next reads every table; null under `OFF` or `MANUAL`. */
  nextFull: z.iso.datetime().nullable(),
  /** When the clock next starts a round, a scheduled one or the retry of one that failed; null when none is set. */
  next: z.iso.datetime().nullable(),
  /** The copy as a save of it is compared against: the tables the viewer reads, by the server's own reading. */
  saved: LakeCopyState,
  /**
   * A connection whose account has tables of its own: whether the source listed them now. Unanswered,
   * `tables` holds only those already marked. Absent otherwise.
   */
  account: z.enum(['LISTED', 'UNANSWERED']).optional(),
  /** A database's tables whose name the copy cannot take, listed with no box; absent otherwise. */
  uncopyable: z.array(z.string()).optional(),
  /**
   * What the tables' dictionary is, as kept: since when (null: never read) and whether the source is
   * being read now. Null for a database, whose list its discovery reads.
   */
  dictionary: z.object({ readAt: z.iso.datetime().nullable(), reading: z.boolean() }).nullable(),
  tables: z.array(
    z.object({
      source: SourceTableId,
      label: LocalizedText,
      description: LocalizedText.nullable(),
      group: z.string(),
      mode: LakeMode,
      dictionary: LakeTableDictionary,
      /** The start date limits this table (`startDateLimits`). */
      limited: z.boolean(),
      /** A table of the account: its id is computed, so the screen shows the label alone. */
      account: z.literal(true).optional(),
      /** A database table with no primary key, said before it is marked; absent otherwise. */
      keyless: z.boolean().optional(),
      /** On a list of what the source removed: the lake name of the table it comes with. */
      comesWith: LakeTableName.nullable(),
      copy: z.discriminatedUnion('kind', [
        // The kit's name, or with the connection's name when taken (T.16).
        z.object({ kind: z.literal('UNMARKED'), suggested: LakeTableName }),
        // The name is fixed once marked.
        z.object({
          kind: z.literal('MARKED'),
          name: LakeTableName,
          lastRun: LakeRun.nullable(),
          /** No round has given a result for it yet, so the next copy reads it whole. */
          firstLoad: z.boolean(),
          /** A table of the account whose header changed: when the round saw it, and which columns entered and left. */
          columnsChanged: ColumnsChanged.optional(),
        }),
      ]),
    }),
  ),
  lastRun: LakeRun.nullable(),
})
export type LakeTablesOfConnection = z.infer<typeof LakeTablesOfConnection>

/**
 * `whole: true` is Ler tudo de novo: every marked table is read whole. `mayEmpty`
 * is the person saying a table is empty: in this run alone, if it comes back with no row, its rows
 * leave the lake. `wholeTable` is Ler de novo on one table: that table alone is read whole. A table
 * the copy does not mark has no effect.
 */
export const RunLakeCopy = z.object({
  whole: z.boolean().default(false),
  mayEmpty: SourceTableId.optional(),
  wholeTable: SourceTableId.optional(),
})
export type RunLakeCopy = z.infer<typeof RunLakeCopy>

/** `already`: a run was open, so the call wrote nothing (200); otherwise the run was queued (202). */
export const RunLakeCopyAnswer = z.object({ already: z.boolean() })
export type RunLakeCopyAnswer = z.infer<typeof RunLakeCopyAnswer>

/** `stopping: false`: no run was open, so the call wrote nothing (200); otherwise the stop was asked (202). */
export const StopLakeCopyRunAnswer = z.object({ stopping: z.boolean() })
export type StopLakeCopyRunAnswer = z.infer<typeof StopLakeCopyRunAnswer>

/** When a table was created and by whom; `by` is null when no person was recorded. */
export const TableCreated = z.object({
  at: z.iso.datetime(),
  by: z.object({ name: z.string() }).nullable(),
})
export type TableCreated = z.infer<typeof TableCreated>

export const LakeTableSummary = z.object({
  id: LakeTableId,
  connection: z.object({ id: ConnectionId, name: z.string(), connector: z.string() }),
  name: LakeTableName,
  label: LocalizedText,
  /** The kit's description of the table, as on the connection's page. */
  description: LocalizedText,
  source: SourceTableId,
  mode: LakeMode,
  interval: LakeInterval,
  /** Null when the date does not limit the table. */
  startDate: z.iso.date().nullable(),
  rows: z.int().min(0).nullable(),
  /** The bytes of the files of the table's current version, as the last round that applied it read them; null before, or unread. */
  bytes: z.int().min(0).nullable(),
  /** Null for a table marked before the Hub recorded it. */
  created: TableCreated.nullable(),
  columns: z.array(
    z.object({ name: z.string(), type: z.string(), description: LocalizedText.nullable() }),
  ),
  lastRun: LakeRun.nullable(),
  next: z.iso.datetime().nullable(),
  missing: LakeTableMissing.nullable(),
})
export type LakeTableSummary = z.infer<typeof LakeTableSummary>

const InCompany = z.object({ companyId: CompanyId })
const OfConnection = InCompany.extend({ connectionId: ConnectionId })
const OfTable = InCompany.extend({ tableId: LakeTableId })

// The permission refusal and the connection the viewer does not read answer `NOT_FOUND` (S10).
const READ = ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'] as const

export const getLakeTablesOfConnection = defineOperation({
  id: 'getLakeTablesOfConnection',
  summary:
    "Lists a connection's tables the kit declares, with the lake copy's marks, interval, start date and last run.",
  method: 'GET',
  path: '/api/companies/{companyId}/connections/{connectionId}/lake-tables',
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 200, body: LakeTablesOfConnection },
  failures: READ,
})

export const refreshLakeTables = defineOperation({
  id: 'refreshLakeTables',
  summary:
    "Starts reading a connection's tables from its source again and answers at once; the list says while it reads and when it was read.",
  method: 'POST',
  path: '/api/companies/{companyId}/connections/{connectionId}/lake-tables/refresh',
  write: {
    kind: 'command',
    again: 'A repeat while a reading runs starts nothing; after it, the source is read again.',
  },
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 202, body: z.object({}) },
  failures: [...READ, 'CONNECTION_REMOVING'],
})

export const setLakeCopy = defineOperation({
  id: 'setLakeCopy',
  summary:
    'Changes which tables of a connection the lake copies, under which names, how often and from which date, from what the author saw; saving never starts a run.',
  method: 'PUT',
  path: '/api/companies/{companyId}/connections/{connectionId}/lake-copy',
  bodyLimit: 64 * 1024,
  ...edit(LakeCopyState, { params: OfConnection }),
  success: { status: 200, body: LakeTablesOfConnection },
  failures: [
    ...READ,
    'COPY_LAKE_NOT_READY',
    'COPY_SOURCE_NOT_SERVED',
    'COPY_SOURCE_UNANSWERED',
    'COPY_RUN_OPEN',
    'COPY_MARK_AGAIN_RUN_OPEN',
    'CONNECTION_REMOVING',
    'COPY_NAME_TAKEN',
    'COPY_NAME_FIXED',
    'COPY_TABLE_NOT_DECLARED',
    'COPY_NAME_INVALID',
    'COPY_START_DATE_INVALID',
    'COPY_AWS_UNAVAILABLE',
  ],
})

export const runLakeCopy = defineOperation({
  id: 'runLakeCopy',
  summary:
    "Starts a run of a connection's lake copy now, also under MANUAL; with a run open it answers `already` and writes nothing.",
  method: 'POST',
  path: '/api/companies/{companyId}/connections/{connectionId}/lake-copy/run',
  write: {
    kind: 'command',
    again: 'Each call is a round; with one open it answers already.',
    outside: 'The round is written before its task is started.',
  },
  bodyLimit: 1024,
  input: { params: OfConnection, body: RunLakeCopy },
  success: { status: 202, body: RunLakeCopyAnswer },
  alsoAnswers: [{ status: 200, body: RunLakeCopyAnswer }],
  failures: [...READ, 'COPY_LAKE_NOT_READY', 'CONNECTION_REMOVING', 'COPY_AWS_UNAVAILABLE'],
})

export const stopLakeCopyRun = defineOperation({
  id: 'stopLakeCopyRun',
  summary:
    "Asks the open run of a connection's lake copy to stop and answers before it ends; with no run open it writes nothing.",
  method: 'POST',
  path: '/api/companies/{companyId}/connections/{connectionId}/lake-copy/run/stop',
  write: {
    kind: 'command',
    outside: "Nothing: the round's writer is silenced in AWS before the Hub records who asked.",
    again: 'A repeat asks AWS to stop the same run again, with the same result.',
  },
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 202, body: StopLakeCopyRunAnswer },
  alsoAnswers: [{ status: 200, body: StopLakeCopyRunAnswer }],
  failures: [...READ, 'COPY_AWS_UNAVAILABLE'],
})

export const listLakeCopyRuns = defineOperation({
  id: 'listLakeCopyRuns',
  summary:
    "Lists the runs of a connection's lake copy, newest first, each with the tables the viewer reads.",
  method: 'GET',
  path: '/api/companies/{companyId}/connections/{connectionId}/lake-copy/runs',
  bodyLimit: 1024,
  input: { params: OfConnection },
  success: { status: 200, body: z.array(LakeCopyRun) },
  failures: READ,
})

export const listLakeTables = defineOperation({
  id: 'listLakeTables',
  summary: "Lists the company's lake tables the viewer reads.",
  method: 'GET',
  path: '/api/companies/{companyId}/lake-tables',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: { status: 200, body: z.array(LakeTableSummary) },
  failures: READ,
})

export const listLakeTableRuns = defineOperation({
  id: 'listLakeTableRuns',
  summary: "Lists the runs of a connection's copy that carried one lake table, with its counts.",
  method: 'GET',
  path: '/api/companies/{companyId}/lake-tables/{tableId}/runs',
  bodyLimit: 1024,
  input: { params: OfTable },
  success: { status: 200, body: z.array(LakeRun) },
  failures: READ,
})
