import {
  LAKE_FOLDER_MAX,
  LAKE_FOLDER_PATTERN,
  LAKE_FULL_READ_DEFAULT,
  LAKE_FULL_READS,
  LAKE_INTERVALS,
  LAKE_LAYERS,
  LAKE_RUN_FAILURE_CODES,
  LAKE_TABLE_NAME_PATTERN,
  SOURCE_TABLE_ID_PATTERN,
  SYSTEM_CODE_MAX,
  SYSTEM_MESSAGE_MAX,
  SYSTEM_REFERENCE_MAX,
} from '@conexus/contracts'
import { isNull, sql } from 'drizzle-orm'
import {
  bigint,
  boolean,
  check,
  date,
  foreignKey,
  integer,
  jsonb,
  numeric,
  pgSchema,
  primaryKey,
  text,
  timestamp,
  unique,
  uniqueIndex,
  uuid,
} from 'drizzle-orm/pg-core'
import { SCOPE_ROLES, scoped } from '../../../infra/database/database.ts'
import { policy } from '../../../platform/identity/index.ts'
import { company } from '../../../platform/identity/public-schema.ts'
import { connection } from '../../connectors/public-schema.ts'

export const copies = pgSchema('copies')

const INTERVALS = sql.raw(LAKE_INTERVALS.map((interval) => `'${interval}'`).join(', '))
const FULL_READS = sql.raw(LAKE_FULL_READS.map((read) => `'${read}'`).join(', '))
const LAYERS = sql.raw(LAKE_LAYERS.map((layer) => `'${layer}'`).join(', '))
const OUTCOMES = ['COMPLETE', 'ERROR', 'INTERRUPTED'] as const
const OUTCOME_LIST = sql.raw(OUTCOMES.map((outcome) => `'${outcome}'`).join(', '))
/**
 * What the last answered dictionary read left owed on a marked table; null: found, nothing owed.
 * `MISSING`: the dictionary answered without it. `RETURNED`: it is back and owes a whole read,
 * until a round's close applies it.
 */
export const LAKE_TABLE_SOURCE_STATES = ['MISSING', 'RETURNED'] as const
export type LakeTableSourceState = (typeof LAKE_TABLE_SOURCE_STATES)[number]
const SOURCE_STATES = sql.raw(LAKE_TABLE_SOURCE_STATES.map((state) => `'${state}'`).join(', '))
const FAILURE_CODES = sql.raw(LAKE_RUN_FAILURE_CODES.map((code) => `'${code}'`).join(', '))

function instant(name: string) {
  return timestamp(name, { withTimezone: true })
}

