import type { CompanyId, ConnectionId } from '@conexus/hub-api'
import { and, eq } from 'drizzle-orm'
import type { CommandTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { connection } from './tables.ts'

type Of = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/**
 * Whether Desligar began on the connection (`REMOVING`, #2336). The row is held against that write
 * until the transaction ends: what this transaction starts commits first and Desligar sees it, or
 * the write is first and this answers true.
 */
export async function isRemoving(tx: CommandTx, at: Of): Promise<boolean> {
  const [row] = await tx
    .select({ state: connection.state })
    .from(connection)
    .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId)))
    .for('share')
  return row?.state === 'REMOVING'
}

/** Refuses what would start work on a connection that is being disconnected. */
export async function refuseRemoving(tx: CommandTx, at: Of): Promise<void> {
  if (await isRemoving(tx, at)) throw new Failure('CONNECTION_REMOVING')
}
