import { z } from 'zod'
import type { Native, Operation, OperationId } from './operation.ts'
import { OperationId as OperationIdSchema } from './operation.ts'
import type { Rows } from './rows.ts'
import type { TreatedTable } from './tables-treated.ts'
import { TableName } from './tables-treated.ts'
import type { LocalizedText } from './text.ts'
import { assertLocalized } from './text.ts'

export { TableName }

/** A table of the source as the source names it: `TGFCAB`. */
export const SourceTable = z
  .string()
  .regex(/^[A-Za-z][A-Za-z0-9_]{0,59}$/)
  .brand('SourceTable')
export type SourceTable = z.infer<typeof SourceTable>

/** A column's type in the lake, the one map every connector's discovery and declaration use (T.36). */
export const TableColumnType = z.enum([
  'text',
  'numeric',
  'bigint',
  'date',
  'timestamp',
  'boolean',
  'json',
  'binary',
])
export type TableColumnType = z.infer<typeof TableColumnType>

/** A column of the source as the source names it; a name starting with `_` is the engine's (T.41). */
export const SourceColumn = z.string().regex(/^[A-Za-z][A-Za-z0-9_]{0,59}$/)

/** What a numeric column's source declares of its decimal: Oracle `NUMBER(p, s)`; absent when it declares no scale (`FLOAT`, bare `NUMBER`). */
export const DeclaredDecimal = z
  .object({ precision: z.int().min(1).max(38), scale: z.int().min(0).max(38) })
  .refine(({ precision, scale }) => scale <= precision)
export type DeclaredDecimal = z.infer<typeof DeclaredDecimal>

export const TableColumn = z.object({
  name: SourceColumn,
  type: TableColumnType,
  description: z.string().max(200).nullable(),
  decimal: DeclaredDecimal.optional(),
})
export type TableColumn = z.infer<typeof TableColumn>

type Scalar = string | number | boolean

/**
 * An OPERATION table whose list answers only keys: each key is read by `operation` (Airbyte's
 * SubstreamPartitionRouter). A detail with no `list` answers the key's one row (a message); one that
 * declares its own `list` answers the key's rows, paged by it (the cards of a board, the rows of a
 * database), as Airbyte's child stream pages by its own paginator.
 */
export type TableDetail = Readonly<{
  operation: Operation<Readonly<Record<string, unknown>>, Rows, 'read'>
  input: string // the detail's input that takes the key: 'id'
  field: string // the list row's field that holds it: 'id'
  // the refusals of one key that skip it instead of stopping the table, by status: [404], a key gone
  // between the list and the read (Airbyte's `response_filters` with `action: IGNORE`)
  skips: readonly number[]
}>

type OperationSource<O> = Readonly<{
  kind: 'OPERATION'
  operation: O
  input: Readonly<Record<string, Scalar>>
  detail?: TableDetail
}>

export type TableSource =
  | Readonly<{ kind: 'TABLE'; table: SourceTable }>
  | OperationSource<OperationId>

/** How a table is read each run, fixed by the connector (0080; NK:177752). */
export type TableMode =
  // rows past the saved point of a column that only grows; registry: master data, which the start date never limits (NKH:134107)
  | Readonly<{ kind: 'CHANGED'; column: string; registry: boolean }>
  // rereads the last `reread` months and replaces them; the start date limits its months
  | Readonly<{ kind: 'WINDOW'; column: string; step: 'MONTH'; reread: number }>
  // the whole table every run; the start date never limits it (singer-sdk _state.py:145-150)
  | Readonly<{ kind: 'FULL' }>

/** The one owner of what a start date limits (T.43): a CHANGED table that is not a registry, and a WINDOW table. */
export function startDateLimits(mode: TableMode): boolean {
  switch (mode.kind) {
    case 'CHANGED':
      return !mode.registry
    case 'WINDOW':
      return true
    case 'FULL':
      return false
    default:
      return mode satisfies never
  }
}

/** A column the connector declares: its description is in both languages; a discovered one is the source's own text. */
export type DeclaredColumn = Omit<TableColumn, 'description'> &
  Readonly<{ description: LocalizedText | null; path: string }>

/** The parents asked since a change point, after the last one read; its count counts the same, with no limit. */
export const ParentsInput = z.object({
  since: z.string().min(1).max(64),
  after: z.string().min(1).max(64).nullable(),
  limit: z.int().min(1),
})
export type ParentsInput = z.infer<typeof ParentsInput>

