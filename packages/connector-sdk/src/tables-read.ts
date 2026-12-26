import type { Operation } from './operation.ts'
import type {
  ConnectorTables,
  DiscoveredTable,
  SourceTable,
  TableColumn,
  TableDeclaration,
  TableFilter,
  TableReadFailed,
} from './tables.ts'
import { sourceOf } from './tables.ts'
import { isGone } from './tables-account.ts'
import type { PageAsk, TablePageRead, TableReach } from './tables-call.ts'
import {
  called,
  FIRST_PAGE_ROWS,
  PAGE_MISSING,
  PAGE_OUT_OF_ORDER,
  rowsAfter,
  UNREADABLE,
} from './tables-call.ts'
import { namedOf } from './tables-declared.ts'
import { operationPage } from './tables-operation.ts'
import { outOfOrder } from './tables-order.ts'
import type { LocalizedText } from './text.ts'
import { portugueseOf } from './text.ts'

/** A call of one reading of the source. */
type Ask = <I, O>(operation: Operation<I, O>, input: I) => ReturnType<typeof called<I, O>>

/** A login the source refused: every later call of the same reading answers it, unsent. */
function askingUntilRefused(reach: TableReach): Ask {
  let refused: TableReadFailed | undefined
  return async (operation, input) => {
    if (refused !== undefined) return refused
    const read = await called(reach, operation, input)
    if (read.kind === 'FAILED' && isRefusedLogin(read)) refused = read
    return read
  }
}

export function isRefusedLogin(failed: TableReadFailed): boolean {
  return failed.code === 'COPY_SOURCE_NEEDS_REAUTH'
}

type Discovered = Readonly<{
  found: ReadonlyMap<string, DiscoveredTable>
  failed: ReadonlyMap<string, TableReadFailed>
}>

async function discoveredOf(ask: Ask, tables: ConnectorTables): Promise<Discovered> {
  const found = new Map<string, DiscoveredTable>()
  const failed = new Map<string, TableReadFailed>()
  const { discover } = tables
  if (discover === undefined) return { found, failed }
  const wanted = [
    ...new Set(
      tables.declared.flatMap((table) =>
        table.columns.kind === 'DISCOVERED' && table.source.kind === 'TABLE'
          ? [table.source.table]
          : [],
      ),
    ),
  ]
  for (let at = 0; at < wanted.length; at += discover.tables) {
    const batch = wanted.slice(at, at + discover.tables)
    const read = await ask(discover.operation, { tables: batch })
    if (read.kind === 'READ') for (const table of read.value.tables) found.set(table.table, table)
    else for (const table of batch) failed.set(table, read)
  }
  return { found, failed }
}

type Listed = Readonly<{
  declaration: TableDeclaration
  columns: readonly TableColumn[] | null
  failed?: TableReadFailed
  /** Titled columns of an account table that the read leaves out. */
  skipped?: number
}>

/** A table found in the account asks its own columns of the account, read by the input that reads its rows (Airbyte's `DynamicSchemaLoader`). */
async function accountColumnsOf(
  ask: Ask,
  reach: TableReach,
  declaration: TableDeclaration,
): Promise<Listed | undefined> {
  const { source, columns } = declaration
  const account = reach.connector.tables?.account
  if (
    account === undefined ||
    source.kind !== 'OPERATION' ||
    source.id === undefined ||
    columns.kind !== 'DISCOVERED'
  )
    return undefined
  const read = await ask(account.columns, source.input)
  // A table refused alone is one the source no longer has.
  if (read.kind !== 'READ')
    return isGone(read)
      ? { declaration, columns: null }
      : { declaration, columns: null, failed: read }
  const kept = read.value.columns.filter(({ name }) => !columns.exclude.includes(name))
  // A key or a mode's column the account lacks would stop the read only at the lake.
  const names = new Set(kept.map(({ name }) => name))
  // Nor two that differ only in case, which the lake writes as one.
  const apart = new Set(kept.map(({ name }) => name.toLowerCase())).size === kept.length
  if (!apart || !namedOf(declaration).every((name) => names.has(name)))
    return { declaration, columns: null, failed: UNREADABLE }
  const { skipped } = read.value
  return { declaration, columns: kept, ...(skipped ? { skipped } : {}) }
}

