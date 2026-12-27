import type { ConnectionId, LakeCopyRunTable, LakeTableProgress } from '@conexus/contracts'
import { LakeColumnKind, LakeRun, LakeRunMachine, LakeTableId } from '@conexus/contracts'
import { and, desc, eq, getTableColumns, inArray, isNull, or, sql } from 'drizzle-orm'
import type { CopyTasks, Where } from '../../../infra/aws/aws.ts'
import type { ReadTx } from '../../../infra/database/database.ts'
import type { FailureLog } from '../../../infra/failure.ts'
import type { MemberProof, TablesRead } from '../../../platform/identity/index.ts'
import { personNameColumn, readsRecords, readsTable } from '../../../platform/identity/index.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import { CopyTaskProgress } from './lake-task.ts'
import type { lakeTableRun } from './schema.ts'
import { lakeRun, lakeTable, stillMarked } from './schema.ts'

export const RUN_COLUMNS = {
  ...getTableColumns(lakeRun),
  stoppedByName: personNameColumn(lakeRun.stoppedBy),
}

type RunRow = typeof lakeRun.$inferSelect & Readonly<{ stoppedByName: string | null }>

/** What a round carried: the sums of its tables' counts, or one table's own, and whether the read was whole. */
export type RunCarried = Readonly<{
  read: number
  written: number
  whole: boolean
  /** Of one table: the lake applied it in the round. */
  applied?: boolean
}>

/**
 * What a round carried as the viewer is told: the sums over `counted`, the tables the connector still
 * declares and the viewer reads, and whether the read was whole.
 */
export function sumsOf(
  run: Pick<RunRow, 'id' | 'whole'>,
  carried: readonly Pick<
    typeof lakeTableRun.$inferSelect,
    'runId' | 'tableId' | 'read' | 'written'
  >[],
  counted: ReadonlySet<string>,
): RunCarried {
  const own = carried.filter((row) => row.runId === run.id && counted.has(row.tableId))
  return {
    read: own.reduce((sum, row) => sum + row.read, 0),
    written: own.reduce((sum, row) => sum + row.written, 0),
    whole: run.whole,
  }
}

const MachineSamples = LakeRunMachine.pick({ everySeconds: true, samples: true })

function machineOf(row: RunRow) {
  if (
    row.cpuAllocated === null ||
    row.memoryAllocatedMib === null ||
    row.cpuPeak === null ||
    row.memoryPeakMib === null
  )
    return null
  const series = MachineSamples.parse(row.machineSamples)
  return {
    allocated: { vcpu: row.cpuAllocated, memoryMib: row.memoryAllocatedMib },
    peak: { vcpu: row.cpuPeak, memoryMib: row.memoryPeakMib },
    ...series,
  }
}

export type ProgressDeps = Readonly<{
  tasks: Pick<CopyTasks, 'progress'>
  /** `starting`: the rounds this Hub has not finished starting (`lake-run.ts`). */
  runs: Readonly<{ starting: ReadonlySet<string> }>
  log: FailureLog
  /** The machine's clock; a test's own (T20). */
  now?: () => Date
}>

/** What the task said of one table: where it is, its rows and, from a newer image, its times. */
type Said = Omit<CopyTaskProgress['tables'][number], 'name'>

/** Where each table of an open round is, by its name; null when the Hub does not know. */
export type ProgressOf = (table: string) => Said | null

/** How long a round with no progress object counts as waiting for its machine. */
const QUEUED_FOR_MS = 5 * 60_000

function unknown(): null {
  return null
}

function saidIn(text: string) {
  try {
    return CopyTaskProgress.safeParse(JSON.parse(text)).data ?? null
  } catch (error) {
    if (error instanceof SyntaxError) return null
    throw error
  }
}

/**
 * What an open round's task last wrote, read from AWS when a screen asks and kept nowhere, so a
 * round nobody watches sends the database nothing (data D27). Call it outside a transaction. While
 * this Hub still starts the round and keeps no task, AWS is not asked: a save answers from the
 * database about the round it opened (card #2423). Such a round, like a task of an image that
 * writes no object, reads as queued, then as unknown. A task whose ARN was not kept is still read.
 * A save asks AWS of no open round (`ask: false`): the screen that follows the round reads it.
 */
