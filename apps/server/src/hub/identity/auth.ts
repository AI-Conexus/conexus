import { AsyncLocalStorage } from 'node:async_hooks'
import type { GenericEndpointContext } from '@better-auth/core'
import * as libraryContext from '@better-auth/core/context'
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import type { FailureCode } from '@conexus/hub-api'
import { COOKIE_PREFIX, Email, PASSWORD_LENGTH, PersonId, SESSION_COOKIE } from '@conexus/hub-api'
import { betterAuth } from 'better-auth'
import { APIError, createAuthEndpoint, createAuthMiddleware } from 'better-auth/api'
import { admin, organization } from 'better-auth/plugins'
import { haveIBeenPwned } from 'better-auth/plugins/haveibeenpwned'
import { getOrgAdapter } from 'better-auth/plugins/organization'
import { and, eq, gt } from 'drizzle-orm'
import { z } from 'zod'
import { CLIENT_ADDRESS_HEADER } from '../../platform/access.ts'
import type { Config } from '../../platform/config.ts'
import type { CommandTx, Database, Scope } from '../../platform/database.ts'
import { databaseFailure } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure, logFailure } from '../../platform/failure.ts'
import { statusOf } from '../../platform/http.ts'
import type { SendMail } from '../../platform/mail.ts'
import { PASSWORD_LINK_SECONDS, recoveryMail, SET_PASSWORD_PAGE } from './messages.ts'
import { ORGANIZATION, organizationWith } from './organization.ts'
import { relations } from './relations.ts'
import type { RoleSet } from './roles.ts'
import {
  account,
  company,
  invitation,
  member,
  organizationRole,
  rateLimit,
  session,
  user,
  verification,
} from './tables.ts'

const SIGN_IN_PATH = '/sign-in/email'
const REQUEST_RESET_PATH = '/request-password-reset'
const BASE_PATH = '/api/auth'
export const INVITATION_PASSWORD_PATH = '/invitation-password-attempt'
export const INVITATION_DECLINATION_PATH = '/invitation-declination-attempt'
const INVITATION_ATTEMPTS = {
  id: 'invitation-attempts',
  endpoints: {
    invitationPasswordAttempt: createAuthEndpoint(
      INVITATION_PASSWORD_PATH,
      { method: 'POST' },
      async () => new Response(null, { status: 204 }),
    ),
    invitationDeclinationAttempt: createAuthEndpoint(
      INVITATION_DECLINATION_PATH,
      { method: 'POST' },
      async () => new Response(null, { status: 204 }),
    ),
  },
}
// The library routes every endpoint of its plugins under /api/auth. A screen calls only the paths left
// open: sign-in, sign-out, the session read and the password link. The rest answer 404, measured one by
// one over HTTP at 1.7.28 with the Hub's options (card auth-do-zero, U2). `disabledPaths` matches the
// literal path, so `/callback/:id` and `/reset-password/:token` cannot be named; both stay inert (no
// provider is configured, and the link only redirects to this origin). The company's invitation, member
// and role paths open with the screens that use them (U4, U5); a path a new plugin adds is
// refused by `library-isolation.test.ts` until it is listed here or opened on purpose.
export const CLOSED_PATHS = [
  '/sign-up/email',
  '/sign-in/social',
  '/verify-password',
  '/verify-email',
  '/send-verification-email',
  '/change-email',
  '/change-password',
  '/update-user',
  '/update-session',
  '/delete-user',
  '/delete-user/callback',
  '/list-sessions',
  '/revoke-session',
  '/revoke-sessions',
  '/revoke-other-sessions',
  '/link-social',
  '/unlink-account',
  '/list-accounts',
  '/account-info',
  '/refresh-token',
  '/get-access-token',
  '/ok',
  '/error',
  '/admin/ban-user',
  '/admin/create-user',
  '/admin/get-user',
  '/admin/has-permission',
  '/admin/impersonate-user',
  '/admin/list-user-sessions',
  '/admin/list-users',
  '/admin/remove-user',
  '/admin/revoke-user-session',
  '/admin/revoke-user-sessions',
  '/admin/set-role',
  '/admin/set-user-password',
  '/admin/stop-impersonating',
  '/admin/unban-user',
  '/admin/update-user',
  '/organization/accept-invitation',
  '/organization/cancel-invitation',
  '/organization/check-slug',
  '/organization/create',
  '/organization/create-role',
  '/organization/delete',
  '/organization/delete-role',
  '/organization/get-active-member',
  '/organization/get-active-member-role',
  '/organization/get-full-organization',
  '/organization/get-invitation',
  '/organization/get-organization',
  '/organization/get-role',
  '/organization/has-permission',
  '/organization/invite-member',
  '/organization/leave',
  '/organization/list',
  '/organization/list-invitations',
  '/organization/list-members',
  '/organization/list-roles',
  '/organization/list-user-invitations',
  '/organization/reject-invitation',
  '/organization/remove-member',
  '/organization/set-active',
  '/organization/update',
  '/organization/update-member-role',
  '/organization/update-role',
]

