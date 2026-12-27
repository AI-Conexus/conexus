import { z } from 'zod'
import {
  ConnectionId,
  ConnectorId,
  Native,
  OfferedRead,
  OperationEffect,
} from '../connectors/connectors.ts'
import { OperationId } from '../conversations/tools.ts'
import { LocalizedText } from '../core/localized-text.ts'
import { LAKE_LAYERS } from '../lakehouse/lake-layers.ts'

/**
 * The access contract between the data track and the agents and apps (founder's decision 2A, catalog
 * first and the Ontologia on top): three verbs, the same for the Assistant, the Builder, the
 * company's agents and the published apps. The data track implements `DataSources` over the one
 * executor and the write funnel; a consumer receives a `CompanyData` already bound to
 * who asks and where, and never chooses where a read is served from.
 */

const OperationEntry = OfferedRead.omit({ allowed: true })

/** A column of a lake read, as the engine names it and types it (Trino's names: `bigint`, `varchar`, `double`). */
export const LakeColumn = z.object({ name: z.string(), type: z.string() })
export type LakeColumn = z.infer<typeof LakeColumn>

/** One connected system and what it does live: its reads and its actions, as the kit or the provider's catalog declares them. */
export const CatalogSystem = z.object({
  connection: ConnectionId,
  connector: ConnectorId,
  name: z.string(),
  reads: z.array(OperationEntry),
  /** An action the provider declares without an effect counts as a write (D1). */
  actions: z.array(OperationEntry.extend({ effect: OperationEffect.exclude(['READ']) })),
})
export type CatalogSystem = z.infer<typeof CatalogSystem>

const CatalogUnavailable = z.object({ kind: z.literal('CATALOG_UNAVAILABLE') })

/**
 * One table of the lake the person reads, as the contract names it: `<area>.<name>`. The columns are
 * those the copy declares, in the engine's types; a treated or business table, or a database's copy, has none the Hub
 * knows.
 */
export const CatalogTable = z.object({
  table: z.string(),
  area: z.enum(LAKE_LAYERS),
  /** The table's name in Portuguese, the language the agents read. */
  label: z.string(),
  /** The name a screen shows in its language; null for a business table, or a copy its connector no longer declares. */
  localizedLabel: LocalizedText.nullable(),
  columns: z.array(LakeColumn).nullable(),
  /** When the Hub's round last brought or built it; null before its first. */
  copiedAt: z.iso.datetime().nullable(),
})
export type CatalogTable = z.infer<typeof CatalogTable>

/** What the place may use, assembled by the platform from the connections, and the lake tables the person reads. */
export const Catalog = z.object({
  kind: z.literal('CATALOG'),
  systems: z.array(CatalogSystem),
  tables: z.array(CatalogTable),
  /** The language a `QUERY` is written in: Athena's engine, Trino's. */
  dialect: z.literal('TRINO'),
})
export type Catalog = z.infer<typeof Catalog>

/** Describe: the catalog, or the Hub's database did not answer. */
export const Described = z.discriminatedUnion('kind', [Catalog, CatalogUnavailable])
export type Described = z.infer<typeof Described>

/** The same ceiling as app_data_read (apps/server/src/modules/agents/tools/app-data/tools.ts:12). */
export const QUERY_SQL_MAX = 4000

/** Read: one table of the catalog by its name, one read of a system, or a read-only query over the lake, which answers as the person's access allows. */
const TableRead = z.object({ kind: z.literal('TABLE'), table: z.string() })
const QueryRead = z.object({
  kind: z.literal('QUERY'),
  sql: z.string().trim().min(1).max(QUERY_SQL_MAX),
})
export const ReadRequest = z.discriminatedUnion('kind', [
  TableRead,
  z.object({
    kind: z.literal('OPERATION'),
    connection: ConnectionId,
    operation: OperationId,
    input: z.unknown(),
  }),
  QueryRead,
])
/** What the Hub's route takes: the two reads of the lake, never a live read of a system. */
export const LakeReadRequest = z.discriminatedUnion('kind', [TableRead, QueryRead])
export type ReadRequest = z.infer<typeof ReadRequest>
type OperationRead = Omit<Extract<ReadRequest, { kind: 'OPERATION' }>, 'kind'>

/** The system's refusals, whole (code C79), and the Hub's own before it called. */
const REFUSALS = [
  z.object({
    kind: z.enum(['REFUSED', 'AUTH_REFUSED', 'TOKEN_EXPIRED', 'UNREADABLE']),
    native: Native,
  }),
  z.object({ kind: z.literal('BUSY'), waitMs: z.int().nonnegative().nullable() }),
  z.object({ kind: z.enum(['UNREACHABLE', 'DEADLINE']) }),
  z.object({ kind: z.enum(['NOT_GRANTED', 'NOT_IN_ROLE', 'CALLS_SPENT']) }),
] as const

const NotInCatalog = z.object({ kind: z.literal('NOT_IN_CATALOG') })

/** The rows of a lake read: at most 200, `more` when there were more, and when the Hub's round brought what they read (the oldest, for a query). */
const Rows = z.object({
  kind: z.literal('ROWS'),
  columns: z.array(LakeColumn),
  rows: z.array(z.array(z.string().nullable())),
  more: z.boolean(),
  copiedAt: z.iso.datetime().nullable(),
})
/** A query the engine refused, with its words stripped of the lake's names; a table the person may not read is never one. */
const QueryRefused = z.object({ kind: z.literal('QUERY_REFUSED'), message: z.string() })
/** The company has no lake, or one of a recipe the Hub does not read. */
const LakeNotReady = z.object({ kind: z.literal('LAKE_NOT_READY') })

