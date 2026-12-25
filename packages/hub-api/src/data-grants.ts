import { z } from 'zod'
import { CompanyId } from './companies.ts'
import { ConnectionId } from './connectors.ts'
import { PersonId } from './identity.ts'
import { LAKE_TABLE_NAME_MAX, LakeTableId } from './lake-copies.ts'
import { LAKE_LAYERS } from './lake-layers.ts'
import { LakeTableName } from './lake-runs.ts'
import { ProjectId } from './library-ids.ts'
import { defineOperation } from './operation.ts'
import { TeamId } from './teams.ts'
import { OperationId } from './tools.ts'
import { TreatmentModelId } from './treatment.ts'
import { edit } from './write.ts'

/** Who a grant of data is to: the whole company, one of its groups, or one person. */
export const GrantTo = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('COMPANY') }),
  z.object({ kind: z.literal('TEAM'), teamId: TeamId }),
  z.object({ kind: z.literal('PERSON'), personId: PersonId }),
])
export type GrantTo = z.infer<typeof GrantTo>

/** What a target uses of one connection: nothing, its reads, its reads and writes, or the tools chosen. */
export const ConnectionAccess = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('READ') }),
  z.object({ kind: z.literal('WRITE') }),
  z.object({ kind: z.literal('TOOLS'), operations: z.array(OperationId).min(1) }),
])
export type ConnectionAccess = z.infer<typeof ConnectionAccess>

/** A folder leaves room for `__` and a table's name inside the lake's name limit. */
export const LAKE_FOLDER_MAX = LAKE_TABLE_NAME_MAX - '__x'.length
export const LAKE_FOLDER_PATTERN = /^[a-z][a-z0-9]*(_[a-z0-9]+)*(__[a-z][a-z0-9]*(_[a-z0-9]+)*)?$/

/**
 * A folder of a layer, which a table's name carries: one or two levels joined by `__`. A mark on it
 * covers every table whose name starts with `<folder>__`, now and later, its subfolder included.
 */
export const LakeFolder = z.string().regex(LAKE_FOLDER_PATTERN).brand('LakeFolder')
export type LakeFolder = z.infer<typeof LakeFolder>

const Folders = z.array(LakeFolder).min(1)

/** What a target reads of a layer of copied tables (`bronze`, `silver`): nothing, the whole layer, or the folders and tables chosen. */
export const TableLayerAccess = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('LAYER') }),
  z.object({ kind: z.literal('TABLES'), tables: z.array(LakeTableId).min(1) }),
  z.object({ kind: z.literal('FOLDERS'), folders: Folders, tables: z.array(LakeTableId) }),
])
export type TableLayerAccess = z.infer<typeof TableLayerAccess>

/** What a target reads of the `gold` layer, whose tables are the treatment's models: nothing, the whole layer, or the folders and models chosen. */
export const ModelLayerAccess = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('LAYER') }),
  z.object({ kind: z.literal('MODELS'), models: z.array(TreatmentModelId).min(1) }),
  z.object({ kind: z.literal('FOLDERS'), folders: Folders, models: z.array(TreatmentModelId) }),
])
export type ModelLayerAccess = z.infer<typeof ModelLayerAccess>

/** What a target reads of the company's lake, layer by layer (founder, 2026-11-30, decision 1). */
export const LakeAccess = z.object({
  bronze: TableLayerAccess,
  silver: TableLayerAccess,
  gold: ModelLayerAccess,
})
export type LakeAccess = z.infer<typeof LakeAccess>

/**
 * A place of the lake: a layer, a folder of it, or one table, by the id a grant names it with and
 * the name it has in that layer, so a table that moved is another place.
 */
export const LakePlace = z.union([
  z.object({ kind: z.literal('LAYER'), layer: z.enum(LAKE_LAYERS) }),
  z.object({ kind: z.literal('FOLDER'), layer: z.enum(LAKE_LAYERS), folder: LakeFolder }),
  z.object({
    kind: z.literal('TABLE'),
    layer: z.enum(['bronze', 'silver']),
    id: LakeTableId,
    name: LakeTableName,
  }),
  z.object({
    kind: z.literal('TABLE'),
    layer: z.literal('gold'),
    id: TreatmentModelId,
    name: LakeTableName,
  }),
])
export type LakePlace = z.infer<typeof LakePlace>

/** What the author of a change to the lake had open: every choice of the target, or one place. */
const Opened = z.union([z.object({ kind: z.literal('LAKE') }), LakePlace])

/** One target's grants: each connection it uses, and the lake. */
export const DataGrantTarget = z.object({
  to: GrantTo,
  connections: z.array(z.object({ connectionId: ConnectionId, access: ConnectionAccess })),
  lake: LakeAccess,
})
export type DataGrantTarget = z.infer<typeof DataGrantTarget>

/** A published app someone answers for, and the connections it reads as them. */
export const AppReading = z.object({
  projectId: ProjectId,
  name: z.string(),
  connectionIds: z.array(ConnectionId),
  tableIds: z.array(LakeTableId),
})
export type AppReading = z.infer<typeof AppReading>

const InCompany = z.object({ companyId: CompanyId })

const GRANT_FAILURES = [
  'NOT_FOUND',
  'SESSION_REQUIRED',
  'REQUEST_MALFORMED',
  'DATABASE_UNAVAILABLE',
  'DATA_GRANT_TARGET_GONE',
  'DATA_GRANT_RESOURCE_GONE',
] as const

export const setConnectionAccess = defineOperation({
  id: 'setConnectionAccess',
  summary:
    'Changes what a person, a group or the whole company uses of one connection, from what the author saw, for an owner or an administrator.',
  method: 'PUT',
  path: '/api/companies/{companyId}/data-grants/connection',
  bodyLimit: 32 * 1024,
  ...edit(z.object({ access: ConnectionAccess }), {
    params: InCompany,
    address: { to: GrantTo, connectionId: ConnectionId },
  }),
  success: { status: 204 },
  failures: GRANT_FAILURES,
})

export const setLakeAccess = defineOperation({
  id: 'setLakeAccess',
  summary:
    'Changes what a person, a group or the whole company reads of the lake, layer by layer from what the author saw and only in the place they had open, for an owner or an administrator.',
  method: 'PATCH',
  path: '/api/companies/{companyId}/data-grants/lake',
  bodyLimit: 128 * 1024,
  ...edit(LakeAccess, { params: InCompany, address: { to: GrantTo, place: Opened } }),
  success: { status: 204 },
  failures: GRANT_FAILURES,
})

export const listDataGrants = defineOperation({
  id: 'listDataGrants',
  summary:
    'Lists every grant of data of the company by target, and the published apps and what they read, for an owner or an administrator.',
  method: 'GET',
  path: '/api/companies/{companyId}/data-grants',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: {
    status: 200,
    body: z.object({ targets: z.array(DataGrantTarget), apps: z.array(AppReading) }),
  },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
