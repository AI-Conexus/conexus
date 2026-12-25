import type {
  CompanyId,
  ConnectionId,
  LakeCopyRunTable,
  LocalizedText,
  PersonId,
} from '@conexus/hub-api'
import { LakeCopyRun, LakeTableId, LakeTableName } from '@conexus/hub-api'
import { and, desc, eq, inArray } from 'drizzle-orm'
import { readsTable } from '../identity/public.ts'
import { lakeOf } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import type { ProgressOf } from './lake-run-view.ts'
import {
  askedFor,
  closedTableState,
  progressOf,
  RUN_COLUMNS,
  readerOf,
  runViewOf,
  sumsOf,
} from './lake-run-view.ts'
import { lakeRun, lakeTableRun } from './tables.ts'

type Deps = Pick<LakeCopyDeps, 'database' | 'identity' | 'log' | 'tasks' | 'now'>
type Asked = Readonly<{ person: PersonId; companyId: CompanyId; connectionId: ConnectionId }>
/** The connector's declared tables, in the order a round copies them. */
type Declared = readonly Readonly<{ source: string; label: LocalizedText }>[]

function storedOf(deps: Deps, at: Asked) {
  const who = { personId: at.person, companyId: at.companyId }
  return deps.identity.readAs(who, 'readConnections', async (tx, proof) => {
    const reader = await readerOf(deps.identity, tx, proof, at.connectionId)
    const runs = await tx
      .select(RUN_COLUMNS)
      .from(lakeRun)
      .where(and(eq(lakeRun.connectionId, at.connectionId), eq(lakeRun.discovery, false)))
      .orderBy(desc(lakeRun.startedAt))
    const carried =
      runs.length === 0
        ? []
        : await tx
            .select()
            .from(lakeTableRun)
            .where(
              inArray(
                lakeTableRun.runId,
                runs.map((run) => run.id),
              ),
            )
    const open = runs.some((run) => run.endedAt === null)
    const lake = open ? await lakeOf(tx, at.companyId) : null
    return {
      reader,
      readable: reader.copied.filter((row) => readsTable(reader.read, LakeTableId.parse(row.id))),
      runs,
      carried,
      where: lake?.where ?? null,
    }
  })
}

type Stored = Awaited<ReturnType<typeof storedOf>>
type Table = Pick<LakeCopyRunTable, 'id' | 'name' | 'label'>

function openTable(table: Table, progress: ProgressOf) {
  const said = progress(table.name)
  return {
    ...table,
    state: said?.state ?? null,
    read: said === null || said.state === 'QUEUED' ? null : said.read,
    startedAt: said?.startedAt ?? null,
    endedAt: said?.endedAt ?? null,
    totals: null,
  }
}

function totalsOf({ sourceBefore, sourceAfter, sourceLake }: Stored['carried'][number]) {
  if (sourceBefore === null || sourceAfter === null || sourceLake === null) return null
  return { before: sourceBefore, after: sourceAfter, lake: sourceLake }
}

function closedRun(stored: Stored, tables: readonly Table[], run: Stored['runs'][number]) {
  const carried = stored.carried.filter((row) => row.runId === run.id)
  const timed = carried.some((row) => row.startedAt !== null)
  const rows = tables.flatMap((table) => {
    const own = carried.find((row) => row.tableId === table.id)
    if (own === undefined) return []
    const state = closedTableState(run.failedTable, timed, { ...own, name: table.name })
    return {
      ...table,
      state,
      read: state === 'NOT_REACHED' ? null : own.read,
      startedAt: own.startedAt?.toISOString() ?? null,
      endedAt: own.endedAt?.toISOString() ?? null,
      totals: totalsOf(own),
    }
  })
  const sums = sumsOf(run, stored.carried, new Set(tables.map((table) => table.id)))
  return {
    run: runViewOf(run, sums, stored.reader),
    tables: carried.length === 0 ? null : rows,
  }
}

/**
 * The rounds of a connection's copy that its close keeps, newest first, each with the tables the
 * viewer reads. The caller has admitted the person to the connection.
 */
export async function lakeCopyRunsOf(
  deps: Deps,
  at: Asked,
  declared: Declared,
): Promise<LakeCopyRun[]> {
  const stored = await storedOf(deps, at)
  const tables = declared.flatMap((declaration) => {
    const own = stored.readable.find((table) => table.source === declaration.source)
    if (own === undefined) return []
    return {
      id: LakeTableId.parse(own.id),
      name: LakeTableName.parse(own.name),
      label: declaration.label,
    }
  })
  const rounds = stored.runs.map(async (run) => {
    if (run.endedAt !== null) return closedRun(stored, tables, run)
    const progress = await progressOf(deps, stored.where, run)
    return {
      run: runViewOf(run, { read: 0, written: 0, whole: run.whole }, stored.reader),
      tables: tables
        .filter((table) => askedFor(run, table.name))
        .map((table) => openTable(table, progress)),
    }
  })
  return LakeCopyRun.array().parse(await Promise.all(rounds))
}
