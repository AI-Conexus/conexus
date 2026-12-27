import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { and, eq, ne } from 'drizzle-orm'
import type { CommandTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { connection } from './tables.ts'

type Of = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

/** For a write that may land after Desligar began: it touches no connection being disconnected. */
export const NOT_REMOVING = ne(connection.state, 'REMOVING')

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
