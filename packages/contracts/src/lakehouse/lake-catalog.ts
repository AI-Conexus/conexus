import { z } from 'zod'
import { ConnectionId } from '../connectors/connectors.ts'
import { LocalizedText } from '../core/localized-text.ts'
import { defineOperation } from '../core/operation.ts'
import { CompanyId } from '../identity/companies.ts'
import { TableCreated } from './lake-copies.ts'
import { LakeFolder } from './lake-folders.ts'
import { LAKE_LAYERS } from './lake-layers.ts'
import { LakeRun, LakeTableName } from './lake-runs.ts'

/** How fresh a table is: what its last copy round did, or what its last treatment build did. */
export const LakeFreshness = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('COPY'), run: LakeRun }),
  z.object({
    kind: z.literal('BUILD'),
    state: z.enum(['BUILT', 'FAILED', 'HELD', 'SKIPPED']),
    at: z.iso.datetime(),
    /** The end of the last run that built the table; null while none did. */
    builtAt: z.iso.datetime().nullable(),
  }),
])
export type LakeFreshness = z.infer<typeof LakeFreshness>

/** A table of the lake as the catalog lists it, with nothing of its treatment. */
export const LakeCatalogTable = z.object({
  layer: z.enum(LAKE_LAYERS),
  name: LakeTableName,
  /** Null for a business table, which a person gave one name. */
  label: LocalizedText.nullable(),
  /** The kit's text, or the one a person wrote for a business table. */
  description: z.union([LocalizedText, z.string()]),
  rows: z.int().min(0).nullable(),
  freshness: LakeFreshness,
  /**
   * When the table's data was last written, whatever its last round or run did: the end of the
   * newest round that applied it (Bronze) or of the run that last built it; null when none did.
   */
  writtenAt: z.iso.datetime().nullable(),
  /** Bronze only: the connection it is copied from, and its next round. */
  connection: z.object({ id: ConnectionId, name: z.string(), connector: z.string() }).nullable(),
  next: z.iso.datetime().nullable(),
})
export type LakeCatalogTable = z.infer<typeof LakeCatalogTable>

export const LakeCatalog = z.object({
  /** The folders the viewer reaches, of every layer. */
  folders: z.array(
    z.object({
      layer: z.enum(LAKE_LAYERS),
      path: LakeFolder,
      /** When a person made it; null for a folder a table's name carries, and for one older than the record. */
      createdAt: z.iso.datetime().nullable(),
    }),
  ),
  tables: z.array(LakeCatalogTable),
})
export type LakeCatalog = z.infer<typeof LakeCatalog>

export const listLakeCatalog = defineOperation({
  id: 'listLakeCatalog',
  summary: "Lists the lake's folders and tables the viewer reads, with their freshness.",
  method: 'GET',
  path: '/api/companies/{companyId}/lake-catalog',
  bodyLimit: 1024,
  input: { params: z.object({ companyId: CompanyId }) },
  success: { status: 200, body: LakeCatalog },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

/** A column's type or description as its source says it: the kit's two languages, or one text. */
const Said = z.union([LocalizedText, z.string()]).nullable()

/** One table of the lake, with what the catalog says of it and its columns, size and creation. */
export const LakeTableView = LakeCatalogTable.extend({
  /** Empty for an Ouro table, whose columns come with its rows. A null type is not yet known. */
  columns: z.array(z.object({ name: z.string(), type: Said, description: Said })),
  bytes: z.int().min(0).nullable(),
  created: TableCreated.nullable(),
  /** Prata and Ouro only: a treatment run is open, so these facts may change; always false for Bronze, whose round is in its freshness. */
  treating: z.boolean(),
})
export type LakeTableView = z.infer<typeof LakeTableView>

export const getLakeTable = defineOperation({
  id: 'getLakeTable',
  summary: 'Reads one table of the lake the viewer reads, with its columns and freshness.',
  method: 'GET',
  path: '/api/companies/{companyId}/lake-layers/{layer}/tables/{table}',
  bodyLimit: 1024,
  input: {
    params: z.object({ companyId: CompanyId, layer: z.enum(LAKE_LAYERS), table: LakeTableName }),
  },
  success: { status: 200, body: LakeTableView },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
