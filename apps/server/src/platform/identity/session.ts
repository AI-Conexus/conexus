import { Person, PersonId } from '@conexus/contracts'
import { and, eq, gt, sql } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { SessionReader } from '../../infra/http/access.ts'
import type { Auth } from './auth.ts'
import { endOfLifetime } from './auth.ts'
import { inLibrary } from './auth-refusals.ts'
import { session, user } from './schema.ts'

/**
 * The library reads, renews and ends sessions; `capAtTotalLifetime` in auth.ts bounds a renewal. A
 * release without that bound renewed a session past its total, so the total is read here too
 * (docs/reference/boundaries.md, "The session's total lifetime").
 */
export function createSessionReader(deps: { auth: Auth }): SessionReader {
  return async ({ headers }) => {
    const found = await inLibrary(() =>
      deps.auth.api.getSession({
        headers,
        query: { disableCookieCache: true },
        returnHeaders: true,
      }),
    )
    const session = found.response
    if (session === null) return { kind: 'SIGNED_OUT' }
    if (Date.now() >= endOfLifetime(session.session.createdAt)) return { kind: 'SIGNED_OUT' }
    return {
      kind: 'SIGNED_IN',
      person: Person.parse(session.user),
      sessionToken: session.session.token,
      setCookie: found.headers.getSetCookie(),
    }
  }
}

/**
 * The id of a live Hub session, by its token or by its id, as an app's door asks it outside the
 * library: past its idle deadline or its total lifetime the session counts as ended (security S18).
 */
export async function liveHubSession(
  tx: ReadTx,
  by: { token: string } | { id: string },
): Promise<string | undefined> {
  const [row] = await tx
    .select({ id: session.id, createdAt: session.createdAt })
    .from(session)
    .where(
      and(
        'token' in by ? eq(session.token, by.token) : eq(session.id, by.id),
        gt(session.expiresAt, sql`statement_timestamp()`),
      ),
    )
  if (row === undefined || Date.now() >= endOfLifetime(row.createdAt)) return undefined
  return row.id
}

/**
 * The person's address, read outside any company: taking a person's access to an app also closes
 * their open invitations to it, and the company's scope reads no one who only holds an invitation
 * (step 18).
 */
export async function addressOf(tx: ReadTx, personId: PersonId): Promise<string | undefined> {
  const [row] = await tx.select({ email: user.email }).from(user).where(eq(user.id, personId))
  return row?.email
}

/** The person's name, which an app sees as its caller's. */
export async function personNameOf(tx: ReadTx, personId: PersonId): Promise<string | undefined> {
  const [row] = await tx.select({ name: user.name }).from(user).where(eq(user.id, personId))
  return row?.name
}

/**
 * Holds the person's live session, by its token, until the commit, so a session revoked meanwhile
 * cannot finish the write: a refusal is `SESSION_REQUIRED`.
 */
export async function holdSession(
  tx: CommandTx,
  input: { sessionToken: string; personId: PersonId },
): Promise<void> {
  const [active] = await tx
    .select({ id: session.id })
    .from(session)
    .where(
      and(
        eq(session.token, input.sessionToken),
        eq(session.userId, input.personId),
        sql`${session.expiresAt} > statement_timestamp()`,
      ),
    )
    .for('share')
  if (active === undefined) throw new Failure('SESSION_REQUIRED')
}

/** The person an address belongs to, in any company: callers check what that person holds in theirs. */
export async function personIdOfAddress(tx: ReadTx, email: string): Promise<PersonId | undefined> {
  const [row] = await tx
    .select({ id: user.id })
    .from(user)
    .where(eq(user.email, email.toLowerCase()))
  return row === undefined ? undefined : PersonId.parse(row.id)
}
