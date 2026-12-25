import type { Operation } from './operation.ts'
import { DeclarationRefused } from './refused.ts'
import type {
  ConnectorTables,
  DeclaredColumn,
  TableColumnType,
  TableDeclaration,
  TableMode,
} from './tables.ts'
import { SourceColumn, TableName } from './tables.ts'
import type { TableDeletes } from './tables-deletes.ts'
import { assertListed, deletesOf } from './tables-deletes.ts'
import { PREFIX_MAX, tablePrefixOf } from './tables-names.ts'
import { assertLocalized } from './text.ts'

/** The engine's columns start with `_` (the `_sdc_*` and the 3a's), so a declared one never does (T.41). */
function assertColumn(name: string, table: TableName): void {
  if (name.startsWith('_'))
    throw new DeclarationRefused(
      `A column of ${table} starts with "_", which the engine owns: ${name}`,
    )
  SourceColumn.parse(name)
}

const DATED: ReadonlySet<TableColumnType> = new Set(['date', 'timestamp'])

/** The columns the key and the mode name, which must be among the table's columns. */
export function namedOf(table: TableDeclaration): readonly string[] {
  return [...table.key, ...(table.mode.kind === 'FULL' ? [] : [table.mode.column])]
}

function assertDeclaredColumns(table: TableDeclaration, columns: readonly DeclaredColumn[]): void {
  if (columns.length === 0) throw new DeclarationRefused(`${table.name} declares no column`)
  for (const { name } of columns) assertColumn(name, table.name)
  const names = new Set(columns.map(({ name }) => name))
  if (names.size !== columns.length) throw new DeclarationRefused(`${table.name} repeats a column`)
  for (const name of namedOf(table))
    if (!names.has(name))
      throw new DeclarationRefused(`${table.name} names ${name}, not one of its columns`)
  if (table.mode.kind === 'WINDOW') {
    const { column } = table.mode
    const type = columns.find(({ name }) => name === column)?.type
    if (type === undefined || !DATED.has(type))
      throw new DeclarationRefused(`${table.name} windows by ${column}, which is no date`)
  }
}

function assertTableSource(connector: Declaring, tables: ConnectorTables, table: TableDeclaration) {
  const { mode } = table
  if (tables.readTable === undefined)
    throw new DeclarationRefused(
      `${table.name} reads a source table, and ${connector.id} has no readTable`,
    )
  if (mode.kind === 'WINDOW' && tables.months === undefined)
    throw new DeclarationRefused(
      `${table.name} windows by month, and ${connector.id} counts no months`,
    )
  if (mode.kind === 'CHANGED' && tables.ceiling === undefined)
    throw new DeclarationRefused(
      `${table.name} follows ${mode.column}, and ${connector.id} asks no ceiling`,
    )
}

function assertSource(connector: Declaring, tables: ConnectorTables, table: TableDeclaration) {
  const { source, mode, columns } = table
  if (source.kind === 'TABLE') {
    assertTableSource(connector, tables, table)
    return
  }
  // Only a table found in the account, named by its `id`, learns its columns from an operation's source: the account's own `columns`.
  if (columns.kind !== 'DECLARED' && (tables.account === undefined || source.id === undefined))
    throw new DeclarationRefused(`${table.name} reads an operation, so it declares its columns`)
  const operation = connector.operations.find((each) => each.id === source.operation)
  const list = operation?.list
  if (list === undefined)
    throw new DeclarationRefused(`${table.name} reads ${source.operation}, no list read`)
  const taken = Object.keys(source.input).filter((name) =>
    [
      ...(list.paging.kind === 'NONE' ? [] : [list.paging.limit]),
      ...(list.paging.kind === 'OFFSET' ? [list.paging.offset] : []),
      ...(list.paging.kind === 'LINK' ? [list.paging.link] : []),
      ...(list.paging.kind === 'CURSOR'
        ? [list.paging.cursor, ...Object.keys(list.paging.start)]
        : []),
      ...(list.changed === null ? [] : [list.changed.input]),
    ].includes(name),
  )
  if (taken.length > 0)
    throw new DeclarationRefused(`${table.name} fixes ${taken.join(', ')}, which the paging fills`)
  if (mode.kind === 'WINDOW') throw new DeclarationRefused(`${table.name} windows an operation`)
  if (mode.kind === 'CHANGED') {
    // A discovered column is read by its name.
    const path =
      columns.kind === 'DECLARED'
        ? columns.columns.find(({ name }) => name === mode.column)?.path
        : mode.column
    if (list.changed === null || path !== list.changed.field)
      throw new DeclarationRefused(
        `${table.name} follows ${mode.column}, which ${source.operation} cannot filter`,
      )
  }
}

/** A child read adds to a pass by change of a source table, and names its parent by the key's first column. */
function assertChild(table: TableDeclaration): void {
  const { childOf, mode, source, key } = table
  if (childOf === undefined) return
  if (source.kind !== 'TABLE' || mode.kind !== 'CHANGED')
    throw new DeclarationRefused(`${table.name} is a child, and no source table read by change`)
  if (childOf.column !== key[0])
    throw new DeclarationRefused(
      `${table.name} is a child by ${childOf.column}, not its first key column`,
    )
}

/** The ways a deleted row leaves a table, by how the table is read: what the engine does with each mode. */
const LEAVES: Readonly<Record<TableMode['kind'], ReadonlySet<TableDeletes['kind']>>> = {
  FULL: new Set(['WHOLE_READ']),
  WINDOW: new Set(['REREAD']),
  CHANGED: new Set(['WHOLE_READ', 'LISTED', 'MARKED']),
}

