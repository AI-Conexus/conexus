import { ConnectorId } from '@conexus/contracts'
import type { CommandTx } from '../../infra/database/database.ts'
import { recordAdmin } from '../../platform/audit/index.ts'
import type { OfConnection } from './rows.ts'

/** The line of one connection's act, in the act's transaction. */
export function recordConnection(
  tx: CommandTx,
  input: OfConnection,
  kind: 'CONNECTION_LINKED' | 'CONNECTION_REMOVED',
  connector: string,
): Promise<void> {
  return recordAdmin(
    tx,
    input.companyId,
    { personId: input.person.id, kind: 'MEMBER' },
    { kind, connectionId: input.connectionId, connector: ConnectorId.parse(connector) },
  )
}

/** The line of each connection a delete took. */
export async function recordRemoved(
  tx: CommandTx,
  input: OfConnection,
  rows: readonly { connector: string }[],
): Promise<void> {
  for (const { connector } of rows) {
    await recordConnection(tx, input, 'CONNECTION_REMOVED', connector)
  }
}
