import { setTimeout } from 'node:timers/promises'
import type {
  AppKeys,
  Grant,
  GrantAnswered,
  Native,
  Session,
  TokenSource,
} from '@conexus/connectors'
import {
  codeRequest,
  KEY_RENEW_AFTER_MS,
  keyRequest,
  refreshRequest,
  sessionOf,
} from '@conexus/connectors'
import type { CompanyId, ConnectionId } from '@conexus/contracts'
import { GRANT_DEADLINE_MS } from '@conexus/contracts'
import { and, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import { z } from 'zod'
import { Credential, open, seal } from '../../infra/crypto/seal.ts'
import type { CompanyScope } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { OAuthConnector } from './apps.ts'
import { appKeysOf, isOAuth } from './apps.ts'
import type { LoginFailure, OpenedConnection } from './executor.ts'
import { refuseKeyIn } from './key-state.ts'
import type { Deps } from './rows.ts'
import { ofCompany, sealContext, sealedOf } from './rows.ts'
import { connection } from './schema.ts'
import type { Where } from './send.ts'

// How long one refresh holds its connection (data D25), past the refresh's own 10 s deadline; a
// second caller rereads every step until it lands, fails or its own deadline ends.
const LEASE_MS = 30_000
const WAIT_STEP_MS = 200
/**
 * What an OAuth connection's seal holds (S32), instants in epoch milliseconds. A `longLived` login
 * has no `refresh` and is renewed with `access` from `renewAt` on.
 */
export const ConnectionTokens = z.object({
  access: z.string().min(1),
  refresh: z.string().min(1).optional(),
  expiresAt: z.number(),
  renewAt: z.number().optional(),
})
export type ConnectionTokens = z.infer<typeof ConnectionTokens>

/** What a grant leaves sealed, its seconds counted from now; a renewal that brought no new refresh token keeps the one `held`. */
export function tokensOfGrant(
  auth: OAuthConnector['auth'],
  granted: Extract<GrantAnswered, { kind: 'OK' }>,
  held?: ConnectionTokens,
): ConnectionTokens {
  const now = Date.now()
  const access = granted.accessToken
  const expiresAt = now + granted.expiresInSeconds * 1000
  if (auth.longLived !== undefined)
    return { access, expiresAt, renewAt: Math.min(expiresAt, now + KEY_RENEW_AFTER_MS) }
  const refresh = granted.refreshToken ?? held?.refresh
  return { access, expiresAt, ...(refresh === undefined ? {} : { refresh }) }
}

/** The tokens of an opened seal; a seal that does not hold them never opened (as the pasted fields). */
function tokensOf(credential: Credential): ConnectionTokens {
  try {
    return ConnectionTokens.parse(JSON.parse(credential.reveal()))
  } catch (cause) {
    if (!(cause instanceof SyntaxError || cause instanceof z.ZodError)) throw cause
    throw new Failure('SEAL_REFUSED', { details: { reason: 'tokens shape' }, cause })
  }
}

/** The tokens sealed to the connection's row, company and connector. */
export function sealTokens(
  deps: Pick<Deps, 'sealKeys'>,
  row: { id: ConnectionId; companyId: CompanyId; connector: OAuthConnector },
  tokens: ConnectionTokens,
) {
  return seal(deps.sealKeys, sealContext(row), Credential.parse(JSON.stringify(tokens)))
}

type AppRefused = Readonly<{ kind: 'APP_REFUSED'; native: Native }>

export type TokenFailure = LoginFailure | AppRefused

export type ConnectionSession = Session<TokenFailure>

/** The revision and tokens a refresh starts from: the opened row's, then each newer one this Testar saw. */
type Held = { revision: number; tokens: ConnectionTokens }

/** The key a sign-in keeps: the code's own, or the long one a `longLived` login trades it for. */
export async function signInGrant(
  deps: Deps,
  where: Where,
  connector: OAuthConnector,
  given: Readonly<{ code: string; verifier: string; redirectUri: string }>,
) {
  const app = appKeysOf(deps.apps, connector)
  const short = await deps.executor.grant(
    where,
    connector,
    codeRequest(connector.auth, app, given),
    [app.clientSecret, given.code, given.verifier],
    GRANT_DEADLINE_MS,
  )
  const { longLived } = connector.auth
  if (longLived === undefined || short.kind !== 'OK') return short
  return deps.executor.grant(
    where,
    connector,
    keyRequest(longLived.exchange, app, short.accessToken),
    [app.clientSecret, short.accessToken],
    GRANT_DEADLINE_MS,
  )
}

/** The session's grant ends when the key is due for renewal. */
function grantOf(tokens: ConnectionTokens): Grant {
  return { kind: 'TOKEN', token: tokens.access, expiresAt: tokens.renewAt ?? tokens.expiresAt }
}

/** The renewal the login declares: the long key's own call, else the refresh token's. */
function renewalOf(connector: OAuthConnector, app: AppKeys, tokens: ConnectionTokens) {
  const { auth } = connector
  if (auth.longLived !== undefined) return keyRequest(auth.longLived.renew, app, tokens.access)
  if (tokens.refresh === undefined)
    throw new Failure('SEAL_REFUSED', { details: { reason: 'tokens shape' } })
  return refreshRequest(auth, app, tokens.refresh)
}

const UNREACHABLE = { kind: 'UNREACHABLE', native: null } as const

/** One refresh's ground: whose company (and person, for a live call), the connection, and the revision and tokens it starts from. */
type Ground = Readonly<{
  deps: Deps
  scope: CompanyScope
  opened: OpenedConnection
  connector: OAuthConnector
  from: Held
}>

function ofRevision(g: Ground, revision: number) {
  return and(ofCompany(g.scope, g.opened.id), eq(connection.revision, revision))
}

async function reserve(g: Ground): Promise<boolean> {
  const reserved = await g.deps.database.command(g.scope, (tx) =>
    tx
      .update(connection)
      .set({ refreshUntil: sql`statement_timestamp() + ${`${LEASE_MS} milliseconds`}::interval` })
      .where(
        and(
          ofRevision(g, g.from.revision),
          // REMOVING renews for Desligar's own revoke.
          inArray(connection.state, ['NEW', 'ACTIVE', 'REMOVING']),
          or(isNull(connection.refreshUntil), lt(connection.refreshUntil, sql`now()`)),
        ),
      )
      .returning({ id: connection.id }),
  )
  return reserved.length === 1
}

/** Stores the new tokens on the revision the refresh started from; a row removed or connected again meanwhile keeps nothing. */
async function store(g: Ground, tokens: ConnectionTokens) {
  const row = { id: g.opened.id, companyId: g.scope.companyId, connector: g.connector }
  const sealed = sealTokens(g.deps, row, tokens)
  await g.deps.database.command(g.scope, (tx) =>
    tx
      .update(connection)
      .set({
        sealed: Buffer.from(sealed.blob),
        keyId: sealed.keyId,
        revision: g.from.revision + 1,
        refreshUntil: null,
      })
      .where(ofRevision(g, g.from.revision)),
  )
}

/** A refresh that failed gives the lease back; a refused grant reaches the key's owner with it, so who waits stops now. */
async function release(g: Ground, refused: boolean) {
  const fall = await g.deps.database.command(g.scope, async (tx) => {
    await tx.update(connection).set({ refreshUntil: null }).where(ofRevision(g, g.from.revision))
    if (!refused) return null
    const at = { companyId: g.scope.companyId, connectionId: g.opened.id }
    return refuseKeyIn(tx, at, { revision: g.from.revision })
  })
  if (fall !== null) await g.deps.connectionRefused(fall)
}

/** The row as it is now; its seal opened only when its revision is not the one already held. */
function reread(g: Ground) {
  return g.deps.database.read(g.scope, async (tx) => {
    const [row] = await tx
      .select({
        revision: connection.revision,
        state: connection.state,
        leased: sql<boolean>`coalesce(${connection.refreshUntil} > now(), false)`,
      })
      .from(connection)
      .where(ofCompany(g.scope, g.opened.id))
    if (row === undefined) throw new Failure('CONNECTION_NOT_FOUND')
    if (row.revision === g.from.revision) return { ...row, tokens: g.from.tokens }
    const context = sealContext({
      id: g.opened.id,
      companyId: g.scope.companyId,
      connector: g.connector,
    })
    const credential = open(g.deps.sealKeys, context, await sealedOf(tx, g.opened.id))
    return { ...row, tokens: tokensOf(credential) }
  })
}

/** The provider refused this grant before the caller asked: nothing was sent now. */
type RefusedBefore = Readonly<{ kind: 'REFUSED_BEFORE' }>

type Renewed = Grant | TokenFailure | RefusedBefore

type Turned = Readonly<{ answer: Renewed; held: Held | null }>

/** The refresh by who holds the lease, with its own deadline: a token the provider already turned must reach `store`. */
async function refreshed(g: Ground): Promise<Turned> {
  const { deps, connector, from } = g
  const app = appKeysOf(deps.apps, connector)
  const where = { connectionId: g.opened.id, connector: connector.id }
  const answered = await deps.executor.grant(
    where,
    connector,
    renewalOf(connector, app, from.tokens),
    [app.clientSecret, from.tokens.refresh ?? '', from.tokens.access].filter(Boolean),
    GRANT_DEADLINE_MS,
  )
  if (answered.kind === 'OK') {
    const tokens = tokensOfGrant(connector.auth, answered, from.tokens)
    await store(g, tokens)
    deps.log.info(where, 'CONNECTION_TOKEN_REFRESHED')
    return { answer: grantOf(tokens), held: { revision: from.revision + 1, tokens } }
  }
  // A long key past its life cannot renew itself, however the provider words the refusal.
  const dead =
    connector.auth.longLived !== undefined &&
    from.tokens.expiresAt <= Date.now() &&
    answered.kind === 'UNREADABLE'
  await release(g, dead || answered.kind === 'GRANT_REFUSED')
  if (dead) return { answer: { kind: 'AUTH_REFUSED', native: answered.native }, held: null }
  switch (answered.kind) {
    case 'GRANT_REFUSED':
      return { answer: { kind: 'AUTH_REFUSED', native: answered.native }, held: null }
    case 'APP_REFUSED':
      deps.log.error({ ...where, ...statusOf(answered.native) }, 'CONNECTOR_APP_REFUSED')
      return { answer: { kind: 'APP_REFUSED', native: answered.native }, held: null }
    case 'UNREADABLE':
      deps.log.error({ ...where, ...statusOf(answered.native) }, 'CONNECTION_REFRESH_UNREAD')
      return { answer: { kind: 'UNREADABLE', native: answered.native }, held: null }
    case 'UNREACHABLE':
      // FailureLog has no warning level: the line is info, as CONNECTOR_UNREACHABLE.
      deps.log.info(where, 'CONNECTION_REFRESH_UNANSWERED')
      return { answer: answered, held: null }
    default:
      return answered satisfies never
  }
}

/**
 * Who did not get the lease rereads until the revision changes (the new token), the provider
 * refused the grant, the lease drops with nothing stored, or its own deadline ends.
 */
async function waited(g: Ground): Promise<Turned> {
  const endsAt = performance.now() + g.deps.callDeadlineMs
  for (;;) {
    const now = await reread(g)
    if (now.revision !== g.from.revision)
      return { answer: grantOf(now.tokens), held: { revision: now.revision, tokens: now.tokens } }
    if (now.state === 'NEEDS_REAUTH') return { answer: { kind: 'REFUSED_BEFORE' }, held: null }
    if (!now.leased || performance.now() + WAIT_STEP_MS >= endsAt)
      return { answer: UNREACHABLE, held: null }
    await setTimeout(WAIT_STEP_MS)
  }
}

/** One renewal of the connection's key: this caller's, or the one of who holds the lease. */
async function turned(g: Ground): Promise<Turned> {
  // Before the lease: an installation without the app keys calls nothing.
  appKeysOf(g.deps.apps, g.connector)
  const done = (await reserve(g)) ? await refreshed(g) : await waited(g)
  const { tokens } = g.from
  // A long key is renewed early: a renewal that did not land leaves it working until its end.
  const kept =
    g.connector.auth.longLived !== undefined &&
    tokens.expiresAt > Date.now() &&
    ['UNREACHABLE', 'UNREADABLE', 'APP_REFUSED'].includes(done.answer.kind)
  if (!kept) return done
  return {
    answer: { kind: 'TOKEN', token: tokens.access, expiresAt: tokens.expiresAt },
    held: null,
  }
}

function heldBy(opened: OpenedConnection): Held {
  return { revision: opened.revision, tokens: tokensOf(opened.credential) }
}

/** A key renewed now, whatever the sealed one still has to live: what a copy's round starts with. */
export async function renewedKey(
  deps: Deps,
  scope: CompanyScope,
  opened: OpenedConnection,
  connector: OAuthConnector,
): Promise<Renewed> {
  return (await turned({ deps, scope, opened, connector, from: heldBy(opened) })).answer
}

/**
 * An OAuth connection's tokens: the sealed one while the session's margin allows it, else one
 * refresh leased in the database, since a provider may serve a refresh once (an EXCLUSIVE
 * credential, 0077). Each step is a short command: no transaction open during a call (D22) and no
 * session lock (D25).
 */
function oauthSource(
  deps: Deps,
  scope: CompanyScope,
  opened: OpenedConnection,
  connector: OAuthConnector,
): TokenSource<TokenFailure> {
  let from = heldBy(opened)
  return {
    held: grantOf(from.tokens),
    async open({ replacing }) {
      const { answer, held } = await turned({ deps, scope, opened, connector, from })
      from = held ?? from
      if (answer.kind !== 'REFUSED_BEFORE') return answer
      // The sealed token is still the provider's to judge, unless this caller's was just refused.
      const refused = replacing?.ended ?? null
      return refused === null ? grantOf(from.tokens) : { kind: 'AUTH_REFUSED', native: refused }
    },
    async end() {
      return undefined
    },
  }
}

export function sessionFor(
  deps: Deps,
  scope: CompanyScope,
  opened: OpenedConnection,
): ConnectionSession {
  const { connector } = opened
  if (!isOAuth(connector)) return deps.limits.session(opened)
  return sessionOf(oauthSource(deps, scope, opened, connector), Date.now)
}

/** What the provider said, as a log may carry it: its status and code, never its body (S41). */
export function statusOf(native: Native) {
  return { status: native.status, code: native.code ?? '-' }
}