export const ParentsCountInput = ParentsInput.omit({ limit: true })
export type ParentsCountInput = z.infer<typeof ParentsCountInput>

/**
 * A table read also as the child of another. A pass by change reads its own rows by its own date and
 * then every row of each parent that changed since the same point, whatever the row's date: a source
 * can change a child with neither its date nor the parent's, so neither read stands for the other.
 * It removes nothing: a row the parent no longer has stays until a whole read.
 */
export type TableChildOf = Readonly<{
  column: string // the first key column, which names the parent: 'NUNOTA'
  // the parents that changed since the point, each once, ascending
  parents: Readonly<{
    operation: Operation<ParentsInput, { keys: string[] }, 'read'>
    count: Operation<ParentsCountInput, { rows: number }, 'read'>
  }>
}>

type TableColumns =
  // the dictionary's, less `exclude`; the type comes from the dictionary (T.36)
  | Readonly<{ kind: 'DISCOVERED'; exclude: readonly string[] }>
  // path: the field in an OPERATION row; the column itself in a TABLE source
  | Readonly<{ kind: 'DECLARED'; columns: readonly DeclaredColumn[] }>

/**
 * A list the source keeps of the rows it removed from another declared table (Sankhya's TGFCAB_EXC).
 * A key in it is only a candidate: a copy asks the source whether that table still has it.
 */
export type TableRemovals = Readonly<{
  table: TableName // the kit name of the table its rows leave: 'notas'
  key: readonly string[] // this list's columns holding that table's key, in that key's order
}>

export type TableDeclaration = Readonly<{
  name: TableName // 'notas' -> suggested sankhya__notas
  label: LocalizedText
  description: LocalizedText // one or two sentences; the window, Dados and the agent read it
  group: string // a key of the connector's subjects
  source: TableSource
  key: readonly string[] // the source's key columns, in page order
  mode: TableMode
  childOf?: TableChildOf // only a CHANGED table of a TABLE source
  history: boolean // true keeps every version in raw; default false (decision A)
  meanings?: Readonly<Record<string, 'NFE_XML'>> // metadata only, for the step that reads the XML in rows
  columns: TableColumns
  treated?: TreatedTable
  removes?: TableRemovals
}>

export const DiscoveredTable = z.object({
  table: SourceTable,
  description: z.string().nullable(),
  columns: z.array(TableColumn).min(1),
})
export type DiscoveredTable = z.infer<typeof DiscoveredTable>

const Month = z.string().regex(/^\d{4}-(0[1-9]|1[0-2])$/)

/** What a page of a TABLE source asks: every row, since a point, by months or by keys. */
export const SourceTableFilter = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('ALL') }),
  // the saved point, as the source writes it, or the start date
  z.object({ kind: z.literal('SINCE'), column: SourceColumn, after: z.string().min(1).max(64) }),
  // from the first day of `from` to the day before `before`; null is no limit on that side, and a
  // null `from` takes the rows with no date too
  z.object({
    kind: z.literal('MONTHS'),
    column: SourceColumn,
    from: Month.nullable(),
    before: Month.nullable(),
  }),
  // the rows with these keys: each entry of `values` has one cell per column of `columns`, and a
  // filter takes at most `readTable.keys` entries; `since`: only those a start date lets in
  z
    .object({
      kind: z.literal('KEYS'),
      columns: z.array(SourceColumn).min(1),
      values: z.array(z.array(z.string()).min(1)).min(1),
      since: z.object({ column: SourceColumn, after: z.string().min(1).max(64) }).optional(),
    })
    // A missing cell would be asked as '', which matches no row and so reads as removed.
    .refine(
      ({ columns, values }) => values.every((key) => key.length === columns.length),
      'Each key has one cell per column',
    ),
])
export type SourceTableFilter = z.infer<typeof SourceTableFilter>

/** What a page of any table asks; `BETWEEN`, from `after` to before `before`, is an operation's window. */
export const TableFilter = z.discriminatedUnion('kind', [
  ...SourceTableFilter.options,
  z.object({
    kind: z.literal('BETWEEN'),
    column: SourceColumn,
    after: z.string().min(1).max(64),
    before: z.string().min(1).max(64),
  }),
])
export type TableFilter = z.infer<typeof TableFilter>

