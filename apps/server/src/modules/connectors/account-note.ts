/**
 * A new login saved: the copy keeps which account its rows are of. Pasted keys that name another
 * account than the copy's may still be of it (a new token of the same system), which only the person
 * knows, so the save asks before it writes anything. A sign-in and a database tell for themselves.
 */
import type { ClientCredentialsAuth } from '@conexus/connector-sdk'
import type { ConnectionId, PersonId } from '@conexus/contracts'
import type { SQL } from 'drizzle-orm'
import type { CommandTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import { databaseAccount, keysAccount, signInAccount } from './account.ts'
import type { Deps } from './rows.ts'
import { connection } from './schema.ts'

type Fields = Readonly<Record<string, string | undefined>>

/** `before` is the sealed text of the old keys; an older shape of the connector's counts as unknown. */
export async function noteKeys(
  deps: Deps,
  tx: CommandTx,
  input: Readonly<{
    id: ConnectionId
    auth: ClientCredentialsAuth
    before: string
    pasted: Fields
    sameAccount: boolean | undefined
    by: PersonId
  }>,
) {
  const { id, auth, by } = input
  const held = await deps.accounts.held(tx, id)
  if (held === undefined) return
  const old = auth.credential.safeParse(JSON.parse(input.before))
  const before = old.success ? keysAccount(auth, old.data) : 'unreadable'
  const account = keysAccount(auth, input.pasted)
  // The copied account, or one the person already answered about: the answer kept stands.
  if (account === (held.account ?? before) || account === held.answered)
    return deps.accounts.note(tx, id, { before })
  if (input.sameAccount === undefined) throw new Failure('CONNECTION_ACCOUNT_UNKNOWN')
  const answer = { account, same: input.sameAccount, by }
  await deps.accounts.note(tx, id, { before, answer })
}

export async function noteDatabase(deps: Deps, tx: CommandTx, id: ConnectionId, before: Fields) {
  if ((await deps.accounts.held(tx, id)) !== undefined)
    await deps.accounts.note(tx, id, { before: databaseAccount(before) })
}

/** Before the row takes the new sign-in. */
export async function noteSignIn(
  deps: Deps,
  tx: CommandTx,
  where: SQL | undefined,
  id: ConnectionId,
) {
  if ((await deps.accounts.held(tx, id)) === undefined) return
  const [old] = await tx
    .select({ ref: connection.accountRef, linkedAt: connection.linkedAt })
    .from(connection)
    .where(where)
    .for('no key update')
  if (old === undefined) return
  const before = signInAccount(old.ref, String(old.linkedAt))
  await deps.accounts.note(tx, id, { before })
}
