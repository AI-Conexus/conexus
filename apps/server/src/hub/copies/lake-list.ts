import type { CompanyId, LakeRun, LakeTableMissing, PersonId } from '@conexus/hub-api'
import {
  ConnectionId,
  LakeTableId,
  LakeTableSummary,
  listLakeTableRuns,
  listLakeTables,
} from '@conexus/hub-api'
import {
  and,
  arrayContains,
  desc,
  eq,
  getTableColumns,
  gte,
  inArray,
  isNull,
  or,
  sql,
} from 'drizzle-orm'
import type { FastifyInstance } from 'fastify'
import type { ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { answer, serve } from '../../platform/http.ts'
import { readsRecords, readsTable } from '../identity/public.ts'
import { besideRounds, lakeOf } from './lake-close.ts'
import type { LakeCopyDeps } from './lake-copy.ts'
import { CREATED_COLUMNS, createdOf, StoredColumns } from './lake-marked.ts'
import type { ProgressOf } from './lake-run-view.ts'
import {
  askedFor,
  carriedTable,
  progressOf,
  RUN_COLUMNS,
  readerOf,
  tableRunViewOf,
} from './lake-run-view.ts'
import { lakeCopy, lakeRun, lakeTable, lakeTableRun, stillMarked } from './tables.ts'

type Viewer = Readonly<{ person: PersonId; companyId: CompanyId }>
type Deps = Pick<
  LakeCopyDeps,
  'database' | 'identity' | 'source' | 'log' | 'tasks' | 'now' | 'runs'
>
type Found = Extract<Awaited<ReturnType<Deps['source']['connection']>>, { kind: 'FOUND' }>

function whoOf(viewer: Viewer) {
  return { personId: viewer.person, companyId: viewer.companyId }
}

/** The newest round each of these tables was asked for (`askedFor`), by the database. */
function latestRounds(tx: ReadTx, tables: string[]) {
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

async function storedColumnsOf(tx: ReadTx, tables: string[]) {
  // Not asked at all for no table: the catalog names none, and its read carries no column.
  if (tables.length === 0) return new Map<string, unknown>()
  const rows = await tx
    .select({ id: lakeTable.id, columns: lakeTable.columns })
    .from(lakeTable)
    .where(inArray(lakeTable.id, tables))
  return new Map(rows.map((row) => [row.id, row.columns]))
}

/** Which tables' columns a reader shows, by name: the rest are not read from the database. */
type ColumnsOf = (table: string) => boolean

function storedOf(deps: Deps, viewer: Viewer, columnsOf: ColumnsOf) {
  return deps.identity.readAs(whoOf(viewer), 'readConnections', async (tx, proof) => {
    const copied = await tx
      .select({
        id: lakeTable.id,
        connectionId: lakeTable.connectionId,
        source: lakeTable.sourceTable,
        name: lakeTable.name,
        rows: lakeTable.rows,
        bytes: lakeTable.bytes,
        ...CREATED_COLUMNS,
        markedAt: lakeTable.markedAt,
        interval: lakeCopy.interval,
        startDate: lakeCopy.startDate,
        next: lakeCopy.nextDueAt,
        fullDue: lakeCopy.fullDueAt,
        sourceState: lakeTable.sourceState,
      })
      .from(lakeTable)
      .innerJoin(
        lakeCopy,
        and(
          eq(lakeCopy.companyId, lakeTable.companyId),
          eq(lakeCopy.connectionId, lakeTable.connectionId),
        ),
      )
      .where(stillMarked)
    const read = await deps.identity.mayReadTables(
      tx,
      proof,
      copied.map((row) => LakeTableId.parse(row.id)),
    )
    const marked = copied.filter((row) => readsTable(read, LakeTableId.parse(row.id)))
    const runs = await tx
      .select(RUN_COLUMNS)
      .from(lakeRun)
      .where(
        inArray(
          lakeRun.id,
          latestRounds(
            tx,
            marked.map((row) => row.id),
          ),
        ),
      )
      .orderBy(desc(lakeRun.startedAt))
    const shown = marked.filter((row) => columnsOf(row.name)).map((row) => row.id)
    const columns = await storedColumnsOf(tx, shown)
    const beside = await besideRounds(tx, viewer.companyId, runs)
    const reader = { read, records: readsRecords(proof), copied }
    return { reader, marked, columns, runs, ...beside }
  })
}

type Stored = Awaited<ReturnType<typeof storedOf>>

/** The open rounds' progress by round, one read per connection the viewer sees, all at once. */
async function progressByRun(deps: Deps, stored: Stored) {
  const seen = new Set(stored.marked.map((row) => row.connectionId))
  const read = stored.runs
    .filter((run) => run.endedAt === null && seen.has(run.connectionId))
    .map(async (run) => [run.id, await progressOf(deps, stored.where, run)] as const)
  return new Map(await Promise.all(read))
}

/** What the last dictionary read found missing, said as the screen needs it; null once it is back. */
function missingOf(
  row: Stored['marked'][number],
  declaration: Found['tables'][number],
  found: Found,
): LakeTableMissing | null {
  if (row.sourceState !== 'MISSING') return null
  const parent = found.tables.find((each) => each.source === declaration.removesFrom)
  if (parent === undefined) return { kind: 'TABLE' }
  return { kind: 'LIST', parent: parent.label, weekly: row.fullDue !== null }
}

function summaryOf(
  stored: Stored,
  progress: ReadonlyMap<string, ProgressOf>,
  row: Stored['marked'][number],
  found: Found,
) {
  const declaration = found.tables.find((each) => each.source === row.source)
  if (declaration === undefined) return undefined
  const run = stored.runs.find(
    (each) => each.connectionId === row.connectionId && askedFor(each, row.name),
  )
  const own = stored.carried.find((each) => each.runId === run?.id && each.tableId === row.id)
  const copied = stored.reader.copied.filter((each) => each.connectionId === row.connectionId)
  return LakeTableSummary.parse({
    id: row.id,
    connection: { id: row.connectionId, name: found.name, connector: found.connector },
    name: row.name,
    label: declaration.label,
    description: declaration.description,
    source: row.source,
    mode: declaration.mode,
    interval: row.interval,
    startDate: declaration.limited ? row.startDate : null,
    rows: row.rows,
    bytes: row.bytes,
    created: createdOf(row),
    columns: StoredColumns.parse(stored.columns.get(row.id) ?? []).map((column) => ({
      ...column,
      description: declaration.columnDescription(column),
    })),
    missing: missingOf(row, declaration, found),
    lastRun:
      run === undefined || !carriedTable(run, own, row)
        ? null
        : tableRunViewOf(
            run,
            own ?? { read: 0, written: 0, whole: run.whole },
            row,
            { ...stored.reader, copied },
            progress.get(run.id)?.(row.name) ?? null,
          ),
    next: row.next === null ? null : row.next.toISOString(),
  })
}

/**
 * A round that stopped before its table gave a result (an error, an interruption) or is still open
 * has no `lake_table_run` row of that table, yet it is the table's round: it stopped in this table, or
 * in none (the task was lost, the Hub stopped it). A completed round without the table's row is not
 * its round (`carriedTable`). Its mark bounds how far back such rounds count.
 */
function carriedRunsOf(deps: Deps, viewer: Viewer, tableId: LakeTableId) {
  return deps.identity.readAs(whoOf(viewer), 'readConnections', async (tx, proof) => {
    const [table] = await tx
      .select({
        connectionId: lakeTable.connectionId,
        name: lakeTable.name,
        since: lakeTable.markedAt,
      })
      .from(lakeTable)
      .innerJoin(
        lakeCopy,
        and(
          eq(lakeCopy.companyId, lakeTable.companyId),
          eq(lakeCopy.connectionId, lakeTable.connectionId),
        ),
      )
      .where(and(eq(lakeTable.id, tableId), stillMarked))
    // A round that carried this table may have stopped on another of the same connection.
    const reader =
      table && (await readerOf(deps.identity, tx, proof, ConnectionId.parse(table.connectionId)))
    // A table the person does not read is the same not-found as one that does not exist (S10).
    if (table === undefined || reader === undefined || !readsTable(reader.read, tableId))
      throw new Failure('NOT_FOUND', { details: { reason: 'TABLE' } })
    const carried = await tx
      .select({ run: RUN_COLUMNS, ...getTableColumns(lakeTableRun) })
      .from(lakeTableRun)
      .innerJoin(lakeRun, eq(lakeRun.id, lakeTableRun.runId))
      .where(eq(lakeTableRun.tableId, tableId))
    const stopped = await tx
      .select(RUN_COLUMNS)
      .from(lakeRun)
      .where(
        and(
          eq(lakeRun.connectionId, table.connectionId),
          or(isNull(lakeRun.outcome), inArray(lakeRun.outcome, ['ERROR', 'INTERRUPTED'])),
          or(isNull(lakeRun.endedAt), gte(lakeRun.endedAt, table.since)),
          or(isNull(lakeRun.failedTable), eq(lakeRun.failedTable, table.name)),
          or(isNull(lakeRun.onlyTables), arrayContains(lakeRun.onlyTables, [table.name])),
        ),
      )
    const own = new Set(carried.map(({ run }) => run.id))
    const runs = [
      ...carried.map(({ run, ...counts }) => ({ run, counts })),
      ...stopped
        .filter((run) => !own.has(run.id))
        .map((run) => ({ run, counts: { read: 0, written: 0, whole: run.whole } })),
    ].sort((a, b) => b.run.startedAt.getTime() - a.run.startedAt.getTime())
    const open = runs.some(({ run }) => run.endedAt === null)
    const lake = open ? await lakeOf(tx, viewer.companyId) : null
    return { reader, name: table.name, runs, where: lake?.where ?? null }
  })
}

async function runsOf(deps: Deps, viewer: Viewer, tableId: LakeTableId): Promise<LakeRun[]> {
  const { reader, name, runs, where } = await carriedRunsOf(deps, viewer, tableId)
  return Promise.all(
    runs.map(async ({ run, counts }) => {
      const progress = await progressOf(deps, where, run)
      return tableRunViewOf(run, counts, { name }, reader, progress(name))
    }),
  )
}

async function foundOf(deps: Deps, viewer: Viewer, connectionId: ConnectionId) {
  const found = await deps.source.connection({ companyId: viewer.companyId, connectionId })
  return found.kind === 'FOUND' ? found : null
}

function byConnectionThenName(a: LakeTableSummary, b: LakeTableSummary): number {
  return (
    a.connection.name.localeCompare(b.connection.name) ||
    a.connection.id.localeCompare(b.connection.id) ||
    a.name.localeCompare(b.name)
  )
}

/**
 * The company's lake tables, for the page Dados: the copies the viewer reads (an owner and an
 * administrator every one, anyone else those granted to them), and the rounds of one table.
 */
export function createLakeList(deps: Deps) {
  /** A summary's `columns` are empty for a table `columnsOf` leaves out. */
  async function tables(
    viewer: Viewer,
    columnsOf: ColumnsOf = () => true,
  ): Promise<LakeTableSummary[]> {
    const stored = await storedOf(deps, viewer, columnsOf)
    const progress = await progressByRun(deps, stored)
    const summaries: LakeTableSummary[] = []
    const seen = new Map<string, Found | null>()
    for (const row of stored.marked) {
      const connectionId = ConnectionId.parse(row.connectionId)
      if (!seen.has(connectionId)) seen.set(connectionId, await foundOf(deps, viewer, connectionId))
      const found = seen.get(connectionId)
      if (!found) continue
      const summary = summaryOf(stored, progress, row, found)
      if (summary !== undefined) summaries.push(summary)
      else
        deps.log.error(
          { companyId: viewer.companyId, connectionId: row.connectionId, tableId: row.id },
          'COPY_TABLE_UNDECLARED',
        )
    }
    return summaries.sort(byConnectionThenName)
  }

  function routes(app: FastifyInstance) {
    serve(app, listLakeTables, async ({ person, params }) =>
      answer(await tables({ person: person.id, companyId: params.companyId })),
    )
    serve(app, listLakeTableRuns, async ({ person, params }) =>
      answer(
        await runsOf(deps, { person: person.id, companyId: params.companyId }, params.tableId),
      ),
    )
  }

  return Object.freeze({
    tables,
    runsOf: (viewer: Viewer, id: LakeTableId) => runsOf(deps, viewer, id),
    routes,
  })
}
