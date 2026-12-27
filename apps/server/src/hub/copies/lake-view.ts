import type { CompanyId, ConnectionId, LakeRun } from '@conexus/hub-api'
import { LakeTableId, LakeTableName, LakeTablesOfConnection, SourceTableId } from '@conexus/hub-api'
import { and, desc, eq, inArray, or } from 'drizzle-orm'
import type { Database, ReadTx } from '../../platform/database.ts'
import type { CopyConnection, CopySource } from '../connectors/public.ts'
import type { TablesRead } from '../identity/public.ts'
import { readsTable } from '../identity/public.ts'
import type { CompanyScope } from './lake-close.ts'
import { lakeOf } from './lake-close.ts'
import { copyStateOf } from './lake-copy-rows.ts'
import type { ProgressDeps, ProgressOf, Reader } from './lake-run-view.ts'
import {
  askedFor,
  carriedTable,
  latestRounds,
  progressOf,
  RUN_COLUMNS,
  runViewOf,
  tableRunViewOf,
  toldOfRound,
} from './lake-run-view.ts'
import { dictionaryAnswer, isFirstLoad } from './lake-spec.ts'
import { lakeCopy, lakeRun, lakeTable, lakeTableRun, stillMarked } from './tables.ts'

export type ViewDeps = ProgressDeps & { database: Database; source: CopySource }
export type OfConnection = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>
/** The connection a list is made for: its connector, name and declared tables. */
export type Listed = Omit<Extract<CopyConnection, { kind: 'FOUND' }>, 'kind'>

/**
 * The rounds the connection's page shows, the last of the connection and of each marked table, with
 * the rows of those rounds.
 */
async function shownRounds(
  tx: ReadTx,
  connectionId: ConnectionId,
  tables: readonly Readonly<{ id: string; name: string }>[],
) {
  // Only the rounds shown: a round's row holds the samples of its machine.
  const ofConnection = tx
    .select({ id: lakeRun.id })
    .from(lakeRun)
    .where(and(eq(lakeRun.connectionId, connectionId), eq(lakeRun.discovery, false)))
    .orderBy(desc(lakeRun.startedAt))
    .limit(1)
  const ofTables = latestRounds(
    tx,
    tables.map((table) => table.id),
  )
  const runs = await tx
    .select(RUN_COLUMNS)
    .from(lakeRun)
    .where(or(inArray(lakeRun.id, ofConnection), inArray(lakeRun.id, ofTables)))
    .orderBy(desc(lakeRun.startedAt))
  // Each table's last round, which is not the connection's when that one was of new tables alone.
  const lastOf = new Map(
    tables.map((table) => [table.id, runs.find((each) => askedFor(each, table.name))]),
  )
  const carried =
    runs.length === 0
      ? []
      : await tx
          .select({
            runId: lakeTableRun.runId,
            tableId: lakeTableRun.tableId,
            read: lakeTableRun.read,
            written: lakeTableRun.written,
            whole: lakeTableRun.whole,
            applied: lakeTableRun.applied,
          })
          .from(lakeTableRun)
          .where(
            inArray(
              lakeTableRun.runId,
              runs.map((run) => run.id),
            ),
          )
  return { runs, lastOf, carried }
}

async function stored(database: Database, scope: CompanyScope, at: OfConnection) {
  return database.read(scope, async (tx) => {
    const lake = await lakeOf(tx, at.companyId)
    const [copy] = await tx
      .select({
        interval: lakeCopy.interval,
        startDate: lakeCopy.startDate,
        fullRead: lakeCopy.fullRead,
        fullDueAt: lakeCopy.fullDueAt,
        nextDueAt: lakeCopy.nextDueAt,
        retryDueAt: lakeCopy.retryDueAt,
      })
      .from(lakeCopy)
      .where(eq(lakeCopy.connectionId, at.connectionId))
    const named = await tx.select({ name: lakeTable.name }).from(lakeTable)
    const tables = await tx
      .select({
        id: lakeTable.id,
        source: lakeTable.sourceTable,
        name: lakeTable.name,
        lastRunId: lakeTable.lastRunId,
        markedAt: lakeTable.markedAt,
        place: lakeTable.place,
        headerChange: lakeTable.headerChange,
      })
      .from(lakeTable)
      .where(and(eq(lakeTable.connectionId, at.connectionId), stillMarked))
    const rounds = await shownRounds(tx, at.connectionId, tables)
    const taken = named.map((row) => row.name.toLowerCase())
    return { lake, copy, taken, tables, ...rounds }
  })
}

/** The earliest of the times the clock keeps for a copy (`lake-clock.ts`); none is set for a manual one. */
function earliestDue(copy: Awaited<ReturnType<typeof stored>>['copy']): Date | undefined {
  const due = [copy?.nextDueAt, copy?.fullDueAt, copy?.retryDueAt].filter((at) => at != null)
  return due.toSorted((a, b) => a.getTime() - b.getTime())[0]
}