export async function progressOf(
  deps: ProgressDeps,
  where: Where | null,
  run: Pick<RunRow, 'id' | 'startedAt' | 'endedAt' | 'taskArn'>,
  { ask }: Readonly<{ ask: boolean }> = { ask: true },
): Promise<ProgressOf> {
  if (where === null || run.endedAt !== null) return unknown
  const starting = deps.runs.starting.has(run.id) && (run.taskArn === null || !ask)
  if (!starting && !ask) return unknown
  const read = starting
    ? ({ kind: 'DONE', value: null } as const)
    : await deps.tasks.progress(where, run.id)
  if (read.kind !== 'DONE') return unknown
  if (read.value === null) {
    const now = deps.now?.() ?? new Date()
    const young = now.getTime() - run.startedAt.getTime() < QUEUED_FOR_MS
    return young ? () => ({ state: 'QUEUED', read: 0 }) : unknown
  }
  const said = saidIn(read.value)
  if (said === null) {
    deps.log.error({ companyId: where.company, runId: run.id }, 'COPY_PROGRESS_INVALID')
    return unknown
  }
  const tables = new Map<string, Said>(said.tables.map(({ name, ...progress }) => [name, progress]))
  return (table) => tables.get(table) ?? null
}

/**
 * How a table of a closed round went, first match: the one the round failed on; unknown in a round
 * where no table has a time; copied; stopped half way; never reached. `COPIED` says the read of the
 * table ended, not that the lake applied it: `tableRunViewOf` says that.
 */
export function closedTableState(
  failedTable: string | null,
  timed: boolean,
  table: Readonly<{ name: string; startedAt: Date | null; endedAt: Date | null }>,
): LakeCopyRunTable['state'] {
  if (table.name === failedTable) return 'FAILED'
  if (!timed) return null
  if (table.endedAt !== null) return 'COPIED'
  return table.startedAt === null ? 'NOT_REACHED' : 'STOPPED'
}

/**
 * Which tables the viewer reads, whether they are told what people did, and the copied tables of the
 * round's connection, where a failure's table is found by its name.
 */
export type Reader = Readonly<{
  read: TablesRead
  /** `readsRecords`: who stopped a round goes to nobody else (security S49). */
  records: boolean
  copied: readonly Readonly<{ id: string; name: string; markedAt: Date }>[]
}>

/** The viewer as a reader of one connection's copied tables. */
export async function readerOf(
  identity: Pick<LakeCopyDeps['identity'], 'mayReadTables'>,
  tx: ReadTx,
  viewer: Parameters<LakeCopyDeps['identity']['mayReadTables']>[1] & Pick<MemberProof, 'may'>,
  connectionId: ConnectionId,
) {
  const copied = await tx
    .select({
      id: lakeTable.id,
      source: lakeTable.sourceTable,
      name: lakeTable.name,
      markedAt: lakeTable.markedAt,
    })
    .from(lakeTable)
    .where(and(eq(lakeTable.connectionId, connectionId), stillMarked))
  const ids = copied.map((table) => LakeTableId.parse(table.id))
  const read = await identity.mayReadTables(tx, viewer, ids)
  return { read, records: readsRecords(viewer), copied }
}

function changedColumnOf(row: RunRow) {
  if (row.changedColumn === null) return null
  const [from, to] = [row.changedFrom, row.changedTo].map((kind) => LakeColumnKind.parse(kind))
  return { name: row.changedColumn, from, to }
}

/**
 * What of a round's failure the viewer is told (S10): its table, the column that changed type and
 * the system's answer go to who reads that table. A failure on no table may name any of them, so its
 * answer goes only to who reads them all.
 */
function stopOf(row: RunRow, { read, copied }: Reader) {
  const failed = copied.find(
    (table) => table.name === row.failedTable && ranSinceMarked(row, table),
  )
  const told =
    read.kind === 'ALL' || (failed !== undefined && readsTable(read, LakeTableId.parse(failed.id)))
  const { systemStatus: status, systemCode: code, systemMessage: message } = row
  const reference = row.systemReference === null ? {} : { reference: row.systemReference }
  const silent = status === null && code === null && message === null && !reference.reference
  return {
    failedTable: told ? row.failedTable : null,
    hiddenTable: !told && row.failedTable !== null,
    system: told && !silent ? { status, code, message, ...reference } : null,
    changedColumn: told ? changedColumnOf(row) : null,
  }
}

/** Whether a round was asked for a table: every round, but the one a save opens for new tables. */
export function askedFor(run: Readonly<{ onlyTables: string[] | null }>, table: string): boolean {
  return run.onlyTables?.includes(table) ?? true
}

/**
 * Whether the round reached into this marking of the table. One that ended before it is an older
 * table's, even one of the same name.
 */
export function ranSinceMarked(
  run: Readonly<{ endedAt: Date | null }>,
  table: Readonly<{ markedAt: Date }>,
): boolean {
  return run.endedAt === null || run.endedAt >= table.markedAt
}

