import { z } from 'zod'
import { defineOperation } from '../core/operation.ts'
import { CompanyId } from '../identity/companies.ts'
import { LAKE_TABLE_NAME_MAX, LakeTableName } from './lake-copies.ts'
import { LAKE_LAYERS } from './lake-layers.ts'

/** A folder leaves room for `__` and a table's name inside the lake's name limit. */
export const LAKE_FOLDER_MAX = LAKE_TABLE_NAME_MAX - '__x'.length
export const LAKE_FOLDER_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*(__[a-z][a-z0-9]*(_[a-z0-9]+)*)?$/

/**
 * A folder of a layer, which a table's name carries: one or two levels joined by `__`. A mark on it
 * covers every table whose name starts with `<folder>__`, now and later, its subfolder included.
 */
export const LakeFolder = z.string().regex(LAKE_FOLDER_PATTERN).brand('LakeFolder')
export type LakeFolder = z.infer<typeof LakeFolder>

/** One folder of a layer, with the tables directly in it that the viewer reads; a subfolder's are in its own entry. */
export const ListedFolder = z.object({ path: LakeFolder, tables: z.array(LakeTableName) })
export type ListedFolder = z.infer<typeof ListedFolder>

const OfLayer = z.object({ companyId: CompanyId, layer: z.enum(LAKE_LAYERS) })
const READ = ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'] as const

export const listLakeFolders = defineOperation({
  id: 'listLakeFolders',
  summary: "Lists a layer's folders the viewer reaches, each with its tables.",
  method: 'GET',
  path: '/api/companies/{companyId}/lake-layers/{layer}/folders',
  bodyLimit: 1024,
  input: { params: OfLayer },
  success: { status: 200, body: z.array(ListedFolder) },
  failures: READ,
})

export const createLakeFolder = defineOperation({
  id: 'createLakeFolder',
  summary: 'Makes a folder in a layer of the lake, for an owner or an administrator.',
  method: 'POST',
  path: '/api/companies/{companyId}/lake-layers/{layer}/folders',
  write: { kind: 'command' },
  bodyLimit: 1024,
  // Any text, so a name that is no folder is answered with the code that says why.
  input: { params: OfLayer, body: z.object({ path: z.string().max(200) }).strict() },
  success: { status: 204 },
  failures: [
    ...READ,
    'REQUEST_MALFORMED',
    'LAKE_FOLDER_NAME_INVALID',
    'LAKE_FOLDER_TOO_DEEP',
    'LAKE_FOLDER_NAME_TAKEN',
  ],
})
