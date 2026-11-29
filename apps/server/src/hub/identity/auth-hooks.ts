import type { GenericEndpointContext } from '@better-auth/core'
import { PersonId } from '@conexus/hub-api'
import { APIError, createAuthMiddleware } from 'better-auth/api'
import { and, eq, gt } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { memberHooks } from './member-hooks.ts'
import { LEAVE_PATH } from './member-hooks.ts'
import { relations } from './relations.ts'
import type { roleHooks } from './role-hooks.ts'
import { verification } from './tables.ts'

export const SIGN_IN_PATH = '/sign-in/email'
export const REQUEST_RESET_PATH = '/request-password-reset'
const LINK_PACE_MS = 60_000

/**
 * The people whose reset request is being served, with when it began: a second request meanwhile is
 * inside the minute of the first, and the Hub runs one process (architecture §7), so this closes the
 * gap between the pace check and the library writing its link. A request that fails before its
 * link goes stale after `ASKING_SECONDS`.
 */
export type Asking = Map<string, number>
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
 * An earlier link of the same person stops working when a new one is given (C64). The library
 * stores each link under a hash of its token, so only the person's id, the stored value, finds it.
 */
export async function forgetLinks(tx: CommandTx, personId: PersonId): Promise<void> {
  await tx.delete(verification).where(eq(verification.value, personId))
}

async function deleteSessionOf(ctx: GenericEndpointContext) {
  const name = ctx.context.authCookies.sessionToken.name
  const token = await ctx.getSignedCookie(name, ctx.context.secret)
  if (token) await ctx.context.internalAdapter.deleteSession(token)
}

async function answerResetRequest(ctx: GenericEndpointContext, database: Database, asking: Asking) {
  const body = z.object({ email: z.string() }).safeParse(ctx.body)
  if (!body.success) return
  const { email } = body.data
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
}

/**
 * Sign-out: the session row goes before the library expires the cookie, and a failed delete fails
 * the request with the cookie kept (S13); the library's own sign-out swallows it. A reset request:
 * one link at a time, one a minute per person (C64), so a request inside the minute, or for someone
 * with no password, gets the library's own answer and no link, and a new link ends the earlier
 * ones.
 */
export function beforeHook(deps: {
  database: Database
  asking: Asking
  members: ReturnType<typeof memberHooks>
  roles: ReturnType<typeof roleHooks>
}) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.path === '/sign-out') return deleteSessionOf(ctx)
    if (ctx.path === REQUEST_RESET_PATH && ctx.request !== undefined)
      return answerResetRequest(ctx, deps.database, deps.asking)
    if (ctx.path === LEAVE_PATH) return deps.members.beforeLeave(ctx)
    return deps.roles[ctx.path]?.(ctx)
  })
}

function afterSignIn(ctx: GenericEndpointContext, returned: unknown, log: FailureLog) {
  if (!(returned instanceof Object && 'token' in returned)) return
  const { token: _token, ...rest } = returned
  log.info({ personId: String(Object(Reflect.get(rest, 'user')).id) }, 'SESSION_CREATED')
  return ctx.json(rest)
}

function afterSessionRead(ctx: GenericEndpointContext, returned: unknown) {
  if (!(returned instanceof Object && 'session' in returned)) return
  const { token: _token, ...session } = Object(returned.session)
  return ctx.json({ ...returned, session })
}

function noteRefusal(path: string, refused: APIError, log: FailureLog) {
  if (path === SIGN_IN_PATH && refused.statusCode === 401) log.info({}, 'SIGN_IN_FAILED')
}

const MEMBER_PATHS = new Set([
  '/organization/remove-member',
  '/organization/update-member-role',
  LEAVE_PATH,
])

const ENDED: Record<string, string> = {
  '/sign-out': 'SESSION_ENDED',
  '/reset-password': 'PASSWORD_SET',
  '/organization/invite-member': 'INVITATION_CREATED',
  '/organization/cancel-invitation': 'INVITATION_CANCELED',
  '/organization/accept-invitation': 'INVITATION_ACCEPTED',
  '/invitation/password': 'INVITATION_PASSWORD_CREATED',
  '/invitation/decline': 'INVITATION_DECLINED',
}

function noteEnd(path: string, log: FailureLog) {
  const line = ENDED[path]
  if (line !== undefined) log.info({}, line)
}

// The session's token is the bearer `MastraAuthBetterAuth` accepts, so no HTTP body carries it: a hook
// that runs only for a request (`auth.api` called by the Hub has none) takes it out of the two answers
// that hold it. `auth.api.getSession` and `signInEmail` keep it for the server. The same hook writes
// the line that says a session began or ended, or a sign-in was refused, or a password was set, or an
// invitation was made, canceled, accepted, declined or given its password.
export function afterHook(log: () => FailureLog, members: ReturnType<typeof memberHooks>) {
  return createAuthMiddleware(async (ctx) => {
    if (ctx.request === undefined) return
    const returned = ctx.context.returned
    if (returned instanceof APIError) return noteRefusal(ctx.path, returned, log())
    if (ctx.path === SIGN_IN_PATH) return afterSignIn(ctx, returned, log())
    if (ctx.path === '/get-session') return afterSessionRead(ctx, returned)
    if (MEMBER_PATHS.has(ctx.path)) return members.after(ctx, log())
    noteEnd(ctx.path, log())
  })
}
