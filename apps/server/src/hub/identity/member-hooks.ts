import { APIError } from '@better-auth/core/error'
import type { ProjectId } from '@conexus/hub-api'
import { COMPANY_CODES, CompanyId, PersonId } from '@conexus/hub-api'
import type { createAuthMiddleware } from 'better-auth/api'
import { getSessionFromCtx } from 'better-auth/api'
import { z } from 'zod'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { cancelSentBy } from './invitations-sent.ts'
import type { ProjectApps } from './project-apps.ts'

/** What taking a person out asks of the Builder (code C4): their conversations' threads and memory. */
export type PersonConversationRelease = (scope: {
  companyId: CompanyId
  personId: PersonId
}) => Promise<void>

export const LEAVE_PATH = '/organization/leave'

/** What a Hub hook is given: the context of the request the library is serving. */
export type HookContext = Parameters<Parameters<typeof createAuthMiddleware>[0]>[0]

type Deps = {
  database: Database
  apps: () => ProjectApps
  releaseConversations: () => PersonConversationRelease
  log: () => FailureLog
}

type Who = { companyId: CompanyId; personId: PersonId }

const OWNER = 'owner'
const LEFT = 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER'

const LeaveBody = z.object({ organizationId: z.string().min(1) })
const Member = z.object({ userId: z.string(), role: z.string() })

/**
 * What taking a person out of a company asks of the rest of the Hub, as the library's hooks. The
 * order closes the access: before the member's row goes, the person's conversations are released
 * (their rows leave with the member, which cascades) and their sent invitations and the app access
 * they held before joining, inert while a member, are taken in one transaction of the Hub's. A
 * failure of either stops the removal, so the person stays with what they had; the library's own
 * delete failing afterwards leaves the closed side too. After the delete, which cannot be undone,
 * the person's sessions in those apps end, and a failure there is a line in the log.
 */
export function memberHooks(deps: Deps) {
  // What the before step took, for the after step of the same removal to end the sessions of.
  const taken = new Map<string, readonly ProjectId[]>()

  async function releaseAccess(who: Who): Promise<void> {
    try {
      await deps.releaseConversations()(who)
    } catch {
      deps.log().error(who, 'PERSON_REMOVAL_PENDING')
      throw APIError.from('SERVICE_UNAVAILABLE', {
        code: 'PERSON_REMOVAL_PENDING',
        message: COMPANY_CODES.PERSON_REMOVAL_PENDING,
      })
    }
    const projectIds = await deps.database.command({ kind: 'COMPANY', ...who }, async (tx) => {
      await cancelSentBy(tx, who)
      await deps.apps().cancelSentBy(tx, who)
      return deps.apps().takeAccess(tx, who)
    })
    taken.set(keyOf(who), projectIds)
    deps.log().info(who, 'CONVERSATIONS_RELEASED')
  }

  async function endSessions(who: Who): Promise<void> {
    const projectIds = taken.get(keyOf(who)) ?? []
    taken.delete(keyOf(who))
    await deps
      .apps()
      .endSessions({ projectIds, personId: who.personId })
      .catch(() => deps.log().error(who, 'APP_SESSIONS_NOT_ENDED'))
  }

  /** The session of the request, or none; a failure to read it is a line in the log. */
  async function sessionOf(ctx: HookContext) {
    try {
      return await getSessionFromCtx(ctx)
    } catch {
      deps.log().error({ path: ctx.path }, 'SESSION_NOT_READ')
      return null
    }
  }

  /**
   * `leave` runs no organization hook (`crud-members.mjs:404-434`), so the Hub's `hooks.before`
   * asks first what the library asks after its own checks: a sole owner is refused here with the
   * library's own code before anything is released, and the library's check stays behind it.
   */
  async function beforeLeave(ctx: HookContext): Promise<void> {
    const body = LeaveBody.safeParse(ctx.body)
    const session = await sessionOf(ctx)
    if (!body.success || session === null) return
    const companyId = CompanyId.parse(body.data.organizationId)
    const members = z.array(Member).parse(
      await ctx.context.adapter.findMany({
        model: 'member',
        where: [{ field: 'organizationId', value: companyId }],
      }),
    )
    const mine = members.find((one) => one.userId === session.user.id)
    if (mine === undefined) return
    const owners = members.filter((one) => one.role.split(',').includes(OWNER))
    if (mine.role.split(',').includes(OWNER) && owners.length <= 1) {
      throw APIError.from('BAD_REQUEST', {
        code: LEFT,
        message: 'You cannot leave the organization as the only owner',
      })
    }
    await releaseAccess({ companyId, personId: PersonId.parse(session.user.id) })
  }

  /**
   * After a member endpoint answered: a leaver's sessions in the apps end (the organization hooks
   * end a removed person's), and each change of people writes its line, with who acted and on whom
   * by ids and the role, never by name (S41).
   */
  async function after(ctx: HookContext, log: FailureLog): Promise<void> {
    const changed = Changed.safeParse(ctx.context.returned)
    if (!changed.success) return
    const row = 'member' in changed.data ? changed.data.member : changed.data
    const who = whoOf(row)
    if (ctx.path === LEAVE_PATH) await endSessions(who)
    const actor = await sessionOf(ctx)
    const by = ctx.path === LEAVE_PATH ? who.personId : actor?.user.id
    const line = LINES[ctx.path]
    if (line !== undefined && by !== undefined) log.info({ ...who, by, role: row.role }, line)
  }

  return {
    organizationHooks: {
      beforeRemoveMember: async (data: unknown) => releaseAccess(whoOf(Removal.parse(data).member)),
      afterRemoveMember: async (data: unknown) => endSessions(whoOf(Removal.parse(data).member)),
    },
    beforeLeave,
    after,
  }
}

function keyOf(who: Who) {
  return `${who.companyId}:${who.personId}`
}

const LINES: Record<string, string> = {
  '/organization/remove-member': 'MEMBER_REMOVED',
  '/organization/update-member-role': 'MEMBER_ROLE_CHANGED',
  [LEAVE_PATH]: 'MEMBER_LEFT',
}

const MemberRow = z.object({ userId: PersonId, organizationId: CompanyId, role: z.string() })
const Removal = z.object({ member: MemberRow })
const Changed = z.union([MemberRow, Removal])

function whoOf(row: { userId: PersonId; organizationId: CompanyId }): Who {
  return { companyId: row.organizationId, personId: row.userId }
}
