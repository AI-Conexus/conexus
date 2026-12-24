import type { CompanyId, TableCreated } from '@conexus/hub-api'
import {
  ConnectionId,
  ConnectorId,
  LakeTableId,
  LakeTableName,
  SourceTableId,
} from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import type { CopySource } from '../connectors/public.ts'
import { personNameColumn } from '../identity/public.ts'
import { lakeCopy, lakeRun, lakeTable } from './tables.ts'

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
export async function copiedColumnsOf(tx: ReadTx, connectionId: ConnectionId) {
  const rows = await tx
    .select({ source: lakeTable.sourceTable, columns: lakeTable.columns })
    .from(lakeTable)
    .where(eq(lakeTable.connectionId, connectionId))
  return new Map(rows.map((row) => [row.source, StoredColumns.parse(row.columns)]))
}

/** The `silver` table's own name; null gives it the copy's name back. */
export async function renameSilverTable(
  tx: CommandTx,
  id: LakeTableId,
  name: LakeTableName | null,
) {
  await tx.update(lakeTable).set({ silverName: name }).where(eq(lakeTable.id, id))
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
 * the name its connector declares, its columns as the engine names them, and when the round that
 * brought it last ended (`null` for none).
 */
export async function copiedTablesOf(
  source: Pick<CopySource, 'labelLookup'>,
  tx: ReadTx,
  companyId: CompanyId,
) {
  const declaredLabelOf = await source.labelLookup(tx, companyId)
  const rows = await tx
    .select({
      connectionId: lakeTable.connectionId,
      source: lakeTable.sourceTable,
      name: lakeTable.name,
      label: lakeTable.label,
      columns: lakeTable.columns,
      rows: lakeTable.rows,
      copiedAt: lakeRun.endedAt,
    })
    .from(lakeTable)
    .leftJoin(
      lakeRun,
      and(eq(lakeRun.companyId, lakeTable.companyId), eq(lakeRun.id, lakeTable.lastRunId)),
    )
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
        copiedAt: row.copiedAt,
      }
    })
}
