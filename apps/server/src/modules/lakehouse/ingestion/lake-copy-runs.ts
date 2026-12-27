import type {
  CompanyId,
  ConnectionId,
  LakeCopyRunTable,
  LocalizedText,
  PersonId,
} from '@conexus/contracts'
import { LakeCopyRun, LakeTableId, LakeTableName } from '@conexus/contracts'
import { and, desc, eq } from 'drizzle-orm'
import { readsTable } from '../../../platform/identity/index.ts'
import { besideRounds } from './lake-close.ts'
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
  toldOfRound,
} from './lake-run-view.ts'
import { lakeRun } from './schema.ts'

type Deps = Pick<LakeCopyDeps, 'database' | 'identity' | 'log' | 'tasks' | 'now' | 'runs'>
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
    const beside = await besideRounds(tx, at.companyId, runs)
    return {
      reader,
      readable: reader.copied.filter((row) => readsTable(reader.read, LakeTableId.parse(row.id))),
      runs: runs.filter(toldOfRound(reader, beside.carried)),
      ...beside,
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

/**
 * The tables the round carried that are no longer marked, named by what the round kept, for whoever
 * reads the whole lake: an owner or an administrator (card #2475).
 */
function unmarkedIn(stored: Stored, declared: Declared, carried: Stored['carried']): Table[] {
  if (stored.reader.read.kind !== 'ALL') return []
  const marked = new Set(stored.reader.copied.map((table) => table.id))
  return carried.flatMap((row) => {
    const { tableId, tableName, sourceTable, tableLabel } = row
    if (marked.has(tableId) || tableName === null || tableLabel === null) return []
    const declaration = declared.find((each) => each.source === sourceTable)
    return {
      id: LakeTableId.parse(tableId),
      name: LakeTableName.parse(tableName),
      label: declaration?.label ?? { 'pt-BR': tableLabel, en: tableLabel },
    }
  })
}

function closedRun(
  stored: Stored,
  declared: Declared,
  marked: readonly Table[],
  run: Stored['runs'][number],
) {
  const carried = stored.carried.filter((row) => row.runId === run.id)
  const tables = [...marked, ...unmarkedIn(stored, declared, carried)]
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
  // Who reads none of the connection's tables is told of no round.
  if (stored.reader.read.kind !== 'ALL' && stored.readable.length === 0) return []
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
    if (run.endedAt !== null) return closedRun(stored, declared, tables, run)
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
