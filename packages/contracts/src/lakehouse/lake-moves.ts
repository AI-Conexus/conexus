import { z } from 'zod'
import { defineOperation } from '../core/operation.ts'
import { CompanyId } from '../identity/companies.ts'
import { PersonId } from '../identity/identity.ts'
import { TeamId } from '../identity/teams.ts'
import { LakeTableId, LakeTableName } from './lake-copies.ts'
import { LakeFolder } from './lake-folders.ts'
import { LAKE_LAYERS } from './lake-layers.ts'
import { TreatmentModelId } from './treatment.ts'

/** A business treatment whose SQL or tests read a table: a move of the table rewrites them. */
export const TableReader = z.object({ id: TreatmentModelId, name: LakeTableName })
export type TableReader = z.infer<typeof TableReader>

const OfTable = z.object({
  companyId: CompanyId,
  layer: z.enum(LAKE_LAYERS),
  table: LakeTableName,
})
const READ = ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'] as const

export const listTableReaders = defineOperation({
  id: 'listTableReaders',
  summary: 'Lists the treatments a move of this table would rewrite, to warn before it.',
  method: 'GET',
  path: '/api/companies/{companyId}/lake-layers/{layer}/tables/{table}/readers',
  bodyLimit: 1024,
  input: { params: OfTable },
  success: { status: 200, body: z.array(TableReader) },
  failures: READ,
})

/** Whose reading of a table a move changes: the whole company, a group or a person. */
export const ReachTarget = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('COMPANY') }),
  z.object({ kind: z.literal('TEAM'), teamId: TeamId, name: z.string() }),
  z.object({ kind: z.literal('PERSON'), personId: PersonId, name: z.string() }),
])
export type ReachTarget = z.infer<typeof ReachTarget>

/** The identity of a table a move takes: the copied table's for Prata, the model's for Ouro. */
export const MovedTableId = z.union([LakeTableId, TreatmentModelId])
export type MovedTableId = z.infer<typeof MovedTableId>

/** Why the Hub will not move a table: the read before a move answers these as the move does. */
export const TABLE_MOVE_REFUSALS = [
  'LAKE_NOT_READY',
  'LAKE_TABLE_MOVE_BRONZE',
  'LAKE_TABLE_NAME_TOO_LONG',
  'LAKE_TABLE_NAME_TAKEN',
  'LAKE_TABLE_MOVE_UNREWRITABLE',
  'LAKE_TABLE_MOVE_TREATING',
  'CONNECTION_REMOVING',
] as const

export const getTableMoveReach = defineOperation({
  id: 'getTableMoveReach',
  summary:
    'Says by name who stops and who starts reading a Silver or Gold table if it moves into a folder, or out of any, for an owner or an administrator.',
  method: 'GET',
  path: '/api/companies/{companyId}/lake-layers/{layer}/tables/{table}/move-reach',
  access: 'readDataGrants',
  bodyLimit: 1024,
  input: { params: OfTable, query: z.strictObject({ folder: LakeFolder.optional() }) },
  success: {
    status: 200,
    body: z.object({ loses: z.array(ReachTarget), gains: z.array(ReachTarget) }),
  },
  failures: [...READ, ...TABLE_MOVE_REFUSALS],
})

export const moveLakeTable = defineOperation({
  id: 'moveLakeTable',
  summary:
    'Moves a Silver or Gold table into a folder, or out of any, renaming it in the lake and in the treatments that read it.',
  method: 'POST',
  path: '/api/companies/{companyId}/lake-layers/{layer}/tables/{table}/move',
  write: {
    kind: 'command',
    onlyAt: 'tableId',
    outside: 'the move, with the table, its old name and the new one, before the lake renames it',
  },
  bodyLimit: 1024,
  input: {
    params: OfTable,
    body: z.strictObject({ folder: LakeFolder.nullable(), tableId: MovedTableId }),
  },
  success: {
    status: 200,
    body: z.object({ name: LakeTableName, rewritten: z.array(TableReader) }),
  },
  failures: [
    ...READ,
    'REQUEST_MALFORMED',
    ...TABLE_MOVE_REFUSALS,
    'COPY_AWS_UNAVAILABLE',
    'WRITE_STALE',
  ],
})

export const getMovedLakeTable = defineOperation({
  id: 'getMovedLakeTable',
  summary:
    'Reads the name a Silver or Gold table has now, when a move renamed the one the address names, so the old address opens it.',
  method: 'GET',
  path: '/api/companies/{companyId}/lake-layers/{layer}/tables/{table}/moved-to',
  bodyLimit: 1024,
  input: { params: OfTable },
  success: { status: 200, body: z.object({ name: LakeTableName }) },
  failures: READ,
})