/**
 * What the copy was set to, and `saved`, what a save is compared against: the same reading, with only
 * the tables the viewer reads. Every part null on a connection where nobody chose.
 */
function settingsOf(row: Awaited<ReturnType<typeof stored>>, read: TablesRead, database: boolean) {
  const { interval, startDate, fullRead, tables } = copyStateOf(row.copy, row.tables, database)
  const readable = new Set(
    row.tables
      .filter((table) => readsTable(read, LakeTableId.parse(table.id)))
      .map((table) => table.source),
  )
  return {
    ...{ interval, startDate, fullRead },
    nextFull: interval === null ? null : (row.copy?.fullDueAt?.toISOString() ?? null),
    next: interval === null ? null : (earliestDue(row.copy)?.toISOString() ?? null),
    saved: {
      ...{ interval, startDate, fullRead },
      tables: tables.filter((table) => readable.has(table.source)),
    },
  }
}

/**
 * The rows the viewer is told of: who reads none of the connection's tables is told no fact of its
 * copy, neither what it was set to nor its rounds.
 */
function toldTo(row: Awaited<ReturnType<typeof stored>>, read: TablesRead) {
  const reads = row.tables.some((table) => readsTable(read, LakeTableId.parse(table.id)))
  if (read.kind === 'ALL' || reads) return row
  return { ...row, copy: undefined, runs: [], lastOf: new Map<string, undefined>() }
}

function sumOf(carried: readonly { read: number; written: number }[]) {
  return {
    read: carried.reduce((sum, each) => sum + each.read, 0),
    written: carried.reduce((sum, each) => sum + each.written, 0),
  }
}

/** What of a connection the viewer is told, before the connection's own tables are known. */
type Viewing = Pick<Reader, 'read' | 'records'> &
  /** False on a save's answer: an open round's progress is not asked of AWS (card #2423). */
  Readonly<{ askProgress?: boolean }>

type LastRound = Readonly<{
  row: Awaited<ReturnType<typeof stored>>
  viewing: Viewing
  progress: ProgressOf
}>

/** The last round as the viewer reads it: of one marked table, or of the connection, counting only the tables they read. */
function lastRunOf(
  { row, viewing, progress }: LastRound,
  table?: Readonly<{ id: string; name: string; markedAt: Date }>,
): LakeRun | null {
  const reader = { ...viewing, copied: row.tables }
  const run =
    table === undefined ? row.runs.find(toldOfRound(reader, row.carried)) : row.lastOf.get(table.id)
  if (run === undefined) return null
  const { read } = viewing
  const inRun = row.carried.filter((each) => each.runId === run.id)
  const own = inRun.find((each) => each.tableId === table?.id)
  if (own !== undefined && table !== undefined) return tableRunViewOf(run, own, table, reader)
  if (table !== undefined && !carriedTable(run, own, table)) return null
  const summed =
    table === undefined
      ? inRun.filter((each) => readsTable(read, LakeTableId.parse(each.tableId)))
      : []
  const carried = { ...sumOf(summed), whole: run.whole }
  return table === undefined
    ? runViewOf(run, carried, reader)
    : tableRunViewOf(run, carried, table, reader, progress(table.name))
}

type Names = Readonly<{
  deps: ViewDeps
  found: Listed
  /** The company's lake names, lower case, and each suggestion made for a table of the account. */
  taken: Set<string>
  /** The connection's copied tables the person reads, by source. */
  marked: ReadonlyMap<string, Readonly<{ name: string }>>
  declared: Listed['tables']
}>

function suggestedFor(names: Names, declaration: Listed['tables'][number]) {
  const { deps, found, taken } = names
  const name = deps.source.suggestedName({
    connector: found.connector,
    table: declaration,
    connectionName: found.name,
    taken: (name) => taken.has(name.toLowerCase()),
  })
  // Two places may share a name: each of their tables gets its own suggestion.
  if (declaration.account === true) taken.add(name.toLowerCase())
  return LakeTableName.parse(name)
}

function dictionaryView(
  read: Awaited<ReturnType<CopySource['storedCounts']>>['read'],
  { source, account }: Listed['tables'][number],
) {
  const answer = dictionaryAnswer(read, source)
  if (answer.kind !== 'FOUND') return { kind: answer.kind }
  // The kept dictionary answers how many columns; an account's live one, the columns themselves.
  const { columns } = answer
  const found = {
    kind: answer.kind,
    columns: typeof columns === 'number' ? columns : columns.length,
  }
  if (account !== true || typeof columns === 'number') return found
  const skipped = read.kind === 'READ' ? read.skipped?.get(source) : undefined
  const names = columns.map(({ name }) => name)
  return { ...found, names, ...(skipped === undefined ? {} : { skipped }) }
}

/** The lake name of the table a removal list comes with, as this read shows that table. */
function comesWith(names: Names, removesFrom: string | null) {
  const table = names.declared.find((each) => each.source === removesFrom)
  if (table === undefined) return null
  const own = names.marked.get(table.source)
  return own === undefined ? suggestedFor(names, table) : LakeTableName.parse(own.name)
}

