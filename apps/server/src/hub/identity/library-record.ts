import type { AdminEntry } from '@conexus/hub-api'
import { CompanyId, InvitationId, PersonId, Role } from '@conexus/hub-api'
import { getSessionFromCtx } from 'better-auth/api'
import { z } from 'zod'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { recordAfterLibrary } from '../audit/public.ts'
import type { HookContext } from './member-hooks.ts'
import { LEAVE_PATH } from './member-hooks.ts'

const MemberRow = z.object({ userId: PersonId, organizationId: CompanyId, role: Role })
const InvitationRow = z.object({ id: InvitationId, organizationId: CompanyId, role: Role })

type Act = { companyId: CompanyId; entry: AdminEntry }

/** What each answer of a company's endpoint says was done; `born` tells a new invitation. */
function actsOf(born: Set<string>): Record<string, z.ZodType<Act>> {
  function ofMember(entry: (row: z.infer<typeof MemberRow>) => AdminEntry) {
    return MemberRow.transform((row) => ({ companyId: row.organizationId, entry: entry(row) }))
  }
  function ofInvitation(entry: (row: z.infer<typeof InvitationRow>) => AdminEntry) {
    return InvitationRow.transform((row) => ({ companyId: row.organizationId, entry: entry(row) }))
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
    '/organization/invite-member': ofInvitation(({ id, role }) => ({
      kind: born.delete(id) ? 'INVITATION_CREATED' : 'INVITATION_RENEWED',
      invitationId: id,
      role,
    })),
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
export function libraryRecord(deps: { database: Database }) {
  const born = new Set<string>()
  const acts = actsOf(born)

  async function actorOf(ctx: HookContext): Promise<PersonId | undefined> {
    const session = await getSessionFromCtx(ctx).catch(() => null)
    return session === null ? undefined : PersonId.parse(session.user.id)
  }

  async function after(ctx: HookContext, log: FailureLog): Promise<void> {
    const read = acts[ctx.path]
    if (read === undefined) return
    const act = read.safeParse(ctx.context.returned)
    // A leaver is the actor, whatever became of their session.
    const left = act.success && act.data.entry.kind === 'MEMBER_LEFT'
    const actor =
      left && 'subjectPersonId' in act.data.entry
        ? act.data.entry.subjectPersonId
        : await actorOf(ctx)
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
