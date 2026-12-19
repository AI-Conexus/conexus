import { randomUUID } from 'node:crypto'
import type { CompanyId, ConnectionId, PersonId } from '@conexus/hub-api'
import type { CommandTx } from '../../platform/database.ts'
import type { CopyColumn, CopyTable } from '../connectors/public.ts'
import { portugueseOf } from '../connectors/public.ts'
import { lakeTable } from './tables.ts'

export type Added = Readonly<{ declaration: CopyTable; source: string; name: string }>
export type CopyAt = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>
/** When the tables were marked and by whom; `by` is null for the Hub's own lists. */
export type Created = Readonly<{ at: Date; by: PersonId | null }>

/** The advisory lock every writer of a connection's copy holds. */
export function copyLock(connectionId: ConnectionId): string {
  return `conexus.lake-copy:${connectionId}`
}

export async function addRows(
  tx: CommandTx,
  at: CopyAt,
  add: readonly Added[],
  columns: ReadonlyMap<string, readonly CopyColumn[]>,
  created: Created,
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
      createdAt: created.at,
      createdBy: created.by,
    })
}
