import { APIError } from '@better-auth/core/error'
import type { ProjectId } from '@conexus/contracts'
import { COMPANY_CODES, CompanyId, PersonId } from '@conexus/contracts'
import type { createAuthMiddleware } from 'better-auth/api'
import { getSessionFromCtx } from 'better-auth/api'
import { z } from 'zod'
import type { Database } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { cancelSentBy } from './invitations-sent.ts'
import { ORGANIZATION } from './organization.ts'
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

const LEFT = 'YOU_CANNOT_LEAVE_THE_ORGANIZATION_AS_THE_ONLY_OWNER'

const LeaveBody = z.object({ organizationId: z.string().min(1) })
const Member = z.object({ userId: z.string(), role: z.string() })

/**
 * What taking a person out of a company asks of the rest of the Hub, as the library's hooks. The
 * order closes the access: before the member's row goes, the person's conversations are released
 * (their rows leave with the member, which cascades) and their sent invitations and their rows on
 * the apps' lists are taken in one transaction of the Hub's. A failure of either stops the removal,
 * so the person stays with what they had; the library's own delete failing afterwards leaves the
 * closed side too. After the delete, which cannot be undone, the rows a list change wrote while the
 * removal ran are taken too, a change that held the member's row having made the delete wait, and
 * the person's sessions in those apps end; a failure there is a line in the log.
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

  async function takeLeft(who: Who): Promise<readonly ProjectId[]> {
    try {
      return await deps.database.command({ kind: 'COMPANY', ...who }, (tx) =>
        deps.apps().takeAccess(tx, who),
      )
    } catch {
      deps.log().error(who, 'APP_ACCESS_NOT_TAKEN')
      // biome-ignore lint/plugin: the person is already removed, so a failure here must not fail the request (C53)
      return []
    }
  }

  async function afterGone(who: Who): Promise<void> {
    const projectIds = [...(taken.get(keyOf(who)) ?? []), ...(await takeLeft(who))]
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
      // biome-ignore lint/plugin: known defect #2574: a failed read skips releaseAccess and the library still deletes the member (C53)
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
    const owners = members.filter((one) => one.role.split(',').includes(ORGANIZATION.creatorRole))
    if (mine.role.split(',').includes(ORGANIZATION.creatorRole) && owners.length <= 1) {
      throw APIError.from('BAD_REQUEST', {
        code: LEFT,
        message: 'You cannot leave the organization as the only owner',
      })
    }
    await releaseAccess({ companyId, personId: PersonId.parse(session.user.id) })
  }

  /** After `leave` answered: the leaver's sessions in the apps end, as a removed person's do. */
  async function afterLeave(ctx: HookContext): Promise<void> {
    const left = MemberRow.safeParse(ctx.context.returned)
    if (left.success) await afterGone(whoOf(left.data))
  }

  return {
    organizationHooks: {
      beforeRemoveMember: async (data: unknown) => releaseAccess(whoOf(Removal.parse(data).member)),
      afterRemoveMember: async (data: unknown) => afterGone(whoOf(Removal.parse(data).member)),
    },
    beforeLeave,
    afterLeave,
  }
}

function keyOf(who: Who) {
  return `${who.companyId}:${who.personId}`
}

const MemberRow = z.object({ userId: PersonId, organizationId: CompanyId, role: z.string() })
const Removal = z.object({ member: MemberRow })

function whoOf(row: { userId: PersonId; organizationId: CompanyId }): Who {
  return { companyId: row.organizationId, personId: row.userId }
}