/** A table's deleted rows leave by a way its mode has; a mark is one of its declared columns. */
function assertDeletes(table: TableDeclaration): void {
  const { name, mode, deletes, columns } = table
  if (!LEAVES[mode.kind].has(deletes.kind))
    throw new DeclarationRefused(
      `${name} is read ${mode.kind}, and ${deletes.kind} is no way its deleted rows leave`,
    )
  if (
    deletes.kind === 'MARKED' &&
    columns.kind === 'DECLARED' &&
    !columns.columns.some((column) => column.name === deletes.column)
  )
    throw new DeclarationRefused(
      `${name} is marked deleted in ${deletes.column}, not one of its columns`,
    )
}

/** Two tables of one source share only key columns: a discovered one shares every column. */
function assertSourcesApart(tables: ConnectorTables): void {
  const bySource = new Map<string, TableDeclaration[]>()
  for (const table of tables.declared) {
    const source = table.source.kind === 'TABLE' ? table.source.table : JSON.stringify(table.source)
    bySource.set(source, [...(bySource.get(source) ?? []), table])
  }
  for (const [source, same] of bySource) if (same.length > 1) assertApart(source, same)
}

function assertApart(source: string, same: readonly TableDeclaration[]): void {
  const seen = new Set<string>()
  for (const table of same) {
    if (table.columns.kind === 'DISCOVERED')
      throw new DeclarationRefused(`${source} is read twice, once with every column`)
    for (const { name } of table.columns.columns) {
      if (seen.has(name) && !table.key.includes(name))
        throw new DeclarationRefused(`${source} is read twice with ${name}, not of the key`)
      seen.add(name)
    }
  }
}

function assertCounts(tables: ConnectorTables): void {
  const page = tables.readTable?.page
  if (page !== undefined && (!Number.isSafeInteger(page.rows) || page.rows < 1))
    throw new DeclarationRefused('A page asks rows')
  if (page !== undefined && (!Number.isSafeInteger(page.bytes) || page.bytes < 1))
    throw new DeclarationRefused('A page has bytes')
  const keys = tables.readTable?.keys
  if (keys !== undefined && (!Number.isSafeInteger(keys) || keys < 1))
    throw new DeclarationRefused('A filter by keys names keys')
  const { account } = tables
  if (account !== undefined && (!Number.isSafeInteger(account.pages) || account.pages < 1))
    throw new DeclarationRefused('A list of the account reads pages')
  const discover = tables.discover
  if (discover !== undefined && (!Number.isSafeInteger(discover.tables) || discover.tables < 1))
    throw new DeclarationRefused('A discovery asks tables')
}

/** The part of a connector its tables' declaration reads. */
type Declaring = Readonly<{
  id: string
  subjects: Readonly<Record<string, unknown>>
  operations: readonly Operation<unknown, unknown>[]
  tables?: ConnectorTables
}>

function assertTextsOf(owner: string, table: TableDeclaration): void {
  assertLocalized(owner, 'label', table.label)
  assertLocalized(owner, 'description', table.description)
  if (table.treated !== undefined)
    assertLocalized(owner, 'treated.description', table.treated.description)
  if (table.columns.kind !== 'DECLARED') return
  for (const { name, description } of table.columns.columns)
    if (description !== null) assertLocalized(owner, `columns.${name}.description`, description)
}

function assertTable(connector: Declaring, tables: ConnectorTables, table: TableDeclaration): void {
  TableName.parse(table.name)
  assertTextsOf(`${connector.id}.${table.name}`, table)
  if (!(table.group in connector.subjects))
    throw new DeclarationRefused(
      `${table.name} is grouped under ${table.group}, no subject of ${connector.id}`,
    )
  if (table.key.length === 0 || new Set(table.key).size !== table.key.length)
    throw new DeclarationRefused(`${table.name} has no key, or repeats a key column`)
  const { mode, columns } = table
  if (mode.kind === 'WINDOW' && (!Number.isSafeInteger(mode.reread) || mode.reread < 1))
    throw new DeclarationRefused(`${table.name} rereads no month`)
  assertSource(connector, tables, table)
  assertChild(table)
  assertDeletes(table)
  if (columns.kind === 'DECLARED') {
    assertDeclaredColumns(table, columns.columns)
    return
  }
  // An operation's source discovers through the account, which `assertSource` asked for.
  if (table.source.kind === 'TABLE' && tables.discover === undefined)
    throw new DeclarationRefused(
      `${table.name} discovers its columns, and ${connector.id} has no discovery`,
    )
  for (const name of namedOf(table))
    if (columns.exclude.includes(name))
      throw new DeclarationRefused(`${table.name} excludes ${name}, which it names`)
}

/** The tables' declaration as `defineConnector` checks it at import: what needs no double to refuse. */
export function assertTablesDeclared(connector: Declaring): void {
  const { tables } = connector
  if (tables === undefined) return
  if (tablePrefixOf(connector.id).length > PREFIX_MAX)
    throw new DeclarationRefused(`The prefix of ${connector.id} passes ${PREFIX_MAX}`)
  assertCounts(tables)
  const names = tables.declared.map(({ name }) => name)
  if (new Set(names).size !== names.length)
    throw new DeclarationRefused(`${connector.id} suggests one lake name twice`)
  for (const table of tables.declared) deletesOf(table.name, table.deletes)
  assertListed(tables.declared)
  for (const table of tables.declared) assertTable(connector, tables, table)
  assertSourcesApart(tables)
}