const LIFETIMES = { idleSeconds: 1800, renewAfterSeconds: 60, totalSeconds: 8 * 60 * 60 }
const SIGN_IN_ATTEMPTS = { window: 60, max: 10 }
const RECOVERY_REQUESTS = { window: 60, max: 3 }
const LINK_PACE_MS = 60_000

/** When an invitation renewed now ends, from the plugin's own option, as `getDate` computes it. */
export function invitationExpiry(): Date {
  return new Date(Date.now() + ORGANIZATION.invitationExpiresIn * 1000)
}

// The library logs without the request; a sign-in runs inside this store so its lines carry the trace id.
const requestLog = new AsyncLocalStorage<FailureLog>()

export function withRequestLog<T>(log: FailureLog, work: () => Promise<T>): Promise<T> {
  return requestLog.run(log, work)
}

// The one-use link goes back to the command that asked for it, never to an e-mail or a log (S36).
const linkDelivery = new AsyncLocalStorage<(token: string) => void>()

/** Runs `work`, which asks the library for a reset link, and returns the token it delivered. */
export async function linkTokenOf(work: () => Promise<unknown>): Promise<string> {
  let token: string | undefined
  await linkDelivery.run((given) => {
    token = given
  }, work)
  if (token === undefined)
    throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'no link' } })
  return token
}

/**
 * The library hands every reset link here: to the command that asked for it through `linkTokenOf`,
 * else to the person by e-mail, after the answer (the library does not wait for it).
 */
function sendResetPasswordBy(
  deps: { config: Config; log: FailureLog; sendMail: SendMail },
  asking: Asking,
) {
  return async ({
    user,
    token,
  }: {
    user: { id: string; name: string; email: string }
    token: string
  }) => {
    asking.delete(user.id)
    const deliver = linkDelivery.getStore()
    if (deliver !== undefined) return deliver(token)
    const link = `${deps.config.publicOrigin}${SET_PASSWORD_PAGE}#token=${token}&kind=recovery`
    try {
      await deps.sendMail(
        await recoveryMail({ to: Email.parse(user.email), name: user.name, link }),
      )
    } catch (error) {
      if (error instanceof Failure) logFailure(deps.log, error)
      else throw error
    }
  }
}

/**
 * The people whose reset request is being served, with when it began: a second request meanwhile is
 * inside the minute of the first, and the Hub runs one process (architecture §7), so this closes the
 * gap between the pace check and the library writing its link. A request that fails before its
 * link goes stale after `ASKING_SECONDS`.
 */
type Asking = Map<string, number>
const ASKING_MS = 10_000

const RESET_REQUESTED = {
  status: true,
  message: 'If this email exists in our system, check your email for the reset link',
}

// The library stamps a link with the application's clock, so the pace reads it with that clock.
async function givenWithinPace(tx: CommandTx, personId: PersonId): Promise<boolean> {
  const [recent] = await tx
    .select({ id: verification.id })
    .from(verification)
    .where(
      and(
        eq(verification.value, personId),
        gt(verification.createdAt, new Date(Date.now() - LINK_PACE_MS)),
      ),
    )
    .limit(1)
  return recent !== undefined
}

/**
 * Sign-out: the session row goes before the library expires the cookie, and a failed delete fails
 * the request with the cookie kept (S13); the library's own sign-out swallows it. A reset request:
 * one link at a time, one a minute per person (C64), so a request inside the minute, or for someone
 * with no password, gets the library's own answer and no link, and a new link ends the earlier
 * ones.
 */