function columnsOf(
  table: TableDeclaration,
  found: ReadonlyMap<string, DiscoveredTable>,
): readonly TableColumn[] | null {
  if (table.columns.kind === 'DECLARED')
    return table.columns.columns.map(({ name, type, description }) => ({
      name,
      type,
      description: description === null ? null : portugueseOf(description),
    }))
  const { exclude } = table.columns
  const discovered = found.get(sourceOf(table))
  return discovered === undefined
    ? null
    : discovered.columns.filter((column) => !exclude.includes(column.name))
}

/**
 * The one discovery: what the window lists (U8) and what `tap --discover` writes (U4). Null columns:
 * the dictionary did not answer, and `failed` says why when the source stopped the call; without it
 * the dictionary has no such table. A refused login ends the reading.
 */
export async function discoverTables(reach: TableReach): Promise<readonly Listed[]> {
  const { tables } = reach.connector
  if (tables === undefined) return []
  const ask = askingUntilRefused(reach)
  const { found, failed } = await discoveredOf(ask, tables)
  const listed: Listed[] = []
  for (const declaration of tables.declared) {
    const own = await accountColumnsOf(ask, reach, declaration)
    if (own !== undefined) {
      listed.push(own)
      continue
    }
    const columns = columnsOf(declaration, found)
    const stop = columns === null ? failed.get(sourceOf(declaration)) : undefined
    listed.push(
      stop === undefined ? { declaration, columns } : { declaration, columns, failed: stop },
    )
  }
  return listed
}

export type SourceServed =
  | Readonly<{ kind: 'SERVED' }>
  | Readonly<{ kind: 'NOT_SERVED'; reason: string; text: LocalizedText }>
  | Readonly<{ kind: 'UNKNOWN' }>
  | Readonly<{ kind: 'LOGIN_REFUSED'; failed: TableReadFailed }>

/** What a failed probe ends the asking with, or null to try the next one. */
function endedBy(failed: TableReadFailed): SourceServed | null {
  if (failed.code === 'COPY_SOURCE_REFUSED' || failed.code === 'COPY_SOURCE_UNREADABLE') return null
  return isRefusedLogin(failed) ? { kind: 'LOGIN_REFUSED', failed } : { kind: 'UNKNOWN' }
}

/**
 * Whether the copy can read this source. Only an answer a probe reads as proof decides: a probe the
 * source refused, or whose answer nothing reads, passes to the next one, and a source out of reach
 * ends the asking. Without proof it is `UNKNOWN`, never `NOT_SERVED`. A refused login ends the
 * reading: the caller asks nothing more of the source.
 */
export async function sourceServed(reach: TableReach): Promise<SourceServed> {
  const served = reach.connector.tables?.served
  if (served === undefined) return { kind: 'SERVED' }
  for (const probe of served.probes) {
    const read = await called(reach, probe.operation, {})
    if (read.kind === 'FAILED') {
      const ended = endedBy(read)
      if (ended === null) continue
      return ended
    }
    const verdict = probe.proves(read.value)
    if (verdict === null) continue
    if (verdict.kind === 'SERVED') return verdict
    const text = served.reasons[verdict.reason]
    if (text === undefined)
      throw new Error(`${reach.connector.id} declares no text for ${verdict.reason}`)
    return { ...verdict, text }
  }
  return { kind: 'UNKNOWN' }
}

/** The months a WINDOW table has rows in, as the source counts them: out-of-calendar ones included. */
export async function tableMonths(
  reach: TableReach & Readonly<{ table: TableDeclaration }>,
): Promise<Readonly<{ kind: 'MONTHS'; months: readonly string[] }> | TableReadFailed> {
  const { table } = reach
  const months = reach.connector.tables?.months
  if (table.mode.kind !== 'WINDOW' || table.source.kind !== 'TABLE' || months === undefined)
    throw new Error(`${table.name} is no window of a source table`)
  const read = await called(reach, months, { table: table.source.table, column: table.mode.column })
  return read.kind === 'READ' ? { kind: 'MONTHS', months: read.value.months } : read
}