/**
 * The rounds of one connection a reader is told of, the one rule for its list of rounds, the day's
 * list and its last round (S10): who reads the whole lake is told of every one; anyone else, of one
 * that carried a table they read, or that was open or ended after that table was marked and asked
 * for it. A round from before every table they read may be of one they are not to know of.
 */
export function toldOfRound(
  { read, copied }: Pick<Reader, 'read' | 'copied'>,
  carried: readonly Pick<typeof lakeTableRun.$inferSelect, 'runId' | 'tableId'>[],
) {
  const theirs = copied.filter((table) => readsTable(read, LakeTableId.parse(table.id)))
  return (run: Readonly<{ id: string; endedAt: Date | null; onlyTables: string[] | null }>) =>
    read.kind === 'ALL' ||
    theirs.some(
      (table) =>
        carried.some((row) => row.runId === run.id && row.tableId === table.id) ||
        (askedFor(run, table.name) && ranSinceMarked(run, table)),
    )
}

/**
 * Whether a connection's round is also this table's: it has the table's row, or it was asked for the
 * table and stopped or is still open without one. A completed round without the row did not carry
 * the table: it was marked later, or the source did not have it.
 */
export function carriedTable(
  run: Readonly<{ outcome: string | null; endedAt: Date | null; onlyTables: string[] | null }>,
  own: unknown,
  table: Readonly<{ name: string; markedAt: Date }>,
): boolean {
  if (own !== undefined) return true
  return run.outcome !== 'COMPLETE' && askedFor(run, table.name) && ranSinceMarked(run, table)
}

/** The newest round each of these tables was asked for (`askedFor`), by the database. */
export function latestRounds(tx: ReadTx, tables: string[]) {
  return tx
    .selectDistinctOn([lakeTable.id], { id: lakeRun.id })
    .from(lakeTable)
    .innerJoin(
      lakeRun,
      and(
        eq(lakeRun.companyId, lakeTable.companyId),
        eq(lakeRun.connectionId, lakeTable.connectionId),
      ),
    )
    .where(
      and(
        inArray(lakeTable.id, tables),
        eq(lakeRun.discovery, false),
        or(isNull(lakeRun.onlyTables), sql`${lakeRun.onlyTables} @> array[${lakeTable.name}]`),
      ),
    )
    .orderBy(lakeTable.id, desc(lakeRun.startedAt))
}

/**
 * A round as one table lived it: a round that stopped on another table is the table's own complete
 * round when the lake applied the table in it (decision 1a of #1943). The table the round stopped
 * on, and one the lake held back, keep the round's error.
 */
export function tableRunViewOf(
  row: RunRow,
  carried: RunCarried,
  table: Readonly<{ name: string }>,
  reader: Reader,
  progress: LakeTableProgress | null = null,
): LakeRun {
  const applied =
    row.outcome === 'ERROR' && carried.applied === true && row.failedTable !== table.name
  return runViewOf(applied ? { ...row, outcome: 'COMPLETE' } : row, carried, reader, progress)
}

/**
 * A round as the contract states it, the one place a `lake_run` row becomes a `LakeRun` (C21): open
 * is `RUNNING`; a closed one carries its counts, and an error its code and what the viewer is told of
 * where it stopped.
 */
export function runViewOf(
  row: RunRow,
  carried: RunCarried,
  reader: Reader,
  progress: LakeTableProgress | null = null,
): LakeRun {
  const base = {
    id: row.id,
    startedAt: row.startedAt.toISOString(),
    whole: carried.whole,
    attempt: row.attempt,
  }
  if (row.endedAt === null || row.outcome === null)
    return LakeRun.parse({
      ...base,
      outcome: 'RUNNING',
      stopping: row.stoppedBy !== null,
      progress,
    })
  const ended = {
    ...base,
    endedAt: row.endedAt.toISOString(),
    read: carried.read,
    written: carried.written,
    machine: machineOf(row),
  }
  switch (row.outcome) {
    case 'COMPLETE':
      return LakeRun.parse({ ...ended, outcome: 'COMPLETE' })
    case 'INTERRUPTED':
      return LakeRun.parse({
        ...ended,
        outcome: 'INTERRUPTED',
        stoppedBy:
          reader.records && row.stoppedByName !== null ? { name: row.stoppedByName } : null,
      })
    case 'ERROR':
      return LakeRun.parse({
        ...ended,
        outcome: 'ERROR',
        code: row.code,
        ...stopOf(row, reader),
        retryAt: row.retryAt?.toISOString() ?? null,
      })
    default:
      return row.outcome satisfies never
  }
}