/** A table's mark with its last round, or the name the Hub suggests for marking it. */
function copyOf(
  names: Parameters<typeof suggestedFor>[0],
  last: Parameters<typeof lastRunOf>[0],
  declaration: Listed['tables'][number],
  own: Awaited<ReturnType<typeof stored>>['tables'][number] | undefined,
) {
  if (own === undefined)
    return { kind: 'UNMARKED' as const, suggested: suggestedFor(names, declaration) }
  return {
    kind: 'MARKED' as const,
    name: LakeTableName.parse(own.name),
    lastRun: lastRunOf(last, own),
    firstLoad: isFirstLoad(own),
    ...(own.headerChange === null ? {} : { columnsChanged: own.headerChange }),
  }
}

/** An account's own tables are not kept, so its source is asked; every other list is the kept one. */
async function dictionaryRead(
  deps: ViewDeps,
  at: OfConnection,
  found: Listed,
  marked: Awaited<ReturnType<typeof stored>>['tables'],
) {
  if (found.account !== true) return deps.source.storedCounts(at)
  return { read: await deps.source.columns(at, { marked, onlyMarked: false }), kit: null }
}

/** The names of the tables the copy refuses, only for who reads every table. */
function refusedNamesOf(read: Viewing['read'], uncopyable: Listed['uncopyable']) {
  return read.kind === 'ALL' && uncopyable !== undefined ? { uncopyable } : {}
}

/**
 * The connection's tables as the window and the section read them: the kit's
 * declaration passed through the contract's schema, what the kept dictionary says of each (its
 * column count, that it has no such table, or no answer), the company's names for each suggestion, and the copy's marks with the
 * last round. Read in the company's own login; the caller has admitted the person and says which
 * tables they read. Who does not read every table gets only the copied ones they read, a last
 * round that counts only those, and no name of a table the copy refuses. A source the copy cannot
 * read lists only the copied ones too.
 */
export async function lakeTablesOf(
  deps: ViewDeps,
  scope: CompanyScope,
  at: OfConnection,
  found: Listed,
  viewing: Viewing,
): Promise<LakeTablesOfConnection> {
  const { read } = viewing
  const { unavailable } = found
  const row = toldTo(await stored(deps.database, scope, at), read)
  const { uncopyable } = found
  const empty = { ...settingsOf(row, read, uncopyable !== undefined), lastRun: null }
  const unread = { ...empty, dictionary: null }
  if (unavailable) {
    const lake = { kind: 'UNAVAILABLE', reason: unavailable }
    return LakeTablesOfConnection.parse({ lake, ...unread, tables: [] })
  }
  const [latest] = row.runs
  const [{ read: dictionary, kit }, progress] = await Promise.all([
    dictionaryRead(deps, at, found, row.tables),
    latest === undefined
      ? Promise.resolve<ProgressOf>(() => null)
      : progressOf(deps, row.lake?.where ?? null, latest, { ask: viewing.askProgress ?? true }),
  ])
  const marked = new Map(
    row.tables
      .filter((table) => readsTable(read, LakeTableId.parse(table.id)))
      .map((table) => [table.source, table]),
  )
  const offered = read.kind === 'ALL' && dictionary.kind !== 'NOT_SERVED'
  // The account's tables as the source lists them now, in place of what the copy kept of them.
  const fresh = (dictionary.kind === 'READ' ? dictionary.tables : undefined) ?? []
  const listed = new Set(fresh.map((each) => each.source))
  const tablesOf = [...found.tables.filter((each) => !listed.has(each.source)), ...fresh]
  const declared = offered ? tablesOf : tablesOf.filter((each) => marked.has(each.source))
  const taken = new Set(row.taken)
  const last = { row, viewing, progress }
  const names = { deps, found, taken, marked, declared }
  const tables = declared.map((declaration) => {
    const source = SourceTableId.parse(declaration.source)
    const own = marked.get(source)
    return {
      source,
      label: declaration.label,
      description: declaration.description,
      group: declaration.group,
      mode: declaration.mode,
      dictionary: dictionaryView(dictionary, declaration),
      limited: declaration.limited,
      ...(declaration.account === true ? { account: true } : {}),
      ...(declaration.keyless === true ? { keyless: true } : {}),
      comesWith: comesWith(names, declaration.removesFrom),
      copy: copyOf(names, last, declaration, own),
    }
  })
  const lake =
    dictionary.kind === 'NOT_SERVED'
      ? { kind: dictionary.kind, reason: dictionary.text }
      : { kind: row.lake?.ready === true ? 'READY' : 'NOT_READY' }
  return LakeTablesOfConnection.parse({
    lake,
    dictionary: kit,
    ...empty,
    ...(found.account === true
      ? { account: dictionary.kind === 'READ' ? 'LISTED' : 'UNANSWERED' }
      : {}),
    ...refusedNamesOf(read, uncopyable),
    tables,
    lastRun: lastRunOf(last),
  })
}