/**
 * A CHANGED pass saves this ceiling, asked before its first page, not the latest value it read: a
 * row changed behind the key walk then comes again in the next pass (Airbyte's
 * `cursorUpperBoundQuery`). A connector's ceiling is the highest value not after the source's own
 * clock: one row dated ahead would hide every later change. Columns without the mode's one are a
 * source the copy cannot read.
 */
export async function tableCeiling(
  reach: TableReach & Readonly<{ table: TableDeclaration; columns: readonly TableColumn[] }>,
): Promise<Readonly<{ kind: 'CEILING'; value: string | null }> | TableReadFailed> {
  const { table, columns } = reach
  const { mode } = table
  const ceiling = reach.connector.tables?.ceiling
  if (table.source.kind !== 'TABLE' || ceiling === undefined || mode.kind !== 'CHANGED')
    throw new Error(`${table.name} is no CHANGED table of a source table`)
  const column = columns.find(({ name }) => name === mode.column)
  if (column === undefined) return UNREADABLE
  const read = await called(reach, ceiling, {
    table: table.source.table,
    column: { name: column.name, type: column.type },
  })
  return read.kind === 'READ' ? { kind: 'CEILING', value: read.value.value } : read
}

/** The rows the source says one filter of a table has: the count a short page asks, from the first key. */
export async function tableCount(
  reach: TableReach &
    Readonly<{ table: TableDeclaration; columns: readonly TableColumn[]; filter: TableFilter }>,
): Promise<Readonly<{ kind: 'COUNT'; rows: number }> | TableReadFailed> {
  const { table, columns, filter } = reach
  const readTable = reach.connector.tables?.readTable
  if (table.source.kind !== 'TABLE' || readTable === undefined)
    throw new Error(`${table.name} is no source table to count`)
  const read = await called(reach, readTable.count, {
    table: table.source.table,
    columns: columns.map(({ name, type }) => ({ name, type })),
    key: [...table.key],
    filter,
    after: null,
  })
  return read.kind === 'READ' ? { kind: 'COUNT', rows: read.value.rows } : read
}

async function tablePage(ask: PageAsk, table: SourceTable): Promise<TablePageRead> {
  const { connector, columns, filter, after } = ask
  const readTable = connector.tables?.readTable
  if (readTable === undefined) throw new Error(`${connector.id} reads no source table`)
  const { page } = readTable
  const max = Math.min(page.rows, ask.ceiling ?? page.rows)
  const limit = Math.min(after?.rows ?? FIRST_PAGE_ROWS, max)
  const from = {
    table,
    columns: columns.map(({ name, type }) => ({ name, type })),
    key: [...ask.table.key],
    filter,
    after: after?.kind === 'KEY' ? after.after : null,
  }
  const read = await called(ask, readTable.operation, { ...from, limit })
  if (read.kind !== 'READ') return { ...read, rows: limit }
  if (read.value.rows.some((cells) => cells.length !== columns.length)) return UNREADABLE
  const rows = read.value.rows.map((cells) =>
    Object.fromEntries(columns.map(({ name }, at) => [name, cells[at] ?? null])),
  )
  if (outOfOrder(from, rows)) return PAGE_OUT_OF_ORDER
  if (rows.length < limit) {
    const counted = await called(ask, readTable.count, from)
    // Not `smaller`: a page of fewer rows does not clear a count that failed.
    if (counted.kind !== 'READ') return { ...counted, smaller: false, rows: limit }
    if (counted.value.rows <= rows.length) return { kind: 'PAGE', rows, next: null }
    if (rows.length === 0) return { ...PAGE_MISSING, rows: limit }
  }
  const last = rows.at(-1)
  const key = ask.table.key.map((name) => last?.[name])
  if (!key.every((cell): cell is string => typeof cell === 'string')) return UNREADABLE
  return {
    kind: 'PAGE',
    rows,
    next: { kind: 'KEY', after: key, rows: rowsAfter(limit, rows, page.bytes, max) },
  }
}

/**
 * One page of any declared table: a TABLE source through the connector's `readTable`, an OPERATION
 * source through the operation's `list` paging. Each row is keyed by the source's column names, each
 * cell its type's canonical text; `next` is null on the last page.
 */
export function readTablePage(ask: PageAsk): Promise<TablePageRead> {
  const { source } = ask.table
  return source.kind === 'TABLE' ? tablePage(ask, source.table) : operationPage(ask, source)
}
