import type { CompanyId, ConnectionId, LakeCopyRunTable, PersonId } from '@conexus/hub-api'
import { LakeCopyRun, LakeTableId, LakeTableName } from '@conexus/hub-api'
import { desc, eq, inArray } from 'drizzle-orm'
import { readsTable } from '../identity/public.ts'
import { lakeOf } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import type { ProgressOf } from './lake-run-view.ts'
import { closedTableState, progressOf, RUN_COLUMNS, runViewOf } from './lake-run-view.ts'
import { lakeRun, lakeTable, lakeTableRun } from './tables.ts'

type Deps = Pick<LakeCopyDeps, 'database' | 'identity' | 'log' | 'tasks' | 'now'>
type Asked = Readonly<{ person: PersonId; companyId: CompanyId; connectionId: ConnectionId }>
/** The connector's declared tables, in the order a round copies them. */
type Declared = readonly Readonly<{ source: string; label: string }>[]

function storedOf(deps: Deps, at: Asked) {
  const who = { personId: at.person, companyId: at.companyId }
  return deps.identity.readAs(who, 'readConnections', async (tx, proof) => {
    const copied = await tx
      .select({ id: lakeTable.id, source: lakeTable.sourceTable, name: lakeTable.name })
      .from(lakeTable)
      .where(eq(lakeTable.connectionId, at.connectionId))
    const read = await deps.identity.mayReadTables(
      tx,
      proof,
      copied.map((row) => LakeTableId.parse(row.id)),
    )
    const runs = await tx
      .select(RUN_COLUMNS)
      .from(lakeRun)
      .where(eq(lakeRun.connectionId, at.connectionId))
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
      all: read.kind === 'ALL',
      readable: copied.filter((row) => readsTable(read, LakeTableId.parse(row.id))),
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
  }
}

function closedRun(stored: Stored, tables: readonly Table[], run: Stored['runs'][number]) {
  const carried = stored.carried.filter((row) => row.runId === run.id)
  const timed = carried.some((row) => row.startedAt !== null)
  // A failure on a table the viewer does not read keeps its name and the system's words (S10).
  const hidden = !stored.all && !stored.readable.some((table) => table.name === run.failedTable)
  const shown =
    hidden && run.failedTable !== null
      ? { ...run, failedTable: null, systemStatus: null, systemCode: null, systemMessage: null }
      : run
  const rows = tables.flatMap((table) => {
    const own = carried.find((row) => row.tableId === table.id)
    if (own === undefined) return []
    const state = closedTableState(run.failedTable, timed, { ...own, name: table.name })
    return {
      row: own,
      table: {
        ...table,
        state,
        read: state === 'NOT_REACHED' ? null : own.read,
        startedAt: own.startedAt?.toISOString() ?? null,
        endedAt: own.endedAt?.toISOString() ?? null,
      },
    }
  })
  const sums = {
    read: rows.reduce((sum, { row }) => sum + row.read, 0),
    written: rows.reduce((sum, { row }) => sum + row.written, 0),
    whole: run.whole,
  }
  return {
    run: runViewOf(shown, sums),
    tables: carried.length === 0 ? null : rows.map(({ table }) => table),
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
      run: runViewOf(run, { read: 0, written: 0, whole: run.whole }),
      tables: tables.map((table) => openTable(table, progress)),
    }
  })
  return LakeCopyRun.array().parse(await Promise.all(rounds))
}
