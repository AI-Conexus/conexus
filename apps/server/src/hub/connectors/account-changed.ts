/**
 * Whether "Conectar de novo" signed a connection in to another account, for each kind of login. When
 * it cannot be told, it counts as another: the copy is then read whole again, which loses nothing,
 * while the opposite would keep the old account's rows.
 */
import type { ConnectionId } from '@conexus/hub-api'
import type { SQL } from 'drizzle-orm'
import type { CommandTx } from '../../platform/database.ts'
import type { Deps } from './rows.ts'
import { connection } from './tables.ts'

type Fields = Readonly<Record<string, string | undefined>>

function differs(fields: readonly string[], before: Fields, after: Fields) {
  return fields.some((field) => before[field] !== after[field])
}

/** Pasted keys: by the fields the connector says name the account; with none it cannot be told. */
export function otherKeys(
  identifiedBy: readonly string[] | undefined,
  before: Fields,
  after: Fields,
) {
  return identifiedBy === undefined || differs(identifiedBy, before, after)
}

/** Another database; another user or password of the same one reads the same tables. */
export async function noteOtherDatabase(
  deps: Deps,
  tx: CommandTx,
  id: ConnectionId,
  { before, after }: Readonly<{ before: Fields; after: Fields }>,
) {
  if (differs(['host', 'port', 'database'], before, after)) await deps.accountChanged(tx, id)
}

/**
 * A sign-in at the provider, told by the account it reports, before the row takes the new one; a
 * connector that reports none cannot be told apart.
 */
export async function noteOtherSignIn(
  deps: Deps,
  tx: CommandTx,
  where: SQL | undefined,
  account: Readonly<{ id: ConnectionId; ref: string | null }>,
) {
  const [before] = await tx
    .select({ accountRef: connection.accountRef })
    .from(connection)
    .where(where)
    .for('no key update')
  if (account.ref === null || before?.accountRef !== account.ref)
    await deps.accountChanged(tx, account.id)
}
