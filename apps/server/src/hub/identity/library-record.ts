import type { AdminEntry } from '@conexus/hub-api'
import { CompanyId, InvitationId, PersonId, Role, TeamId } from '@conexus/hub-api'
import { getSessionFromCtx } from 'better-auth/api'
import { z } from 'zod'
import type { CommandTx, Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { recordAfterLibrary } from '../audit/public.ts'
import type { HookContext } from './member-hooks.ts'
import { LEAVE_PATH } from './member-hooks.ts'
import type { ProjectApps } from './project-apps.ts'

const MemberRow = z.object({ userId: PersonId, organizationId: CompanyId, role: Role })
const InvitationRow = z.object({
  id: InvitationId,
  organizationId: CompanyId,
  role: Role,
  // The library stores an invitation's groups as one text, their ids joined by commas.
  teamId: z.string().nullish(),
})
const TeamRow = z.object({ id: TeamId, organizationId: CompanyId, name: z.string() })
const RemovedTeam = z.object({ teamId: TeamId, organizationId: CompanyId })
const TeamMemberRow = RemovedTeam.extend({ userId: PersonId })

type Act = { companyId: CompanyId; entry: AdminEntry }

/** What each answer of a company's endpoint says was done; `born` tells a new invitation. */
function actsOf(born: Set<string>): Record<string, z.ZodType<Act>> {
  function ofMember(entry: (row: z.infer<typeof MemberRow>) => AdminEntry) {
    return MemberRow.transform((row) => ({ companyId: row.organizationId, entry: entry(row) }))
  }
  function ofInvitation(entry: (row: z.infer<typeof InvitationRow>) => AdminEntry) {
    return InvitationRow.transform((row) => ({ companyId: row.organizationId, entry: entry(row) }))
  }
  function ofTeam(kind: 'TEAM_CREATED' | 'TEAM_RENAMED') {
    return TeamRow.transform((row) => ({
      companyId: row.organizationId,
      entry: { kind, teamId: row.id, name: row.name },
    }))
  }
  function ofTeamMember(kind: 'TEAM_MEMBER_ADDED' | 'TEAM_MEMBER_REMOVED') {
    return TeamMemberRow.transform((row) => ({
      companyId: row.organizationId,
      entry: { kind, subjectPersonId: row.userId, teamId: row.teamId },
    }))
  }
  const removed = ofMember((row) => ({ kind: 'MEMBER_REMOVED', subjectPersonId: row.userId }))
  return {
    '/organization/remove-member': z.object({ member: removed }).transform((one) => one.member),
    '/organization/update-member-role': ofMember((row) => ({
      kind: 'MEMBER_ROLE_CHANGED',
      subjectPersonId: row.userId,
      role: row.role,
    })),
    [LEAVE_PATH]: ofMember((row) => ({ kind: 'MEMBER_LEFT', subjectPersonId: row.userId })),
    // The same endpoint invites and resends; only a new invitation runs `afterCreateInvitation`.
    '/organization/invite-member': ofInvitation(({ id, role, teamId }) => {
      if (!born.delete(id)) return { kind: 'INVITATION_RENEWED', invitationId: id, role }
      const groups = teamId ? { teamIds: teamId.split(',').map((one) => TeamId.parse(one)) } : {}
      return { kind: 'INVITATION_CREATED', invitationId: id, role, ...groups }
    }),
    '/organization/create-team': ofTeam('TEAM_CREATED'),
    '/organization/update-team': ofTeam('TEAM_RENAMED'),
    '/organization/remove-team': RemovedTeam.transform((row) => ({
      companyId: row.organizationId,
      entry: { kind: 'TEAM_REMOVED', teamId: row.teamId },
    })),
    '/organization/add-team-member': ofTeamMember('TEAM_MEMBER_ADDED'),
    '/organization/remove-team-member': ofTeamMember('TEAM_MEMBER_REMOVED'),
    '/organization/cancel-invitation': ofInvitation(({ id }) => ({
      kind: 'INVITATION_CANCELED',
      invitationId: id,
    })),
    '/organization/accept-invitation': z
      .object({
        invitation: ofInvitation(({ id }) => ({ kind: 'INVITATION_ACCEPTED', invitationId: id })),
      })
      .transform((one) => one.invitation),
  }
}

/**
 * The administration record of the library's company endpoints. Their organization hooks do not
 * say who acted (`organization/types.d.mts:449-481`), so the Hub's `hooks.after`, which has the
 * request's session, writes the line after the library committed.
 */
export function libraryRecord(deps: { database: Database; apps: () => ProjectApps }) {
  const born = new Set<string>()
  const acts = actsOf(born)

  /**
   * What the endpoint was asked, under what it answered: removing a group or a person from one
   * answers only a message. A company neither names is the session's active one, as the library takes it.
   */
  function saidOf(ctx: HookContext, activeCompany: unknown): object {
    const asked = Object(ctx.body)
    return {
      ...asked,
      organizationId: asked.organizationId ?? activeCompany,
      ...Object(ctx.context.returned),
    }
  }

  async function after(ctx: HookContext, log: FailureLog): Promise<void> {
    const read = acts[ctx.path]
    if (read === undefined) return
    const session = await getSessionFromCtx(ctx).catch(() => {
      log.error({ path: ctx.path }, 'ADMIN_ENTRY_SESSION_UNREAD')
      return null
    })
    const act = read.safeParse(saidOf(ctx, session?.session.activeOrganizationId))
    // A leaver is the actor, whatever became of their session.
    const left = act.success && act.data.entry.kind === 'MEMBER_LEFT'
    const actor =
      left && 'subjectPersonId' in act.data.entry
        ? act.data.entry.subjectPersonId
        : PersonId.safeParse(session?.user.id).data
    if (!act.success || actor === undefined) {
      log.error({ path: ctx.path }, 'ADMIN_ENTRY_NOT_RECORDED')
      return
    }
    const { companyId, entry } = act.data
    const onThemself =
      entry.kind === 'INVITATION_ACCEPTED' ||
      ('subjectPersonId' in entry && entry.subjectPersonId === actor)
    await recordAfterLibrary(
      { database: deps.database, log },
      companyId,
      { personId: actor, kind: onThemself ? 'SELF' : 'MEMBER' },
      entry,
      (tx) => publisherLeft(deps.apps(), tx, { companyId, entry }),
    )
  }

  return {
    organizationHooks: {
      afterCreateInvitation: async (data: { invitation: { id: string } }) => {
        born.add(data.invitation.id)
      },
    },
    after,
  }
}

/** The apps whose publisher leaves with a removal or a departure, as one line; none otherwise. */
export async function publisherLeft(
  apps: Pick<ProjectApps, 'publishedBy'>,
  tx: CommandTx,
  input: { companyId: CompanyId; entry: AdminEntry },
): Promise<AdminEntry[]> {
  const { entry } = input
  if (entry.kind !== 'MEMBER_REMOVED' && entry.kind !== 'MEMBER_LEFT') return []
  const personId = entry.subjectPersonId
  const projectIds = await apps.publishedBy(tx, { companyId: input.companyId, personId })
  return projectIds.length === 0
    ? []
    : [{ kind: 'APP_PUBLISHER_LEFT', subjectPersonId: personId, projectIds }]
}
