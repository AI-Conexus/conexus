import type {
  TableColumn,
  TableColumnType,
  TableDeclaration,
  TableSourceFailure,
} from '@conexus/connectors'
import {
  portugueseOf,
  sourceOf,
  startDateLimits,
  TableFilter,
  TablePosition,
} from '@conexus/connectors'
import { z } from 'zod'

type ColumnSchema = Readonly<{
  type: readonly string[]
  format?: string
  contentEncoding?: 'base64'
  precision?: number
  scale?: number
  description?: string
}>
export type JsonSchema = Readonly<{
  type: 'object'
  properties: Readonly<Record<string, ColumnSchema>>
}>

export type SingerMessage =
  | Readonly<{ type: 'SCHEMA'; stream: string; schema: JsonSchema; key_properties: string[] }>
  | Readonly<{ type: 'RECORD'; stream: string; record: Record<string, unknown>; version?: number }>
  | Readonly<{ type: 'STATE'; value: TapState }>
  | Readonly<{ type: 'ACTIVATE_VERSION'; stream: string; version: number }>

export type TapFailure = TableSourceFailure & Readonly<{ table: string }>

const Pass = z.object({
  version: z.int().min(0),
  filters: z.array(TableFilter).min(1),
  at: z.int().min(0),
  after: TablePosition.nullable(),
  point: z.string().nullable(),
  /** The pass reads the table from its start, so it alone ends with ACTIVATE_VERSION: the lake's `bronze` takes it as the whole table. */
  whole: z.boolean(),
  /** A page of the pass brought a row; a pass saved by an image without this field counts as one that did. */
  brought: z.boolean().default(true),
  plannedSince: z.iso.date().nullable().default(null),
  ceiling: z.int().min(1).optional(),
  /** The system's count asked before a whole pass's first page, kept so a continued pass has it. */
  counted: z.int().min(0).optional(),
})
export type Pass = z.infer<typeof Pass>

/** The months an incremental pass of a window reread, empty ones included: dlt's `destination_scope`, the one the lake's `bronze` replaces. */
const Reread = z.object({ from: z.string(), to: z.string(), version: z.int().min(0) })

/** The system's counts around the whole pass of `version`; the lake counts its own rows of that version. */
const SourceCounts = z.object({
  version: z.int().min(0),
  before: z.int().min(0),
  after: z.int().min(0),
})

const Bookmark = z.object({
  replication_key_value: z.string().optional(),
  pass: Pass.optional(),
  reread: Reread.optional(),
  source: SourceCounts.optional(),
})
export type Bookmark = z.infer<typeof Bookmark>

export const TapState = z.object({ bookmarks: z.record(z.string(), Bookmark).default({}) })
export type TapState = z.infer<typeof TapState>

function cellJson(type: TableColumnType, cell: string | null): string {
  if (cell === null) return 'null'
  if (type === 'bigint' && /^-?\d+$/.test(cell)) return cell
  if (type === 'boolean' && (cell === 'true' || cell === 'false')) return cell
  if (type === 'json') return JSON.stringify(z.unknown().parse(JSON.parse(cell)))
  return JSON.stringify(cell)
}

export function lineOf(message: SingerMessage): string {
  return JSON.stringify(message)
}

/** The column a removal list gains in the lake: the source no longer had the row's key when asked. */
const ABSENT = '_conexus_ausente'

export function recordLine(
  a: Readonly<{
    stream: string
    columns: readonly TableColumn[]
    row: Readonly<Record<string, string | null>>
    version: number
    /** On a removal list alone. */
    absent?: boolean
  }>,
): string {
  const cells = a.columns.map(
    ({ name, type }) =>
      `${JSON.stringify(name.toLowerCase())}:${cellJson(type, a.row[name] ?? null)}`,
  )
  if (a.absent !== undefined) cells.push(`${JSON.stringify(ABSENT)}:${a.absent}`)
  return `{"type":"RECORD","stream":${JSON.stringify(a.stream)},"record":{${cells.join(',')}},"version":${a.version}}`
}