/** One page asked of a TABLE source: the columns in order, after the last key read, at most `limit` rows. */
export const TablePageInput = z.object({
  table: SourceTable,
  columns: z.array(TableColumn.pick({ name: true, type: true })).min(1),
  key: z.array(SourceColumn).min(1),
  filter: SourceTableFilter,
  after: z.array(z.string()).min(1).nullable(),
  limit: z.int().min(1),
})
export type TablePageInput = z.infer<typeof TablePageInput>

/** The rows a page asks for, with no limit: what its count counts. */
export const TableCountInput = TablePageInput.omit({ limit: true })
export type TableCountInput = z.infer<typeof TableCountInput>

/** A page of a TABLE source: each row's cells in the order of the input's columns, as the type's canonical text. */
export const TablePage = z.object({ rows: z.array(z.array(z.string().nullable())) })
export type TablePage = z.infer<typeof TablePage>

/** What a source answers when it stops a table's read: the code, never the body. */
export const TABLE_SOURCE_FAILURES = [
  'COPY_SOURCE_NEEDS_REAUTH',
  'COPY_SOURCE_REFUSED',
  'COPY_SOURCE_UNREACHABLE',
  'COPY_SOURCE_UNREADABLE',
] as const

const ListPlaces = [
  z.object({ kind: z.literal('OFFSET'), offset: z.int().min(0), rows: z.int().min(1) }),
  z.object({
    kind: z.literal('CURSOR'),
    cursor: z.string().min(1).max(4000),
    at: z.iso.datetime(),
    rows: z.int().min(1),
  }),
] as const

/** Where an operation's list goes next: by offset or by the provider's cursor. */
export const ListPlace = z.discriminatedUnion('kind', ListPlaces)
export type ListPlace = z.infer<typeof ListPlace>

/**
 * Where the next page starts, and how many rows it asks: as many as fit the page's bytes at the width
 * of the rows just read (`rowsAfter`). `DETAIL`: the keys of a list page its detail has still to read,
 * the place in the first key's own list (`within`, null at its start), where the list goes after
 * them, and the call that failed there (`failed`), which the caller counts as its first try; a failed
 * key is asked again without the list or the keys before it.
 */
export const TablePosition = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('KEY'), after: z.array(z.string()).min(1), rows: z.int().min(1) }),
  ...ListPlaces,
  z.object({
    kind: z.literal('DETAIL'),
    keys: z.array(z.string()).min(1),
    within: ListPlace.nullable(),
    list: ListPlace.nullable(),
    rows: z.int().min(1),
    failed: z
      .object({
        code: z.enum(TABLE_SOURCE_FAILURES),
        system: z
          .object({ status: z.int(), code: z.string().nullable(), message: z.string().nullable() })
          .nullable(),
        waitMs: z.int().min(0).nullable(),
      })
      .nullable(),
  }),
])
export type TablePosition = z.infer<typeof TablePosition>

export const OPERATION_PAGE_BYTES = 1_048_576

export const CeilingInput = z.object({
  table: SourceTable,
  column: TableColumn.pick({ name: true, type: true }),
})
export type CeilingInput = z.infer<typeof CeilingInput>

export type ProbeVerdict =
  | Readonly<{ kind: 'SERVED' }>
  | Readonly<{ kind: 'NOT_SERVED'; reason: string }>

/** One question that tells whether the copy can read this source. A source that refuses it proves nothing. */
export type SourceProbe<O = unknown> = Readonly<{
  operation: Operation<Record<string, never>, O, 'read'>
  /** What this answer proves; null when it proves nothing and the next probe is asked. */
  proves(output: O): ProbeVerdict | null
}>

