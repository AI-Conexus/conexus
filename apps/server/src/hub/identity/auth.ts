import { AsyncLocalStorage } from 'node:async_hooks'
import type { GenericEndpointContext } from '@better-auth/core'
import * as libraryContext from '@better-auth/core/context'
import { drizzleAdapter } from '@better-auth/drizzle-adapter/relations-v2'
import type { PersonId } from '@conexus/hub-api'
import { COOKIE_PREFIX, Email, PASSWORD_LENGTH, SESSION_COOKIE } from '@conexus/hub-api'
import { betterAuth } from 'better-auth'
import { admin, organization } from 'better-auth/plugins'
import { haveIBeenPwned } from 'better-auth/plugins/haveibeenpwned'
import { getOrgAdapter } from 'better-auth/plugins/organization'
import { z } from 'zod'
import { CLIENT_ADDRESS_HEADER } from '../../platform/access.ts'
import type { Config } from '../../platform/config.ts'
import type { CommandTx, Database, Scope } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure, logFailure } from '../../platform/failure.ts'
import type { SendMail } from '../../platform/mail.ts'
import { CLOSED_PATHS } from './auth-closed-paths.ts'
import type { Asking } from './auth-hooks.ts'
import { afterHook, beforeHook, REQUEST_RESET_PATH, SIGN_IN_PATH } from './auth-hooks.ts'
import { invitationHooks } from './invitation-hooks.ts'
import { memberHooks } from './member-hooks.ts'
import type { PersonConversationRelease } from './memberships.ts'
import { roleHooks } from './role-hooks.ts'
import type { CreatePerson } from './invitation-plugin.ts'
import {
  INVITATION_DECLINE_PATH,
  INVITATION_PASSWORD_PATH,
  invitationPlugin,
} from './invitation-plugin.ts'
import { PASSWORD_LINK_SECONDS, recoveryMail, SET_PASSWORD_PAGE } from './messages.ts'
import { ORGANIZATION, organizationWith } from './organization.ts'
import { createPersonWithPasswordOn } from './person-with-password.ts'
import type { ProjectApps } from './project-apps.ts'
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

const BASE_PATH = '/api/auth'
const LIFETIMES = { idleSeconds: 1800, renewAfterSeconds: 60, totalSeconds: 8 * 60 * 60 }
const SIGN_IN_ATTEMPTS = { window: 60, max: 10 }
const INVITE_PATH = '/organization/invite-member'
const RECOVERY_REQUESTS = { window: 60, max: 3 }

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
  /** Projects is made after identity, so its invitations come when the first request does. */
  apps: () => ProjectApps
  /** The Builder comes with the routes too, so its release is asked for when a request does. */
  releaseConversations: () => PersonConversationRelease
}) {
  const asking: Asking = new Map()
  const log = () => requestLog.getStore() ?? deps.log
  const members = memberHooks({ ...deps, log })
  const roleOf = roleHooks(deps.roles)
  const invitations = invitationHooks({ ...deps, log })
  // The invitation's password route needs the auth it is part of, which exists only after it.
  const handover: { createPerson?: CreatePerson } = {}
  const auth = betterAuth({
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
      before: beforeHook({ database: deps.database, asking, members, roles: roleOf }),
      after: afterHook(log, members),
    },
    disabledPaths: CLOSED_PATHS,
    verification: { storeIdentifier: 'hashed' },
    rateLimit: {
      enabled: true,
      storage: 'database',
      customRules: {
        [SIGN_IN_PATH]: SIGN_IN_ATTEMPTS,
        [INVITATION_PASSWORD_PATH]: SIGN_IN_ATTEMPTS,
        [INVITATION_DECLINE_PATH]: SIGN_IN_ATTEMPTS,
        [INVITE_PATH]: SIGN_IN_ATTEMPTS,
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
      invitationPlugin({ createPerson: () => handover.createPerson ?? noPerson() }),
      organization({
        ...organizationWith(deps.roles),
        ...invitations,
        organizationHooks: { ...invitations.organizationHooks, ...members.organizationHooks },
      }),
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
  handover.createPerson = createPersonWithPasswordOn(auth)
  return auth
}

function noPerson(): never {
  throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'no auth' } })
}

export type Auth = ReturnType<typeof createAuth>