export const lakeCopy = copies.table(
  'lake_copy',
  {
    companyId: text('company_id').notNull(),
    connectorId: text('connector_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    interval: text('interval', { enum: LAKE_INTERVALS }).notNull(),
    startDate: date('start_date', { mode: 'string' }),
    createdAt: instant('created_at').notNull(),
    /** When the copies' clock starts the next round; null under MANUAL (`lake-clock.ts`). */
    nextDueAt: instant('next_due_at'),
    fullRead: text('full_read', { enum: LAKE_FULL_READS })
      .notNull()
      .default(LAKE_FULL_READ_DEFAULT),
    /** When the clock next reads every table; a time that passed is a whole read still owed. */
    fullDueAt: instant('full_due_at'),
    /** When the clock tries a failed round again; any start clears it (`lake-retry.ts`). */
    retryDueAt: instant('retry_due_at'),
    // The account the rows are of, while the login may be of another; null: of the login's (`lake-restart.ts`).
    copiedAccount: text('copied_account'),
    /** What the person answered when the Hub could not tell the new login's account from the copied one. */
    answeredAccount: text('answered_account'),
    answeredSame: boolean('answered_same'),
    answeredBy: uuid('answered_by'),
    answeredAt: instant('answered_at'),
    /** When the tables last left for another account. */
    restartedAt: instant('restarted_at'),
  },
  (table) => [
    primaryKey({ columns: [table.companyId, table.connectionId] }),
    foreignKey({
      name: 'lake_copy_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    foreignKey({
      name: 'lake_copy_connection_fkey',
      columns: [table.companyId, table.connectorId, table.connectionId],
      foreignColumns: [connection.companyId, connection.connectorId, connection.id],
    }).onDelete('cascade'),
    check('lake_copy_interval', sql`${table.interval} IN (${INTERVALS})`),
    check('lake_copy_full_read', sql`${table.fullRead} IN (${FULL_READS})`),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)

export const lakeRun = copies.table(
  'lake_run',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    startedAt: instant('started_at').notNull(),
    endedAt: instant('ended_at'),
    outcome: text('outcome', { enum: OUTCOMES }),
    whole: boolean('whole').notNull(),
    code: text('code', { enum: LAKE_RUN_FAILURE_CODES }),
    failedTable: text('failed_table'),
    systemStatus: integer('system_status'),
    systemCode: text('system_code'),
    systemMessage: text('system_message'),
    systemReference: text('system_reference'),
    /** The column whose type changed and its type before and after (`LakeColumnKind`), under `COPY_COLUMN_TYPE_CHANGED`. */
    changedColumn: text('changed_column'),
    changedFrom: jsonb('changed_from'),
    changedTo: jsonb('changed_to'),
    taskArn: text('task_arn'),
    /** The tables a save opened the round for; null on a round of every marked table. */
    onlyTables: text('only_tables').array(),
    /** The W3C `traceparent` of what opened the round, so its end joins the same trace; null on a round no trace opened. */
    traceParent: text('trace_parent'),
    /**
     * The round's parameter, which holds the source's credential, may still be in AWS. True from the
     * insert; only `drainMarked` (`lake-sweep.ts`) clears it, after AWS confirmed the delete.
     */
    parameterLeft: boolean('parameter_left').notNull().default(true),
    /**
     * The round's try in its retry chain (1 to 3). Not the task's `attempt`, which stays the start
     * attempt of this one round (decision 0076).
     */
    attempt: integer('attempt').notNull(),
    /** What the round was asked lets its failure be tried again: no first load, no confirmed-empty table. */
    retryable: boolean('retryable').notNull().default(false),
    /** The next try this round's failure set; cleared when it is dropped before it runs. */
    retryAt: instant('retry_at'),
    /** A database connection's round that lists its tables and copies none (criterion 19). */
    discovery: boolean('discovery').notNull().default(false),
    /** The person who first asked this round to stop; it stays however the round ends. */
    stoppedBy: text('stopped_by'),
    /** The person who asked for this round; null on the clock's and on a retry. */
    requestedBy: text('requested_by'),
    cpuAllocated: numeric('cpu_allocated', { precision: 5, scale: 2, mode: 'number' }),
    memoryAllocatedMib: integer('memory_allocated_mib'),
    cpuPeak: numeric('cpu_peak', { precision: 5, scale: 2, mode: 'number' }),
    memoryPeakMib: integer('memory_peak_mib'),
    machineSamples: jsonb('machine_samples'),
  },
  (table) => [
    // The connection's, not the copy's: unmarking the last table takes the copy, never the history
    // (card #2475). Only the connection leaving, or the company's lake, erases rounds.
    foreignKey({
      name: 'lake_run_connection_fkey',
      columns: [table.companyId, table.connectionId],
      foreignColumns: [connection.companyId, connection.id],
    }).onDelete('cascade'),
    unique('lake_run_company_id_id_key').on(table.companyId, table.id),
    check('lake_run_ended', sql`(${table.endedAt} IS NULL) = (${table.outcome} IS NULL)`),
    check(
      'lake_run_outcome',
      sql`${table.outcome} IS NULL OR ${table.outcome} IN (${OUTCOME_LIST})`,
    ),
    check(
      'lake_run_code',
      sql`${table.code} IS NULL OR (${table.outcome} = 'ERROR' AND ${table.code} IN (${FAILURE_CODES}))`,
    ),
    check(
      'lake_run_system',
      sql`(${table.systemStatus} IS NULL AND ${table.systemCode} IS NULL AND ${table.systemMessage} IS NULL AND ${table.failedTable} IS NULL) OR ${table.outcome} = 'ERROR'`,
    ),
    check(
      'lake_run_system_code',
      sql`char_length(${table.systemCode}) <= ${sql.raw(String(SYSTEM_CODE_MAX))}`,
    ),
    check(
      'lake_run_system_message',
      sql`char_length(${table.systemMessage}) <= ${sql.raw(String(SYSTEM_MESSAGE_MAX))}`,
    ),
    check(
      'lake_run_system_reference',
      sql`${table.systemReference} IS NULL OR (${table.outcome} = 'ERROR' AND char_length(${table.systemReference}) <= ${sql.raw(String(SYSTEM_REFERENCE_MAX))})`,
    ),
    check(
      'lake_run_task_arn',
      sql`${table.taskArn} IS NULL OR ${table.taskArn} LIKE 'arn:aws:ecs:%'`,
    ),
    check(
      'lake_run_changed',
      sql`(${table.code} IS DISTINCT FROM 'COPY_COLUMN_TYPE_CHANGED' AND ${table.changedColumn} IS NULL AND ${table.changedFrom} IS NULL AND ${table.changedTo} IS NULL) OR (${table.code} = 'COPY_COLUMN_TYPE_CHANGED' AND ${table.changedColumn} IS NOT NULL AND ${table.changedFrom} IS NOT NULL AND ${table.changedTo} IS NOT NULL)`,
    ),
    check('lake_run_attempt', sql`${table.attempt} >= 1`),
    check('lake_run_retry', sql`${table.retryAt} IS NULL OR ${table.outcome} = 'ERROR'`),
    check(
      'lake_run_machine',
      sql`(${table.cpuAllocated} IS NULL AND ${table.memoryAllocatedMib} IS NULL AND ${table.cpuPeak} IS NULL AND ${table.memoryPeakMib} IS NULL AND ${table.machineSamples} IS NULL) OR (${table.cpuAllocated} IS NOT NULL AND ${table.memoryAllocatedMib} IS NOT NULL AND ${table.cpuPeak} >= 0 AND ${table.memoryPeakMib} >= 0 AND ${table.machineSamples} IS NOT NULL AND ${table.endedAt} IS NOT NULL)`,
    ),
    uniqueIndex('lake_run_open_key').on(table.connectionId).where(sql`${table.endedAt} IS NULL`),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)

export const lakeTable = copies.table(
  'lake_table',
  {
    id: uuid('id').primaryKey(),
    companyId: text('company_id').notNull(),
    connectionId: uuid('connection_id').notNull(),
    sourceTable: text('source_table').notNull(),
    name: text('name').notNull(),
    /** The `silver` table's own name once moved into a folder; null while it is the copy's name. */
    silverName: text('silver_name'),
    label: text('label').notNull(),
    columns: jsonb('columns').notNull(),
    rows: bigint('rows', { mode: 'number' }),
    /** The bytes of the files of the table's current version, as the last round that applied it read them; null before, or unread. */
    bytes: bigint('bytes', { mode: 'number' }),
    /** When the table was marked; null for a table marked before the Hub recorded it. */
    createdAt: instant('created_at'),
    /**
     * When this row was marked, by the database's clock: a round that ended before it is of an
     * older table, whatever its name.
     */
    markedAt: instant('marked_at').notNull().defaultNow(),
    /** Who marked it. The account supplies the name even after membership ends. */
    createdBy: text('created_by'),
    lastRunId: uuid('last_run_id'),
    sourceState: text('source_state', { enum: LAKE_TABLE_SOURCE_STATES }),
    /** When a save unmarked it, while it is still to be dropped in AWS (card #2422). */
    unmarkedAt: instant('unmarked_at'),
    /** Where the source keeps a table of an account (its spreadsheet): a round asks that place alone. */
    place: text('place'),
    /** The last change of an account table's header a round saw (`ColumnsChanged`). */
    headerChange: jsonb('header_change'),
  },
  (table) => [
    foreignKey({
      name: 'lake_table_copy_fkey',
      columns: [table.companyId, table.connectionId],
      foreignColumns: [lakeCopy.companyId, lakeCopy.connectionId],
    }).onDelete('cascade'),
    foreignKey({
      name: 'lake_table_last_run_id_fkey',
      columns: [table.companyId, table.lastRunId],
      foreignColumns: [lakeRun.companyId, lakeRun.id],
    }).onDelete('set null'),
    unique('lake_table_company_id_id_key').on(table.companyId, table.id),
    unique('lake_table_source_key').on(table.companyId, table.connectionId, table.sourceTable),
    uniqueIndex('lake_table_name_key').on(table.companyId, sql`lower(${table.name})`),
    uniqueIndex('lake_table_silver_name_key').on(
      table.companyId,
      sql`lower(coalesce(${table.silverName}, ${table.name}))`,
    ),
    check(
      'lake_table_silver_name',
      sql`${table.silverName} ~ ${sql.raw(`'${LAKE_TABLE_NAME_PATTERN.source}'`)}`,
    ),
    check(
      'lake_table_source_table',
      sql`${table.sourceTable} ~ ${sql.raw(`'${SOURCE_TABLE_ID_PATTERN.source}'`)}`,
    ),
    check(
      'lake_table_name',
      sql`${table.name} ~ ${sql.raw(`'${LAKE_TABLE_NAME_PATTERN.source}'`)}`,
    ),
    check('lake_table_columns', sql`jsonb_typeof(${table.columns}) = 'array'`),
    check('lake_table_bytes', sql`${table.bytes} IS NULL OR ${table.bytes} >= 0`),
    check('lake_table_created', sql`${table.createdBy} IS NULL OR ${table.createdAt} IS NOT NULL`),
    check('lake_table_source_state', sql`${table.sourceState} IN (${SOURCE_STATES})`),
    check('lake_table_header_change', sql`jsonb_typeof(${table.headerChange}) = 'object'`),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)

/**
 * A table the copy still marks. A save that unmarks one leaves its row until AWS drops it
 * (`lake-unmark.ts`): whoever compares or shows marked tables reads through this. The row still holds
 * its source and names, so whoever asks what is free reads every row, as the drop does.
 */
export const stillMarked = isNull(lakeTable.unmarkedAt)

/**
 * A folder a person made in a layer, so it exists while empty. A folder is also the prefix of a
 * table's name, so the ones the names carry need no row here.
 */
export const lakeFolder = copies.table(
  'lake_folder',
  {
    companyId: text('company_id').notNull(),
    layer: text('layer', { enum: LAKE_LAYERS }).notNull(),
    path: text('path').notNull(),
    /** When a person made it; null for a folder made before the Hub kept the time (card #2338). */
    createdAt: instant('created_at'),
  },
  (table) => [
    primaryKey({ columns: [table.companyId, table.layer, table.path] }),
    foreignKey({
      name: 'lake_folder_company_id_fkey',
      columns: [table.companyId],
      foreignColumns: [company.id],
    }).onDelete('cascade'),
    check('lake_folder_layer', sql`${table.layer} IN (${LAYERS})`),
    check('lake_folder_path', sql`${table.path} ~ ${sql.raw(`'${LAKE_FOLDER_PATTERN.source}'`)}`),
    check(
      'lake_folder_path_length',
      sql`char_length(${table.path}) <= ${sql.raw(String(LAKE_FOLDER_MAX))}`,
    ),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)

export const lakeTableRun = copies.table(
  'lake_table_run',
  {
    runId: uuid('run_id').notNull(),
    /** No foreign key: the row of a round stays after its table is unmarked (card #2475). */
    tableId: uuid('table_id').notNull(),
    /**
     * The table as the round carried it, which is all that names it once unmarked. Null only on a
     * row an image from before these columns wrote.
     */
    tableName: text('table_name'),
    sourceTable: text('source_table'),
    tableLabel: text('table_label'),
    companyId: text('company_id').notNull(),
    read: integer('read').notNull(),
    written: integer('written').notNull(),
    rows: bigint('rows', { mode: 'number' }).notNull(),
    whole: boolean('whole').notNull(),
    /** The table's copy in the round; null before it began or ended, and in a round with no times. */
    startedAt: instant('started_at'),
    endedAt: instant('ended_at'),
    /** The lake applied the table in this round, as the task said; false for a table it held back, never reached, or from an older image. */
    applied: boolean('applied').notNull().default(false),
    /** A whole read's totals (`LakeTableTotals`); all three or none. */
    sourceBefore: bigint('source_before', { mode: 'number' }),
    sourceAfter: bigint('source_after', { mode: 'number' }),
    sourceLake: bigint('source_lake', { mode: 'number' }),
  },
  (table) => [
    primaryKey({ columns: [table.runId, table.tableId] }),
    foreignKey({
      name: 'lake_table_run_run_fkey',
      columns: [table.companyId, table.runId],
      foreignColumns: [lakeRun.companyId, lakeRun.id],
    }).onDelete('cascade'),
    check(
      'lake_table_run_counts',
      sql`${table.read} >= 0 AND ${table.written} >= 0 AND ${table.rows} >= 0`,
    ),
    check(
      'lake_table_run_totals',
      sql`num_nulls(${table.sourceBefore}, ${table.sourceAfter}, ${table.sourceLake}) IN (0, 3)`,
    ),
    policy(SCOPE_ROLES.COMPANY, 'all', sql`company_id = ${scoped.companyId}`),
  ],
)
