/**
 * What the copy asks before it drops the rows of one account: which account the login is of now,
 * and whether it reaches the source.
 */
import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { and, eq } from 'drizzle-orm'
import { z } from 'zod'
import { open } from '../../infra/crypto/seal.ts'
import type { ReadTx } from '../../infra/database/database.ts'
import { databaseAccount, keysAccount, signInAccount } from './account.ts'
import { checked } from './check.ts'
import type { CopyRefused } from './copy-columns.ts'
import { refusedBy } from './copy-columns.ts'
import { loginOf } from './copy-login.ts'
import { scopeOf } from './copy-source-database.ts'
import type { OpenedConnection } from './executor.ts'
import { valuesOf } from './executor.ts'
import type { Deps } from './rows.ts'
import { sealContext, sealedOf, sealOf } from './rows.ts'
import { connection } from './schema.ts'
import { openedIn } from './testing.ts'
import { sessionFor } from './tokens.ts'

type Where = Readonly<{ companyId: CompanyId; connectionId: ConnectionId }>

const Fields = z.record(z.string(), z.string())

export async function accountIn(deps: Deps, tx: ReadTx, at: Where): Promise<string> {
  const [row] = await tx
    .select({ connector: connection.connectorId })
    .from(connection)
    .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId)))
  const source = deps.databases.find((each) => each.id === row?.connector)
  if (source !== undefined) {
    const context = sealContext({
      id: at.connectionId,
      companyId: at.companyId,
      connector: sealOf(source),
    })
    const plain = open(deps.sealKeys, context, await sealedOf(tx, at.connectionId)).reveal()
    return databaseAccount(Fields.parse(JSON.parse(plain)))
  }
  const found = await openedIn(deps, tx, at)
  const { auth } = found.connector
  return auth.kind === 'client_credentials'
    ? keysAccount(auth, valuesOf(found, auth))
    : signInAccount(found.accountRef, found.linkedAt)
}

/** Pasted keys are proven by the connector's check read, as Testar does it. */
async function keysProven(deps: Deps, at: Where, found: OpenedConnection) {
  const session = sessionFor(deps, scopeOf(at), found)
  const check = await deps.limits.inTurn(found.id, deps.callDeadlineMs, () =>
    checked({ ...deps, session }, found),
  )
  if ('kind' in check) return refusedBy('COPY_SOURCE_UNREACHABLE')
  switch (check.result) {
    case 'WORKING':
    // The key was taken; what it may read is the round's to say.
    case 'READ_REFUSED':
      return null
    case 'AUTH_REFUSED':
      return refusedBy('COPY_SOURCE_NEEDS_REAUTH', check.native)
    case 'BUSY':
    case 'UNREACHABLE':
      return refusedBy('COPY_SOURCE_UNREACHABLE', check.native)
    case 'UNREADABLE':
      return refusedBy('COPY_SOURCE_UNREADABLE', check.native)
    case 'APP_REFUSED':
      return refusedBy('COPY_SOURCE_REFUSED', check.native)
    default:
      return check satisfies never
  }
}

/**
 * Null: the login reaches the source. A database's login is proven by its discovery, which makes
 * the connection ACTIVE; a sign-in's by the provider's renewal.
 */
export async function proven(deps: Deps, at: Where): Promise<CopyRefused | null> {
  const [row] = await deps.database.read(scopeOf(at), (tx) =>
    tx
      .select({ connector: connection.connectorId, state: connection.state })
      .from(connection)
      .where(and(eq(connection.id, at.connectionId), eq(connection.companyId, at.companyId))),
  )
  if (row?.state === 'NEEDS_REAUTH') return refusedBy('COPY_SOURCE_NEEDS_REAUTH')
  if (deps.databases.some((each) => each.id === row?.connector))
    return row?.state === 'ACTIVE' ? null : refusedBy('COPY_SOURCE_UNREACHABLE')
  const found = await deps.database.read(scopeOf(at), (tx) => openedIn(deps, tx, at))
  if (found.connector.auth.kind === 'client_credentials') return keysProven(deps, at, found)
  const login = await loginOf(deps, scopeOf(at), found)
  return login.kind === 'LOGIN' ? null : login
}
