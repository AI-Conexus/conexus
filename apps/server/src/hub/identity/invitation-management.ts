import type { CompanyId, InvitationId, Person, PersonId } from '@conexus/hub-api'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { CompanyOperatorProof } from './admission.ts'
import type { Auth, LibraryCommand } from './auth.ts'
import { invitationExpiry } from './auth.ts'
import { companyById } from './companies.ts'
import { roleLabelOf } from './company-roles.ts'
import {
  admitInvitingOperator,
  cancelThrough,
  companyScope,
  LIVE,
  operatorInviter,
  PendingRow,
  pending,
  pendingOf,
  Status,
} from './invitations.ts'
import { lockCompany } from './member-doors.ts'
import { invitation, session } from './tables.ts'

/** The operator's management of a company's owner invitation; a member's is the library's (U4). */
type Manage = {
  person: Person
  companyId: CompanyId
  invitationId: InvitationId
  revision: number
  sessionToken: string
}
const ManagedRow = PendingRow.extend({
  status: Status,
  live: z.boolean(),
  superseded: z.boolean(),
})

async function admittedInvitation(tx: CommandTx, input: Manage) {
  await lockCompany(tx, input.companyId)
  const [active] = await tx
    .select({ id: session.id })
    .from(session)
    .where(
      and(
        eq(session.token, input.sessionToken),
        eq(session.userId, input.person.id),
        sql`${session.expiresAt} > statement_timestamp()`,
      ),
    )
    .for('share')
  if (active === undefined) throw new Failure('SESSION_REQUIRED')
  const admitted = await admitInvitingOperator(tx, {
    companyId: input.companyId,
    personId: input.person.id,
    action: 'invite',
  })
  const [found] = await tx
    .select({
      ...pending,
      status: invitation.status,
      live: sql<boolean>`${LIVE}`,
      superseded: sql<boolean>`${invitation.supersededAt} is not null`,
    })
    .from(invitation)
    .where(
      and(eq(invitation.id, input.invitationId), eq(invitation.organizationId, input.companyId)),
    )
  const row = ManagedRow.optional().parse(found)
  if (row === undefined) throw new Failure('NOT_FOUND')
  return { admitted, row }
}

function current(row: z.infer<typeof ManagedRow>, input: Manage): void {
  if (row.status !== 'pending') throw new Failure('INVITATION_CLOSED')
  if (row.revision !== input.revision) throw new Failure('INVITATION_STALE')
}

/**
 * Cancels what a person sent to a company when they leave it, as a cancel does: the status closes
 * and the revision advances, so a screen reading the old one meets INVITATION_STALE. An expired one
 * still holds its address in the unique index, so it is canceled too (data D15).
 */
export async function cancelSentBy(
  tx: CommandTx,
  input: { companyId: CompanyId; personId: PersonId },
): Promise<void> {
  await tx
    .update(invitation)
    .set({ status: 'canceled', revision: sql`${invitation.revision} + 1` })
    .where(
      and(
        eq(invitation.organizationId, input.companyId),
        eq(invitation.inviterId, input.personId),
        eq(invitation.status, 'pending'),
      ),
    )
}

export function cancelInvitationCommand(deps: { auth: Auth; libraryCommand: LibraryCommand }) {
  return (input: Manage) =>
    deps.libraryCommand(companyScope(input), async (tx) => {
      const { row } = await admittedInvitation(tx, input)
      if (row.status === 'canceled' && !row.superseded) return false
      current(row, input)
      await cancelThrough(deps.auth, row.id)
      await tx
        .update(invitation)
        .set({ revision: sql`${invitation.revision} + 1` })
        .where(eq(invitation.id, row.id))
      return true
    })
}

/** Renews the invitation for the operator, who is no member: the new expiry is the plugin's own. */
async function renewed(tx: CommandTx, row: z.infer<typeof ManagedRow>) {
  const [renewal] = await tx
    .update(invitation)
    .set({
      revision: sql`${invitation.revision} + 1`,
      mailedAt: null,
      expiresAt: invitationExpiry(),
    })
    .where(eq(invitation.id, row.id))
    .returning(pending)
  return pendingOf(PendingRow.parse(renewal))
}

export function renewInvitationCommand(deps: { libraryCommand: LibraryCommand }) {
  return (input: Manage) =>
    deps.libraryCommand(companyScope(input), async (tx) => {
      const { admitted, row } = await admittedInvitation(tx, input)
      current(row, input)
      if (!row.live) throw new Failure('INVITATION_CLOSED')
      return {
        invitation: await renewed(tx, row),
        companyName: (await companyById(tx, input.companyId)).name,
        inviter: operatorInviter(admitted satisfies CompanyOperatorProof),
        roleLabel: await roleLabelOf(tx, { companyId: input.companyId, role: row.role }),
      }
    })
}
