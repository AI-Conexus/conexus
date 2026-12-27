import { LAKE_LAYERS } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import {
  check,
  foreignKey,
  index,
  pgSchema,
  text,
  timestamp,
  unique,
  uuid,
} from 'drizzle-orm/pg-core'
import { SCOPE_ROLES, scoped } from '../../infra/database/database.ts'
import { policy } from '../../platform/identity/index.ts'
import { company, member, team } from '../../platform/identity/public-schema.ts'
import { connection } from '../connectors/public-schema.ts'
import { lakeTable } from '../lakehouse/ingestion/public-schema.ts'
import { treatmentModel } from '../lakehouse/transformation/public-schema.ts'

// The access's own schema: what a company lets a person, a group or everyone use. A grant only
// adds; none denies. Not the connectors' project_connection, which releases a connection to a Projeto.
export const access = pgSchema('access')

export const DATA_GRANT_TO_KINDS = ['COMPANY', 'TEAM', 'PERSON'] as const
export const DATA_GRANT_ON_KINDS = [
  'CONNECTION',
  'TOOL',
  'LAYER',
  'FOLDER',
  'LAKE_TABLE',
  'TREATMENT_MODEL',
] as const
export const DATA_GRANT_LEVELS = ['READ', 'WRITE'] as const

const TO_KINDS = sql.raw(DATA_GRANT_TO_KINDS.map((kind) => `'${kind}'`).join(', '))
const ON_KINDS = sql.raw(DATA_GRANT_ON_KINDS.map((kind) => `'${kind}'`).join(', '))
const LEVELS = sql.raw(DATA_GRANT_LEVELS.map((level) => `'${level}'`).join(', '))
const LAYERS = sql.raw(LAKE_LAYERS.map((layer) => `'${layer}'`).join(', '))

export const dataGrant = access.table(
  'data_grant',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    toKind: text('to_kind', { enum: DATA_GRANT_TO_KINDS }).notNull(),
    personId: text('person_id'),
    teamId: text('team_id'),
    onKind: text('on_kind', { enum: DATA_GRANT_ON_KINDS }).notNull(),
    connectionId: uuid('connection_id'),
    // TOOL: the kit's operation.
    operationId: text('operation_id'),
    // CONNECTION: WRITE includes READ.
    level: text('level', { enum: DATA_GRANT_LEVELS }),
    // LAYER: the whole layer. FOLDER: the folder's layer. LAKE_TABLE: which side of the copied table,
    // its `bronze` one or the `silver` one made from it. A `gold` table is a treatment's model, so it
    // carries no layer.
    layer: text('layer', { enum: LAKE_LAYERS }),
    // FOLDER: the prefix of the names it covers, `LakeFolder` of the contract.
    folder: text('folder'),
    lakeTableId: uuid('lake_table_id'),
    treatmentModelId: text('treatment_model_id'),
    // No foreign key to the person, as connector_write (data D17).
    grantedBy: text('granted_by').notNull(),
    grantedAt: timestamp('granted_at', { withTimezone: true }).notNull(),
  },
  (table) => [
    foreignKey({
      name: 'data_grant_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    // Each target and each thing granted is the row's company's, and a grant on what is gone means
    // nothing, so it leaves with it. MATCH SIMPLE: the columns another kind leaves null check nothing.
    foreignKey({
      name: 'data_grant_member_fkey',
      columns: [table.companyId, table.personId],
      foreignColumns: [member.organizationId, member.userId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'data_grant_team_fkey',
      columns: [table.companyId, table.teamId],
      foreignColumns: [team.organizationId, team.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'data_grant_connection_fkey',
      columns: [table.companyId, table.connectionId],
      foreignColumns: [connection.companyId, connection.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'data_grant_lake_table_fkey',
      columns: [table.companyId, table.lakeTableId],
      foreignColumns: [lakeTable.companyId, lakeTable.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'data_grant_treatment_model_fkey',
      columns: [table.companyId, table.treatmentModelId],
      foreignColumns: [treatmentModel.companyId, treatmentModel.id],
    }).onDelete('cascade'),
    unique('data_grant_one_key')
      .on(
        table.companyId,
        table.toKind,
        table.personId,
        table.teamId,
        table.onKind,
        table.connectionId,
        table.operationId,
        table.layer,
        table.folder,
        table.lakeTableId,
        table.treatmentModelId,
      )
      .nullsNotDistinct(),
    index('data_grant_team_idx').on(table.companyId, table.teamId),
    index('data_grant_person_idx').on(table.companyId, table.personId),
    check('data_grant_to_kind', sql`${table.toKind} in (${TO_KINDS})`),
    check('data_grant_on_kind', sql`${table.onKind} in (${ON_KINDS})`),
    check('data_grant_level', sql`${table.level} in (${LEVELS})`),
    check('data_grant_layer', sql`${table.layer} in (${LAYERS})`),
    check(
      'data_grant_to',
      sql`(${table.toKind} = 'PERSON') = (${table.personId} is not null) and (${table.toKind} = 'TEAM') = (${table.teamId} is not null)`,
    ),
    // Each kind names exactly its own columns. A check passes on null, so every column a branch
    // needs is asked for by `is not null`.
    check(
      'data_grant_on',
      sql`(${table.connectionId} is not null) = (${table.onKind} in ('CONNECTION', 'TOOL'))
        and (${table.operationId} is not null) = (${table.onKind} = 'TOOL')
        and (${table.level} is not null) = (${table.onKind} = 'CONNECTION')
        and (${table.layer} is not null) = (${table.onKind} in ('LAYER', 'FOLDER', 'LAKE_TABLE'))
        and (${table.folder} is not null) = (${table.onKind} = 'FOLDER')
        and (${table.lakeTableId} is not null) = (${table.onKind} = 'LAKE_TABLE')
        and (${table.treatmentModelId} is not null) = (${table.onKind} = 'TREATMENT_MODEL')
        and (${table.onKind} <> 'LAKE_TABLE' or ${table.layer} in ('bronze', 'silver'))`,
    ),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)
