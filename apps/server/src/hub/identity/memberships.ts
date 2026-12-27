import type { CompanyId, changeMemberRole, Person, PersonId, StateOf } from '@conexus/contracts'
import {
  Email,
  LIBRARY_ID,
  Member,
  PAGE_SIZE,
  PersonId as PersonIdSchema,
  Role,
} from '@conexus/contracts'
import { and, asc, eq, inArray, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, Database, ReadTx } from '../../infra/database/database.ts'
import type { Edit } from '../../infra/edit/edit.ts'
import { asSent, noRule } from '../../infra/edit/edit.ts'
import { Failure } from '../../infra/failure.ts'
import { after, pageKey, pageOf } from '../../infra/http/pages.ts'
import { recordAdmin } from '../audit/public.ts'
import type { MemberAction } from './actions.ts'
import type { CompanyProof } from './admission.ts'
import { admitCompany, admitOperatorOnCompany, rolesGivenBy, roleTakes } from './admission.ts'
import type { Auth, LibraryCommand } from './auth.ts'
import { organizationAdapter } from './auth.ts'
import { companyScope, LIVE } from './invitations.ts'
import { cancelSentBy } from './invitations-sent.ts'
import { publisherLeft } from './library-record.ts'
import { lockCompany } from './member-doors.ts'
import type { PersonConversationRelease } from './member-hooks.ts'
import { ORGANIZATION } from './organization.ts'
import type { ProjectApps } from './project-apps.ts'
import { invitation, member, user } from './tables.ts'

const Listed = Member.pick({ personId: true, name: true }).extend({
  id: z.string().regex(LIBRARY_ID),
  email: Email,
  role: Role,
  invitationsSent: z.number().int().nonnegative(),
  jobTitle: z.string().nullable(),
  department: z.string().nullable(),
})
type Listed = z.infer<typeof Listed>

// The invitations a removal would cancel: what the person sent here that still opens.
const columns = {
  id: member.id,
  personId: user.id,
  name: user.name,
  email: user.email,
  role: member.role,
  jobTitle: member.jobTitle,
  department: member.department,
  invitationsSent: sql<number>`(select count(*)::int from ${invitation}
    where ${invitation.organizationId} = ${member.organizationId}
    and ${invitation.inviterId} = ${member.userId}
    and ${invitation.status} = 'pending' and ${LIVE})`,
}

type Viewer = {
  personId: PersonId
  /** The roles the viewer gives, and so whose holders they may take out or change. */
  gives: readonly Role[]
  removes: boolean
  changes: boolean
  editsOthers: boolean
}

/** What the viewer may do to a row, as the writes decide it (code C26). */
function viewOf(viewer: Viewer, row: Listed): Member {
  const { id: _id, ...shown } = row
  const reaches = viewer.gives.includes(row.role)
  return {
    ...shown,
    mayRemove: viewer.personId === row.personId || (viewer.removes && reaches),
    mayChangeTo: viewer.changes && reaches ? viewer.gives.filter((next) => next !== row.role) : [],
    mayEditProfile: viewer.personId === row.personId || viewer.editsOthers,
  }
}

function viewerOf(admitted: CompanyProof, personId: PersonId): Viewer {
  const operator = admitted.kind === 'COMPANY_OPERATOR'
  const changes = operator || admitted.may('changeRole')
  return {
    personId,
    gives: rolesGivenBy(operator ? 'OPERATOR' : admitted.role),
    removes: operator || admitted.may('removeMember'),
    changes,
    editsOthers: changes,
  }
}

/**
 * The company's member the person is, as the listing's columns read them; none if they are not one.
 * A caller that `holds` keeps every other writer of the row out until it commits.
 */
async function memberRow(
  tx: ReadTx,
  input: { companyId: CompanyId; personId: PersonId },
  holds = false,
) {
  const query = tx
    .select(columns)
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(and(eq(member.organizationId, input.companyId), eq(member.userId, input.personId)))
  const [found] = await (holds ? query.for('update', { of: member }) : query)
  return Listed.optional().parse(found)
}

/** The member as the viewer, whom `admitted` proves, sees them in the caller's transaction. */
export async function memberViewed(
  tx: ReadTx,
  input: { admitted: CompanyProof; viewerId: PersonId; personId: PersonId },
): Promise<Member | undefined> {
  const row = await memberRow(tx, { companyId: input.admitted.companyId, personId: input.personId })
  if (row === undefined) return undefined
  return viewOf(viewerOf(input.admitted, input.viewerId), row)
}

