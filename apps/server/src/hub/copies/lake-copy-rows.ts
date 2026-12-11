import { randomUUID } from 'node:crypto'
import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import type { CommandTx } from '../../platform/database.ts'
import type { CopyColumn, CopyTable } from '../connectors/public.ts'
import { portugueseOf } from '../connectors/public.ts'
import { lakeTable } from './tables.ts'

export type Added = Readonly<{ declaration: CopyTable; source: string; name: string }>
export type CopyAt = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/** The advisory lock every writer of a connection's copy holds. */
export function copyLock(connectionId: ConnectionId): string {
  return `conexus.lake-copy:${connectionId}`
}

export async function addRows(
  tx: CommandTx,
  at: CopyAt,
  add: readonly Added[],
  columns: ReadonlyMap<string, readonly CopyColumn[]>,
) {
  for (const table of add)
    await tx.insert(lakeTable).values({
      id: randomUUID(),
      companyId: at.companyId,
      connectionId: at.connectionId,
      sourceTable: table.source,
      name: table.name,
      label: portugueseOf(table.declaration.label),
      columns: columns.get(table.source) ?? [],
    })
}