export type ConnectorTables = Readonly<{
  declared: readonly TableDeclaration[]
  // the sources the copy cannot read: probes asked in order, and why each `NOT_SERVED` one is not; absent, every source is served
  served?: Readonly<{
    probes: readonly SourceProbe[]
    reasons: Readonly<Record<string, LocalizedText>>
  }>
  // tables: how many the source's dictionary answers whole in one call
  discover?: Readonly<{
    operation: Operation<{ tables: SourceTable[] }, { tables: DiscoveredTable[] }, 'read'>
    tables: number
  }>
  months?: Operation<{ table: SourceTable; column: string }, { months: string[] }, 'read'> // required by a WINDOW table
  ceiling?: Operation<CeilingInput, { value: string | null }, 'read'> // required by a CHANGED table of a TABLE source
  // required by a TABLE source, with its page's rows and bytes
  readTable?: Readonly<{
    operation: Operation<TablePageInput, TablePage, 'read'>
    page: Readonly<{ rows: number; bytes: number }>
    keys: number // the most entries one `KEYS` filter takes
    // proves the end of a read when a page comes short: a count always answers one row, so an empty answer is no proof
    count: Operation<TableCountInput, { rows: number }, 'read'>
  }>
}>

type TableDefinition = Omit<TableDeclaration, 'name' | 'source' | 'removes'> & {
  name: string
  removes?: Omit<TableRemovals, 'table'> & Readonly<{ table: string }>
  source: Readonly<{ kind: 'TABLE'; table: string }> | OperationSource<string>
}

/**
 * A removal list names a declared source table by its whole key, the one a copy asks the source with,
 * and is declared after it: a copy reads in this order, and a list asked about before its table is
 * read removes the row of a key the source used again in between.
 */
function assertRemovals(declared: readonly TableDeclaration[]): void {
  for (const [at, list] of declared.entries()) {
    const { removes } = list
    if (removes === undefined) continue
    const target = declared.find((each) => each.name === removes.table)
    if (target === undefined)
      throw new Error(`${list.name} removes from ${removes.table}, not declared`)
    if (declared.indexOf(target) > at)
      throw new Error(`${list.name} is declared before ${target.name}, which it removes from`)
    if (target.source.kind !== 'TABLE')
      throw new Error(`${list.name} removes from ${target.name}, which is no source table`)
    if (removes.key.length !== target.key.length)
      throw new Error(`${list.name} names ${removes.key.length} of the key of ${target.name}`)
  }
}

/** Takes each table's name and source as plain strings and brands them; throws on a bad one. */
export function defineTables(
  tables: Omit<ConnectorTables, 'declared'> & { declared: readonly TableDefinition[] },
): ConnectorTables {
  const declared = tables.declared.map(
    ({ name, source, removes, ...rest }): TableDeclaration =>
      Object.freeze({
        ...rest,
        ...(removes === undefined
          ? {}
          : { removes: { ...removes, table: TableName.parse(removes.table) } }),
        name: TableName.parse(name),
        source:
          source.kind === 'TABLE'
            ? { kind: 'TABLE' as const, table: SourceTable.parse(source.table) }
            : { ...source, operation: OperationIdSchema.parse(source.operation) },
      }),
  )
  assertRemovals(declared)
  for (const [reason, text] of Object.entries(tables.served?.reasons ?? {}))
    assertLocalized('the tables', `served.reasons.${reason}`, text)
  return Object.freeze({ ...tables, declared: Object.freeze(declared) })
}

/** The source as the wire and the catalog's `table_name` write it: the table, or the operation's id. */
export function sourceOf(table: TableDeclaration): string {
  return table.source.kind === 'TABLE' ? table.source.table : table.source.operation
}

export type TableSourceFailure = Readonly<{
  code: (typeof TABLE_SOURCE_FAILURES)[number]
  system: Readonly<{ status: number; code: string | null; message: string | null }> | null
}>

/**
 * A stopped read. `waitMs`: the wait a provider that answered BUSY asked for, null otherwise; one
 * above `MAX_WAIT_MS` is kept by no caller.
 * `smaller`: a 5xx or an ended deadline, which a page of fewer rows can clear; a 429 or a dead
 * network cannot. `rows`: what the stopped page asked, null when it asked none. `bodyBytes`: the
 * size of the answer's body, null when there was none; never the body (security S41).
 */
export type TableReadFailed = Readonly<{
  kind: 'FAILED'
  waitMs: number | null
  smaller: boolean
  rows: number | null
  bodyBytes: number | null
}> &
  TableSourceFailure

/** Why a sender gave no answer: the network failed, its deadline ended, or the answer was not one the kit can read. `native`: what the source said, null when it said nothing. */
export type TableSendFailure = Readonly<{
  kind: 'UNREACHABLE' | 'DEADLINE' | 'UNREADABLE'
  native?: Native | null
}>