export function readMembers(
  database: Database,
  input: { personId: PersonId; companyId: CompanyId },
  page: string | undefined,
) {
  return database.read({ kind: 'COMPANY', ...input }, async (tx) => {
    const admitted = await admitCompany({ tx, ...input, action: 'readMembers' })
    const key = pageKey(page, Listed.shape.id)
    const rows = await tx
      .select(columns)
      .from(member)
      .innerJoin(user, eq(member.userId, user.id))
      .where(
        and(
          eq(member.organizationId, admitted.companyId),
          after(sql`(${user.name}, ${member.id})`, key, (id) =>
            tx
              .select({ name: user.name, id: member.id })
              .from(member)
              .innerJoin(user, eq(user.id, member.userId))
              .where(and(eq(member.id, id), eq(member.organizationId, admitted.companyId))),
          ),
        ),
      )
      .orderBy(asc(user.name), asc(member.id))
      .limit(PAGE_SIZE + 1)
    const listed = pageOf(
      rows.map((row) => Listed.parse(row)),
      (row) => row.id,
    )
    const viewer = viewerOf(admitted, input.personId)
    return { members: listed.rows.map((row) => viewOf(viewer, row)), next: listed.next }
  })
}

const Named = z.object({ personId: PersonIdSchema, name: z.string().min(1), email: Email })

/** The company's members, each with their name and address. */
export async function companyMembersOf(tx: ReadTx, companyId: CompanyId) {
  const rows = await tx
    .select({ personId: user.id, name: user.name, email: user.email })
    .from(member)
    .innerJoin(user, eq(member.userId, user.id))
    .where(eq(member.organizationId, companyId))
    .orderBy(asc(user.name), asc(user.id))
  return rows.map((row) => Named.parse(row))
}

/**
 * The members of the company whose role takes the action. A caller that `locks` holds them with
 * `for key share` until it commits, so a person who leaves meanwhile waits for what the caller
 * writes for them (S8).
 */
export async function membersAllowed(
  tx: ReadTx,
  input: { companyId: CompanyId; action: MemberAction; locks: boolean },
): Promise<PersonId[]> {
  const query = tx
    .select({ personId: member.userId, role: member.role })
    .from(member)
    .where(eq(member.organizationId, input.companyId))
  const rows = await (input.locks ? query.for('key share') : query)
  return rows
    .filter((row) => roleTakes(Role.parse(row.role), input.action))
    .map((row) => PersonIdSchema.parse(row.personId))
}

/** The name and address of each of `personIds`, which the caller read from its company's rows. */
export async function peopleNamed(tx: ReadTx, personIds: readonly PersonId[]) {
  if (personIds.length === 0) return new Map<PersonId, z.infer<typeof Named>>()
  const rows = await tx
    .select({ personId: user.id, name: user.name, email: user.email })
    .from(user)
    .where(inArray(user.id, [...personIds]))
  return new Map(rows.map((row) => Named.parse(row)).map((named) => [named.personId, named]))
}

type OfMember = { person: Person; companyId: CompanyId; personId: PersonId }

/**
 * The company keeps an owner (security S11): the lock every change of people takes makes this count
 * the committed one, so two changes at once cannot each leave the other as the owner.
 */
async function keepOwner(
  tx: CommandTx,
  input: { companyId: CompanyId; leaving: Role; next?: Role },
) {
  const { creatorRole } = ORGANIZATION
  if (input.leaving !== creatorRole || input.next === creatorRole) return
  const owners = await tx.$count(
    member,
    and(eq(member.organizationId, input.companyId), eq(member.role, creatorRole)),
  )
  if (owners <= 1) throw new Failure('LAST_OWNER')
}

function refused(): Failure {
  return new Failure('NOT_FOUND', { details: { reason: 'FORBIDDEN' } })
}

/**
 * The member the removal takes out, after its checks, or nothing if they are already out: the
 * company's lock, then the admission, then the member, the order of every change of people. The
 * route is the Central's: a member takes a person out and leaves through the library's own
 * endpoints, and here is refused as an outsider is.
 */
async function removable(tx: CommandTx, input: OfMember) {
  await lockCompany(tx, input.companyId)
  await admitOperatorOnCompany({
    tx,
    personId: input.person.id,
    companyId: input.companyId,
    action: 'removeMember',
  })
  const target = await memberRow(tx, input)
  if (target === undefined) return undefined
  await keepOwner(tx, { companyId: input.companyId, leaving: target.role })
  return target
}