const TYPES: Readonly<Record<TableColumnType, Omit<ColumnSchema, 'description'>>> = {
  text: { type: ['string', 'null'] },
  numeric: { type: ['string', 'null'], format: 'x-singer.decimal' },
  bigint: { type: ['integer', 'null'] },
  date: { type: ['string', 'null'], format: 'date' },
  timestamp: { type: ['string', 'null'], format: 'date-time' },
  boolean: { type: ['boolean', 'null'] },
  json: { type: ['object', 'array', 'string', 'number', 'boolean', 'null'] },
  binary: { type: ['string', 'null'], contentEncoding: 'base64' },
}

/** A decimal the source declares travels as `precision` and `scale` beside `x-singer.decimal`, the keys singer-sdk reads (`sql/connector.py:376`). */
function columnSchema({ type, description, decimal }: TableColumn): ColumnSchema {
  const typed = decimal === undefined ? TYPES[type] : { ...TYPES[type], ...decimal }
  return description === null ? typed : { ...typed, description }
}

export function schemaOf(columns: readonly TableColumn[], removalList = false): JsonSchema {
  const properties = columns.map((column) => [column.name.toLowerCase(), columnSchema(column)])
  if (removalList) properties.push([ABSENT, TYPES.boolean])
  return { type: 'object', properties: Object.fromEntries(properties) }
}

/** A removal list as the task reads it: the source of the table its rows leave, and the lake's spelling of the columns. */
function removalOf(
  { removes }: TableDeclaration,
  declared: readonly TableDeclaration[],
): Readonly<{ 'conexus-removes'?: unknown }> {
  const target = declared.find((each) => each.name === removes?.table)
  if (removes === undefined || target === undefined) return {}
  return {
    'conexus-removes': {
      source: sourceOf(target),
      key: removes.key.map((name) => name.toLowerCase()),
    },
  }
}

export function catalogEntry(
  a: Readonly<{
    stream: string
    table: TableDeclaration
    columns: readonly TableColumn[]
    /** The connector's whole declaration, where a removal list finds the table it removes from. */
    declared: readonly TableDeclaration[]
  }>,
) {
  const { table, columns } = a
  const key = table.key.map((name) => name.toLowerCase())
  const followed =
    table.mode.kind === 'FULL' ? {} : { 'replication-key': table.mode.column.toLowerCase() }
  return {
    tap_stream_id: a.stream,
    stream: a.stream,
    table_name: sourceOf(table),
    key_properties: key,
    schema: schemaOf(columns),
    metadata: [
      {
        breadcrumb: [],
        metadata: {
          selected: false,
          'table-key-properties': key,
          'forced-replication-method': table.mode.kind === 'FULL' ? 'FULL_TABLE' : 'INCREMENTAL',
          ...followed,
          'conexus-mode': table.mode,
          'conexus-limited': startDateLimits(table.mode),
          'conexus-history': table.history,
          'conexus-label': portugueseOf(table.label),
          'conexus-description': portugueseOf(table.description),
          'conexus-meanings': table.meanings ?? {},
          ...removalOf(table, a.declared),
        },
      },
      ...columns.map(({ name }) => ({
        breadcrumb: ['properties', name.toLowerCase()],
        metadata: { inclusion: key.includes(name.toLowerCase()) ? 'automatic' : 'available' },
      })),
    ],
  }
}

export const Catalog = z.object({
  streams: z.array(
    z.object({
      stream: z.string().min(1),
      table_name: z.string().min(1),
      metadata: z
        .array(
          z.object({
            breadcrumb: z.array(z.string()),
            metadata: z.object({ selected: z.boolean().optional() }).loose(),
          }),
        )
        .default([]),
    }),
  ),
})
export type Catalog = z.infer<typeof Catalog>

export function isSelected(entry: Catalog['streams'][number]): boolean {
  return entry.metadata.some(
    ({ breadcrumb, metadata }) => breadcrumb.length === 0 && metadata.selected === true,
  )
}
