import { z } from 'zod'
import { CompanyId } from './companies.ts'
import { LakeFolder } from './data-grants.ts'
import { LakeTableName } from './lake-copies.ts'
import { LAKE_LAYERS } from './lake-layers.ts'
import { defineOperation } from './operation.ts'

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
