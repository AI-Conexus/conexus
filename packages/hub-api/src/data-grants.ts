import { z } from 'zod'
import { CompanyId } from './companies.ts'
import { ConnectionId } from './connectors.ts'
import { PersonId } from './identity.ts'
import { LakeTableId } from './lake-copies.ts'
import { ProjectId } from './library-ids.ts'
import { defineOperation } from './operation.ts'
import { TeamId } from './teams.ts'
import { OperationId } from './tools.ts'
import { TreatmentModelId } from './treatment.ts'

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

/** What a target reads of a layer of copied tables (`current`, `tratado`): nothing, the whole layer, or the tables chosen. */
export const TableLayerAccess = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('LAYER') }),
  z.object({ kind: z.literal('TABLES'), tables: z.array(LakeTableId).min(1) }),
])
export type TableLayerAccess = z.infer<typeof TableLayerAccess>

/** What a target reads of the `negocio` layer, whose tables are the treatment's models. */
export const ModelLayerAccess = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('NONE') }),
  z.object({ kind: z.literal('LAYER') }),
  z.object({ kind: z.literal('MODELS'), models: z.array(TreatmentModelId).min(1) }),
])
export type ModelLayerAccess = z.infer<typeof ModelLayerAccess>

/** What a target reads of the company's lake, layer by layer (founder, 2026-11-30, decision 1). */
export const LakeAccess = z.object({
  current: TableLayerAccess,
  tratado: TableLayerAccess,
  negocio: ModelLayerAccess,
})
export type LakeAccess = z.infer<typeof LakeAccess>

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
    'Replaces what a person, a group or the whole company uses of one connection, for an owner or an administrator.',
  method: 'PUT',
  path: '/api/companies/{companyId}/data-grants/connection',
  bodyLimit: 16 * 1024,
  input: {
    params: InCompany,
    body: z.object({ to: GrantTo, connectionId: ConnectionId, access: ConnectionAccess }).strict(),
  },
  success: { status: 204 },
  failures: GRANT_FAILURES,
})

export const setLakeAccess = defineOperation({
  id: 'setLakeAccess',
  summary:
    'Replaces what a person, a group or the whole company reads of the lake, for an owner or an administrator.',
  method: 'PUT',
  path: '/api/companies/{companyId}/data-grants/lake',
  bodyLimit: 64 * 1024,
  input: { params: InCompany, body: z.object({ to: GrantTo, lake: LakeAccess }).strict() },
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
