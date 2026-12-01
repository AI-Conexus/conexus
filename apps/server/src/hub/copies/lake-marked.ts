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
import { lakeCopy, lakeTable } from './tables.ts'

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
