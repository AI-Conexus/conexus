import {
  ConnectionId,
  ConnectorId,
  LakeTableId,
  LakeTableName,
  LakeTableSummary,
  SourceTableId,
} from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import type { ReadTx } from '../../platform/database.ts'
import { lakeCopy, lakeRun, lakeTable } from './tables.ts'

const Marked = z.object({
  id: LakeTableId,
  connectionId: ConnectionId,
  connectorId: ConnectorId,
  source: SourceTableId,
  name: LakeTableName,
  columns: LakeTableSummary.shape.columns,
})

function inLakeSpelling({ name, type, description }: z.infer<typeof Marked>['columns'][number]) {
  return { name: name.toLowerCase(), type, description }
}

export async function markedTablesOf(tx: ReadTx) {
  const rows = await tx
    .select({
      id: lakeTable.id,
      connectionId: lakeTable.connectionId,
      connectorId: lakeCopy.connectorId,
      source: lakeTable.sourceTable,
      name: lakeTable.name,
      columns: lakeTable.columns,
      rows: lakeTable.rows,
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
    return { ...marked, columns: marked.columns.map(inLakeSpelling), appliedToCurrent }
  })
}

/** A column as the engine names its type: the copy's `text` is the engine's `varchar`. */
const ENGINE_TYPE: Readonly<Record<string, string>> = {
  text: 'varchar',
  numeric: 'decimal',
  binary: 'varbinary',
}

/**
 * The tables the lake holds in `current`: each copied table a round has applied, with its label, its
 * columns as the engine names them, and when the round that brought it last ended (`null` for none).
 */
export async function copiedTablesOf(tx: ReadTx) {
  const rows = await tx
    .select({
      id: lakeTable.id,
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
      const marked = Marked.pick({ id: true, name: true, columns: true }).parse(row)
      const columns = marked.columns.map(({ name, type }) => ({
        name: name.toLowerCase(),
        type: ENGINE_TYPE[type] ?? type,
      }))
      return { id: marked.id, name: marked.name, label: row.label, columns, copiedAt: row.copiedAt }
    })
}