function beforeHook(database: Database, asking: Asking) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path === '/sign-out') {
      const name = ctx.context.authCookies.sessionToken.name
      const token = await ctx.getSignedCookie(name, ctx.context.secret)
      if (token) await ctx.context.internalAdapter.deleteSession(token)
      return
    }
    if (ctx.path !== REQUEST_RESET_PATH || ctx.request === undefined) return
    const { email } = z.object({ email: z.string() }).parse(ctx.body)
    const found = await ctx.context.internalAdapter.findUserByEmail(email)
    if (found === null) return
    const personId = PersonId.parse(found.user.id)
    const credential = await ctx.context.internalAdapter.findCredentialAccount(personId)
    if (!credential?.password) return ctx.json(RESET_REQUESTED)
    const began = asking.get(personId)
    if (began !== undefined && Date.now() - began < ASKING_MS) return ctx.json(RESET_REQUESTED)
    asking.set(personId, Date.now())
    const given = await database.libraryInstallation(relations, async (tx) => {
      if (await givenWithinPace(tx, personId)) return true
      await forgetLinks(tx, personId)
      return false
    })
    if (given) {
      asking.delete(personId)
      return ctx.json(RESET_REQUESTED)
    }
  })
}

// The session's token is the bearer `MastraAuthBetterAuth` accepts, so no HTTP body carries it: a hook
// that runs only for a request (`auth.api` called by the Hub has none) takes it out of the two answers
// that hold it. `auth.api.getSession` and `signInEmail` keep it for the server. The same hook writes
// the line that says a session began or ended, or a sign-in was refused, or a password was set.
function afterHook(log: () => FailureLog) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.request === undefined) return
    const returned = ctx.context.returned
    if (returned instanceof APIError) {
      if (ctx.path === SIGN_IN_PATH && returned.statusCode === 401)
        log().info({}, 'SIGN_IN_REFUSED')
      return
    }
    if (ctx.path === SIGN_IN_PATH && returned instanceof Object && 'token' in returned) {
      const { token: _token, ...rest } = returned
      log().info({ personId: String(Object(Reflect.get(rest, 'user')).id) }, 'SESSION_CREATED')
      return ctx.json(rest)
    }
    if (ctx.path === '/get-session' && returned instanceof Object && 'session' in returned) {
      const { token: _token, ...session } = Object(returned.session)
      return ctx.json({ ...returned, session })
    }
    if (ctx.path === '/sign-out') log().info({}, 'SESSION_ENDED')
    if (ctx.path === '/reset-password') log().info({}, 'PASSWORD_SET')
  })
}

/** The Hub's code for each library refusal a call expects, by the library's code or by status. */
type Refusals = Partial<Record<string, FailureCode>>
const RefusalBody = z.object({ code: z.string() })
const Thrown = z.object({ body: z.unknown() })

/** One reader of a refusal, thrown by `auth.api` or answered by `auth.handler` (code C52). */
function refusalOf(refusals: Refusals, status: number, body: unknown) {
  const named = RefusalBody.safeParse(body)
  const reason = named.success ? named.data.code : String(status)
  const code = (named.success ? refusals[named.data.code] : undefined) ?? refusals[status]
  return code === undefined ? undefined : { code, reason }
}

/**
 * Runs a library call inside a command: a refusal the call names becomes the Hub's failure, and
 * any other error goes on to the command, which maps it.
 */
export async function refusedAs<T>(work: () => Promise<T>, refusals: Refusals): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const thrown = Thrown.safeParse(error)
    const refusal = refusalOf(refusals, statusOf(error), thrown.success ? thrown.data.body : null)
    if (refusal === undefined) throw error
    throw new Failure(refusal.code, { details: { reason: refusal.reason }, cause: error })
  }
}

/**
 * The failure of a reply `auth.handler` refused: a refusal the call names, else a malformed request,
 * or the database for a 5xx, its one outside system.
 */
export async function refusedReply(reply: Response, refusals: Refusals): Promise<Failure> {
  // biome-ignore lint/plugin: an unreadable body is a refusal with no code, and refusalOf parses what it reads (C27, C53)
  const body: unknown = await reply.json().catch(() => null)
  const refusal = refusalOf(refusals, reply.status, body)
  if (refusal !== undefined)
    return new Failure(refusal.code, { details: { reason: refusal.reason } })
  return new Failure(reply.status < 500 ? 'REQUEST_MALFORMED' : 'DATABASE_UNAVAILABLE')
}

