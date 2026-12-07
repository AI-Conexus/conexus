import type { LakeCopyRunTable, LakeTableProgress } from '@conexus/hub-api'
import { LakeRun, LakeRunMachine, LakeTableName, SystemMessage } from '@conexus/hub-api'
import { getTableColumns } from 'drizzle-orm'
import type { CopyTasks, Where } from '../../platform/aws.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { memberNameColumn } from '../identity/public.ts'
import { CopyTaskProgress } from './lake-task.ts'
import { lakeRun } from './tables.ts'

export const RUN_COLUMNS = {
  ...getTableColumns(lakeRun),
  stoppedByName: memberNameColumn(lakeRun.companyId, lakeRun.stoppedBy),
}

type RunRow = typeof lakeRun.$inferSelect & Readonly<{ stoppedByName: string | null }>

/** What a round carried: the sums of its tables' counts, or one table's own, and whether the read was whole. */
export type RunCarried = Readonly<{ read: number; written: number; whole: boolean }>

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
 * round nobody watches sends the database nothing (data D27). Call it outside a transaction. A task
 * of an image that writes no object reads as queued, then as unknown.
 */
export async function progressOf(
  deps: ProgressDeps,
  where: Where | null,
  run: Pick<RunRow, 'id' | 'startedAt' | 'endedAt'>,
): Promise<ProgressOf> {
  if (where === null || run.endedAt !== null) return unknown
  const read = await deps.tasks.progress(where, run.id)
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
 * where no table has a time; copied; stopped half way; never reached.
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
 * A round as the contract states it, the one place a `lake_run` row becomes a `LakeRun` (C21): open
 * is `RUNNING`; a closed one carries its counts, and an error its code, its table and the answer of
 * the system.
 */
export function runViewOf(
  row: RunRow,
  carried: RunCarried,
  progress: LakeTableProgress | null = null,
): LakeRun {
  const base = { id: row.id, startedAt: row.startedAt.toISOString(), whole: carried.whole }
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
        stoppedBy: row.stoppedByName === null ? null : { name: row.stoppedByName },
      })
    case 'ERROR':
      return LakeRun.parse({
        ...ended,
        outcome: 'ERROR',
        code: row.code,
        failedTable: row.failedTable === null ? null : LakeTableName.parse(row.failedTable),
        system:
          row.systemStatus === null && row.systemCode === null && row.systemMessage === null
            ? null
            : SystemMessage.parse({
                status: row.systemStatus,
                code: row.systemCode,
                message: row.systemMessage,
              }),
      })
    default:
      return row.outcome satisfies never
  }
}