export const ReadAnswer = z.discriminatedUnion('kind', [
  z.object({
    kind: z.literal('LIVE'),
    at: z.iso.datetime(),
    value: z.unknown(),
    empty: z.literal(true).optional(),
  }),
  /** The read's record was not written: nothing it brought returns. */
  z.object({ kind: z.literal('TABLE_UNAVAILABLE') }),
  Rows,
  QueryRefused,
  LakeNotReady,
  NotInCatalog,
  CatalogUnavailable,
  ...REFUSALS,
])
export type ReadAnswer = z.infer<typeof ReadAnswer>

/** Act: one action of a system, sent once. */
export const ActRequest = z.object({
  connection: ConnectionId,
  operation: OperationId,
  input: z.unknown(),
})
export type ActRequest = z.infer<typeof ActRequest>

const Returned = z.object({ status: z.int(), body: z.unknown() }).nullable()

/** The funnel's answer: `WRITE_UNCERTAIN` is a send whose end is not known. */
export const ActAnswer = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('OK'), value: z.unknown(), returned: Returned }),
  z.object({ kind: z.literal('WRITE_UNCERTAIN'), returned: Returned }),
  NotInCatalog,
  CatalogUnavailable,
  ...REFUSALS,
])
export type ActAnswer = z.infer<typeof ActAnswer>

type Signal = Readonly<{ signal?: AbortSignal }>
type CatalogOnly = 'NOT_IN_CATALOG' | 'CATALOG_UNAVAILABLE'
type LakeOnly = 'ROWS' | 'QUERY_REFUSED' | 'LAKE_NOT_READY'
type LiveAnswer =
  | Readonly<{ kind: 'OK'; value: unknown; empty?: true }>
  | Exclude<ReadAnswer, { kind: 'LIVE' | 'TABLE_UNAVAILABLE' | CatalogOnly | LakeOnly }>
/** What a read of the lake answers: what it read, or why not. A table outside the person's access returns no row and no column. */
export type LakeAnswer = Exclude<
  ReadAnswer,
  { kind: 'LIVE' | 'TABLE_UNAVAILABLE' | 'CATALOG_UNAVAILABLE' }
>

/** What the data track gives the contract, already bound to who asks and where. */
export type DataSources = Readonly<{
  /** The systems the place may use, released ones only. */
  catalog(a: Signal): Promise<Described>
  /** One read of a system now, through the executor, whatever logs in beneath it. */
  live(a: Signal & OperationRead): Promise<LiveAnswer>
  /** The lake as the person asks it: a table the catalog lists, or a query, answered by the engine as their access allows. */
  lake: Readonly<{
    table(a: Signal & Readonly<{ table: CatalogTable }>): Promise<LakeAnswer>
    query(a: Signal & Readonly<{ sql: string }>): Promise<LakeAnswer>
  }>
  /** One write through the funnel, sent once. */
  funnel(a: Signal & ActRequest): Promise<Exclude<ActAnswer, { kind: CatalogOnly }>>
}>

export type CompanyData = Readonly<{
  describe(a?: Signal): Promise<Described>
  read(request: ReadRequest & Signal): Promise<ReadAnswer>
  act(request: ActRequest & Signal): Promise<ActAnswer>
}>

const NOT_IN_CATALOG = { kind: 'NOT_IN_CATALOG' } as const

function declaresRead(catalog: Catalog, read: OperationRead): boolean {
  const system = catalog.systems.find(({ connection }) => connection === read.connection)
  return system?.reads.some(({ operation }) => operation === read.operation) === true
}

function declaresAction(catalog: Catalog, request: ActRequest): boolean {
  const system = catalog.systems.find(({ connection }) => connection === request.connection)
  return system?.actions.some(({ operation }) => operation === request.operation) === true
}

export function companyData(a: Readonly<{ sources: DataSources; now: () => Date }>): CompanyData {
  const { sources, now } = a
  return {
    describe: (options) => sources.catalog({ signal: options?.signal }),

    async read(request) {
      const { signal } = request
      const catalog = await sources.catalog({ signal })
      if (catalog.kind === 'CATALOG_UNAVAILABLE') return catalog
      if (request.kind === 'TABLE') {
        const table = catalog.tables.find((each) => each.table === request.table)
        return table === undefined ? NOT_IN_CATALOG : sources.lake.table({ table, signal })
      }
      if (request.kind === 'QUERY') return sources.lake.query({ sql: request.sql, signal })
      const read = {
        connection: request.connection,
        operation: request.operation,
        input: request.input,
      }
      if (!declaresRead(catalog, read)) return NOT_IN_CATALOG
      const at = now().toISOString()
      const answered = await sources.live({ ...read, signal })
      return answered.kind === 'OK' ? { ...answered, kind: 'LIVE', at } : answered
    },

    async act(request) {
      const catalog = await sources.catalog({ signal: request.signal })
      if (catalog.kind === 'CATALOG_UNAVAILABLE') return catalog
      return declaresAction(catalog, request) ? sources.funnel(request) : NOT_IN_CATALOG
    },
  }
}
