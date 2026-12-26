import type { CompanyId, TableCreated } from '@conexus/hub-api'
import {
  ConnectionId,
  ConnectorId,
  LakeTableId,
  LakeTableName,
  SourceTableId,
} from '@conexus/hub-api'
import type { SQL } from 'drizzle-orm'
import { and, desc, eq, gt, or } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import type { CopySource } from '../connectors/public.ts'
import { personNameColumn } from '../identity/public.ts'
import { lakeCopy, lakeRun, lakeTable, lakeTableRun, stillMarked } from './tables.ts'

/** The columns `createdOf` reads; the name is null when no person was recorded. */
export const CREATED_COLUMNS = {
  createdAt: lakeTable.createdAt,
  createdByName: personNameColumn(lakeTable.createdBy),
}

/** Whole or null, never half: a table marked before the Hub recorded it has no date. */
export function createdOf(row: {
  createdAt: Date | null
  createdByName: string | null
}): TableCreated | null {
  if (row.createdAt === null) return null
  return {
    at: row.createdAt.toISOString(),
    by: row.createdByName === null ? null : { name: row.createdByName },
  }
}

/** A column as `lake_table.columns` stores it: its description is the Portuguese text the copy wrote. */
export const StoredColumns = z.array(
  z.object({ name: z.string(), type: z.string(), description: z.string().nullable() }),
)

const Marked = z.object({
  id: LakeTableId,
  connectionId: ConnectionId,
  connectorId: ConnectorId,
  source: SourceTableId,
  name: LakeTableName,
  silverName: LakeTableName.nullable(),
  columns: StoredColumns,
})

function inLakeSpelling({ name, type, description }: z.infer<typeof Marked>['columns'][number]) {
  return { name: name.toLowerCase(), type, description }
}

/** Each copied table's columns as the lake holds them, by its source; none for one with no copy yet. */
export async function copiedColumns(tx: ReadTx, connectionId: ConnectionId) {
  const rows = await tx
    .select({ source: lakeTable.sourceTable, columns: lakeTable.columns })
    .from(lakeTable)
    .where(and(eq(lakeTable.connectionId, connectionId), stillMarked))
  return new Map(rows.map((row) => [row.source, StoredColumns.parse(row.columns)]))
}

/**
 * Each table's newest round that wrote it, among the rounds `of` names: the lake applied the table,
 * or a complete round brought rows and only held its deletions back.
 */
export function lastWritingRounds(tx: ReadTx, of?: SQL) {
  return tx
    .selectDistinctOn([lakeTableRun.tableId], {
      tableId: lakeTableRun.tableId,
      runId: lakeTableRun.runId,
      endedAt: lakeRun.endedAt,
    })
    .from(lakeTableRun)
    .innerJoin(
      lakeRun,
      and(eq(lakeRun.companyId, lakeTableRun.companyId), eq(lakeRun.id, lakeTableRun.runId)),
    )
    .where(
      and(
        of,
        or(
          eq(lakeTableRun.applied, true),
          and(gt(lakeTableRun.written, 0), eq(lakeRun.outcome, 'COMPLETE')),
        ),
      ),
    )
    .orderBy(lakeTableRun.tableId, desc(lakeRun.startedAt))
}

/** When each copied table was last written, by its id; a table no round wrote is absent. */
export async function lastWritesOf(tx: ReadTx): Promise<ReadonlyMap<string, Date>> {
  const rows = await lastWritingRounds(tx)
  return new Map(
    rows.flatMap((row) => (row.endedAt === null ? [] : [[row.tableId, row.endedAt] as const])),
  )
}

/** The `silver` table's own name; null gives it the copy's name back. */
export async function renameSilverTable(
  tx: CommandTx,
  id: LakeTableId,
  name: LakeTableName | null,
) {
  await tx.update(lakeTable).set({ silverName: name }).where(eq(lakeTable.id, id))
}

/**
 * Every `silver` name a row holds, marked or waiting to be dropped: the database keeps a name until
 * the row goes, so a table cannot take it before.
 */
export async function heldSilverNames(tx: ReadTx): Promise<ReadonlySet<string>> {
  const rows = await tx
    .select({ name: lakeTable.name, silverName: lakeTable.silverName })
    .from(lakeTable)
  return new Set(rows.map((row) => row.silverName ?? row.name))
}

export async function markedTablesOf(tx: ReadTx) {
  const rows = await tx
    .select({
      id: lakeTable.id,
      connectionId: lakeTable.connectionId,
      connectorId: lakeCopy.connectorId,
      source: lakeTable.sourceTable,
      name: lakeTable.name,
      silverName: lakeTable.silverName,
      columns: lakeTable.columns,
      rows: lakeTable.rows,
      ...CREATED_COLUMNS,
    })
    .from(lakeTable)
    .innerJoin(
      lakeCopy,
      and(
        eq(lakeCopy.companyId, lakeTable.companyId),
        eq(lakeCopy.connectionId, lakeTable.connectionId),
      ),
    )
    .where(stillMarked)
  return rows.map((row) => {
    const marked = Marked.parse(row)
    const appliedToCurrent = row.rows !== null
    const silverName = marked.silverName ?? marked.name
    const created = createdOf(row)
    return {
      ...marked,
      silverName,
      columns: marked.columns.map(inLakeSpelling),
      appliedToCurrent,
      created,
    }
  })
}

/** A column as the engine names its type: the copy's `text` is the engine's `varchar`. */
const ENGINE_TYPE: Readonly<Record<string, string>> = {
  text: 'varchar',
  numeric: 'decimal',
  binary: 'varbinary',
}

/**
 * The tables the lake holds in `bronze`: each copied table a round has applied, with its label and
 * the name its connector declares, its columns as the engine names them, and when it was last
 * written (`lastWritesOf`; null for none).
 */
export async function copiedTablesOf(
  source: Pick<CopySource, 'labelLookup'>,
  tx: ReadTx,
  companyId: CompanyId,
) {
  const declaredLabelOf = await source.labelLookup(tx, companyId)
  const rows = await tx
    .select({
      id: lakeTable.id,
      connectionId: lakeTable.connectionId,
      source: lakeTable.sourceTable,
      name: lakeTable.name,
      label: lakeTable.label,
      columns: lakeTable.columns,
      rows: lakeTable.rows,
    })
    .from(lakeTable)
    .where(stillMarked)
  const writes = await lastWritesOf(tx)
  return rows
    .filter((row) => row.rows !== null)
    .map((row) => {
      const { connectionId, source, name, columns } = Marked.pick({
        connectionId: true,
        source: true,
        name: true,
        columns: true,
      }).parse(row)
      return {
        name,
        label: row.label,
        localizedLabel: declaredLabelOf({ connectionId, source }),
        columns: columns.map(inLakeSpelling).map((column) => ({
          name: column.name,
          type: ENGINE_TYPE[column.type] ?? column.type,
        })),
        copiedAt: writes.get(row.id) ?? null,
      }
    })
}