/**
 * The Central takes a person out of a client; a person already out stays out.
 * Their pending invitations go with them, and so do their rows on the lists of the company's apps:
 * no access outlives the removal (S13), and their sessions in those apps end after the commit.
 * Their conversations go first, with no transaction open (data D22), after a first pass of the same
 * checks: if the Builder cannot release them, the person stays, `PERSON_REMOVAL_PENDING`. It
 * writes through the plugin's adapter: the endpoints
 * require the caller to be a member, which the operator is not, and their last-owner count is not
 * locked (docs/reference/boundaries.md). Returns the role the person held, or nothing if absent.
 */
export function removeMemberCommand(deps: {
  auth: Auth
  libraryCommand: LibraryCommand
  releaseConversations: PersonConversationRelease
  apps: ProjectApps
}) {
  return async (input: OfMember) => {
    const { companyId, personId } = input
    const found = await deps.libraryCommand(companyScope(input), (tx) => removable(tx, input))
    if (found === undefined) return undefined
    await deps.releaseConversations({ companyId, personId }).catch((cause: unknown) => {
      throw new Failure('PERSON_REMOVAL_PENDING', { cause })
    })
    const removed = await deps.libraryCommand(companyScope(input), async (tx) => {
      const target = await removable(tx, input)
      if (target === undefined) return undefined
      const adapter = await organizationAdapter(deps.auth)
      await adapter.deleteMember({
        memberId: target.id,
        organizationId: companyId,
        userId: personId,
      })
      await cancelSentBy(tx, { companyId, personId })
      await deps.apps.cancelSentBy(tx, { companyId, personId })
      const projectIds = await deps.apps.takeAccess(tx, { companyId, personId })
      const operator = { personId: input.person.id, kind: 'OPERATOR' } as const
      const entry = { kind: 'MEMBER_REMOVED', subjectPersonId: personId } as const
      await recordAdmin(tx, companyId, operator, entry)
      for (const next of await publisherLeft(deps.apps, tx, { companyId, entry }))
        await recordAdmin(tx, companyId, operator, next)
      return { role: target.role, projectIds }
    })
    if (removed === undefined) return undefined
    await deps.apps.endSessions({ projectIds: removed.projectIds, personId })
    return removed.role
  }
}

/**
 * Changes a member's role from the role the author saw (code C38), through the adapter, for a member
 * who may change roles or the operator: neither touches a role they do not give. The company's lock
 * orders it with every change of people, and the member's row is held from the read to the commit,
 * so a change made outside this command is waited for, not overwritten. Answers the member, and the
 * role the write replaced, none when the wanted one already stood.
 */
export function changeMemberRoleCommand(deps: { auth: Auth; libraryCommand: LibraryCommand }) {
  return (input: OfMember, edit: Edit<StateOf<typeof changeMemberRole>>) =>
    deps.libraryCommand(companyScope(input), async (tx) => {
      const { companyId, personId } = input
      const actorId = input.person.id
      await lockCompany(tx, companyId)
      const admitted = await admitCompany({
        tx,
        personId: actorId,
        companyId,
        action: 'changeRole',
      })
      const target = await memberRow(tx, input, true)
      const { gives } = viewerOf(admitted, actorId)
      const wanted = edit.sent.set.role
      if (!target || !wanted || !gives.includes(target.role) || !gives.includes(wanted))
        throw refused()
      function actorKind() {
        if (admitted.kind === 'COMPANY_OPERATOR') return 'OPERATOR'
        return actorId === personId ? 'SELF' : 'MEMBER'
      }
      /** The member as the actor sees them now, whose own role the write may have changed. */
      async function answered(replaced?: Role) {
        const viewing = await admitCompany({
          tx,
          personId: actorId,
          companyId,
          action: 'readMembers',
        })
        const seen = await memberViewed(tx, { admitted: viewing, viewerId: actorId, personId })
        if (seen === undefined) throw refused()
        return { member: seen, replaced }
      }
      return edit.commit((work) => work(tx), {
        lock: () => lockCompany(tx, companyId),
        read: () => Promise.resolve({ role: target.role }),
        canonical: asSent,
        valid: noRule,
        write: async (_, next) => {
          await keepOwner(tx, { companyId, leaving: target.role, next: next.role })
          const adapter = await organizationAdapter(deps.auth)
          await adapter.updateMember(target.id, next.role)
          await recordAdmin(
            tx,
            companyId,
            { personId: actorId, kind: actorKind() },
            { kind: 'MEMBER_ROLE_CHANGED', subjectPersonId: personId, role: next.role },
          )
          return answered(target.role)
        },
        already: () => answered(),
      })
    })
}