/**
 * Runs a call into the library. Its one outside system is the database, so a failure it cannot
 * name, such as a 500 whose cause holds no SQLSTATE, is the database's (code C50, C52).
 */
export async function inLibrary<T>(work: () => Promise<T>): Promise<T> {
  try {
    return await work()
  } catch (error) {
    const failure = databaseFailure(error)
    if (failure.code !== 'INTERNAL_UNEXPECTED' || statusOf(error) < 500) throw failure
    throw new Failure('DATABASE_UNAVAILABLE', { cause: error })
  }
}

function adapterFor(db: Parameters<typeof drizzleAdapter>[0]) {
  return drizzleAdapter(db, {
    provider: 'pg',
    schema: {
      ...{ user, session, account, verification, rateLimit, company, member, invitation },
      organizationRole,
    },
    // The library spends a reset link before it writes the password; one transaction keeps both (D22).
    transaction: true,
  })
}

/**
 * Each call of the library's adapter goes to the transaction open on this request, as its internal
 * adapter's do: the plugin's resend writes through the plain adapter (`crud-invites.mjs:139-149`),
 * which would leave the scope's transaction for the Hub's login.
 */
function joiningTransaction(adapter: ReturnType<typeof adapterFor>): ReturnType<typeof adapterFor> {
  return (options) => {
    const base = adapter(options)
    const joining = new Proxy(base, {
      get(target, key) {
        const value = Reflect.get(target, key)
        if (typeof value !== 'function') return value
        return async (...args: unknown[]) => {
          // Outside a transaction the library stores this adapter itself as the current one.
          const found = await libraryContext.getCurrentAdapter(target)
          const current = found === joining ? target : found
          return Reflect.apply(Reflect.get(current, key), current, args)
        }
      },
    })
    return joining
  }
}

export type LibraryCommand = <T>(scope: Scope, work: (tx: CommandTx) => Promise<T>) => Promise<T>

/**
 * One command the library joins, in the scope the caller entered: it runs on our transaction as its
 * own, so the plugin's accept, which opens a transaction of its own, writes there too instead of on
 * another connection (D22), and every query of its adapter meets the same row policies.
 */
export function libraryCommandOn(auth: Auth, database: Database): LibraryCommand {
  return (scope, work) =>
    database.libraryCommand(
      relations,
      scope,
      async (tx) =>
        await libraryContext.runWithTransaction(adapterFor(tx)(auth.options), () => work(tx)),
    )
}

/** The first administrator's command, which no person can scope yet. */
export function libraryInstallationOn(auth: Auth, database: Database) {
  return <T>(work: (tx: CommandTx) => Promise<T>) =>
    database.libraryInstallation(
      relations,
      async (tx) =>
        await libraryContext.runWithTransaction(adapterFor(tx)(auth.options), () => work(tx)),
    )
}

/**
 * An earlier link of the same person stops working when a new one is given (C64). The library
 * stores each link under a hash of its token, so only the person's id, the stored value, finds it.
 */
export async function forgetLinks(tx: CommandTx, personId: PersonId): Promise<void> {
  await tx.delete(verification).where(eq(verification.value, personId))
}

const CredentialRow = z.object({ password: z.string().min(1).nullable() }).nullable()

/** An address as the library stores it: it lowercases every e-mail it writes. */
export function storedAddress(email: string): string {
  return email.toLowerCase()
}

/** Inside a library command, it reads in the command's transaction. */
export async function hasPassword(auth: Auth, personId: PersonId): Promise<boolean> {
  const { internalAdapter } = await auth.$context
  const account = CredentialRow.parse(await internalAdapter.findCredentialAccount(personId))
  return Boolean(account?.password)
}

/**
 * The plugin's own adapter, inside a library command: it writes a company and an invitation as its
 * endpoints do, without their check that the caller is a member. The operator, who is never one,
 * writes through it, and the Hub writes an app's invitation, which no endpoint knows; the Hub's
 * admission decides (docs/reference/boundaries.md).
 */
export async function organizationAdapter(auth: Auth) {
  const context = await auth.$context
  // @ts-expect-error: better-auth 1.7.28 types the parameter AuthContext<BetterAuthOptions>, which no configured auth's context matches, its options being invariant there; the adapter reads only context.adapter (organization/adapter.mjs:126).
  return getOrgAdapter(context, ORGANIZATION)
}

/**
 * A renewal never moves a session past 8 h from its creation, the founder's total. `getSession`
 * renews after placing the session it read on the context
 * (`better-auth/dist/api/routes/session.mjs:167`).
 */
async function capAtTotalLifetime(
  data: { expiresAt?: Date },
  context: GenericEndpointContext | null,
) {
  const createdAt = context?.context.session?.session.createdAt
  if (data.expiresAt === undefined || createdAt === undefined) return
  const end = endOfLifetime(createdAt)
  return { data: { expiresAt: new Date(Math.min(data.expiresAt.getTime(), end)) } }
}

/** The instant a session created at `createdAt` ends, whatever its idle deadline says. */
export function endOfLifetime(createdAt: Date): number {
  return createdAt.getTime() + LIFETIMES.totalSeconds * 1000
}

// No secure attribute: better-call sets Secure on every __Host- name (dist/cookies.mjs:48-49).
function hostCookie(name: string) {
  return { name: `${COOKIE_PREFIX}${name}` }
}

export function createAuth(deps: {
  database: Database
  config: Config
  log: FailureLog
  roles: RoleSet
  sendMail: SendMail
}) {
  const asking: Asking = new Map()
  return betterAuth({
    appName: 'Conexus',
    basePath: BASE_PATH,
    baseURL: deps.config.publicOrigin,
    secret: deps.config.sessionSecret.reveal(),
    database: joiningTransaction(adapterFor(deps.database.libraryOrm(relations))),
    emailAndPassword: {
      enabled: true,
      disableSignUp: true,
      minPasswordLength: PASSWORD_LENGTH.min,
      maxPasswordLength: PASSWORD_LENGTH.max,
      resetPasswordTokenExpiresIn: PASSWORD_LINK_SECONDS,
      revokeSessionsOnPasswordReset: true,
      sendResetPassword: sendResetPasswordBy(deps, asking),
    },
    session: {
      expiresIn: LIFETIMES.idleSeconds,
      updateAge: LIFETIMES.renewAfterSeconds,
      cookieCache: { enabled: false },
    },
    databaseHooks: { session: { update: { before: capAtTotalLifetime } } },
    hooks: {
      before: beforeHook(deps.database, asking),
      after: afterHook(() => requestLog.getStore() ?? deps.log),
    },
    disabledPaths: CLOSED_PATHS,
    verification: { storeIdentifier: 'hashed' },
    rateLimit: {
      enabled: true,
      storage: 'database',
      customRules: {
        [SIGN_IN_PATH]: SIGN_IN_ATTEMPTS,
        [INVITATION_PASSWORD_PATH]: SIGN_IN_ATTEMPTS,
        [INVITATION_DECLINATION_PATH]: SIGN_IN_ATTEMPTS,
        [REQUEST_RESET_PATH]: RECOVERY_REQUESTS,
      },
    },
    advanced: {
      // __Host- comes from the names below; the library would otherwise prefix __Secure-.
      useSecureCookies: false,
      cookies: {
        session_token: { name: SESSION_COOKIE },
        session_data: hostCookie('session_data'),
        dont_remember: hostCookie('dont_remember'),
      },
      ipAddress: { ipAddressHeaders: [CLIENT_ADDRESS_HEADER] },
      // The reset e-mail goes out after the answer, so the answer is the same in time whether or not it is sent (T3A).
      backgroundTasks: { handler: (promise) => void promise },
    },
    // The router would print an error it cannot answer, row values and all, to stderr (the
    // `# SERVER_ERROR` line of better-call's dist/router.mjs); thrown, it reaches inLibrary and
    // leaves as a code (S41).
    onAPIError: { throw: true },
    plugins: [
      INVITATION_ATTEMPTS,
      organization(organizationWith(deps.roles)),
      admin(),
      haveIBeenPwned(),
    ],
    telemetry: { enabled: false },
    logger: {
      // Only a code leaves: the library's messages and arguments can hold an e-mail or an error (S41).
      log: (level) => {
        const log = requestLog.getStore() ?? deps.log
        if (level === 'error') log.error({ libraryLevel: level }, 'AUTH_LIBRARY_ERROR')
        else log.info({ libraryLevel: level }, 'AUTH_LIBRARY_NOTICE')
      },
    },
  })
}

export type Auth = ReturnType<typeof createAuth>
