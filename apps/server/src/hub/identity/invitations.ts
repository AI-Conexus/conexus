import type { CompanyId, Person, PersonId } from '@conexus/hub-api'
import { Email, InvitationId, OPERATOR_INVITES_AS, PendingInvitation, Role } from '@conexus/hub-api'
import { and, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { CompanyOperatorProof } from './admission.ts'
import { admitCompany, isOperator } from './admission.ts'
import type { Auth } from './auth.ts'
import { organizationAdapter } from './auth.ts'
import type { Inviter } from './messages.ts'
import { invitation } from './tables.ts'

// The founder's number, step 4 answer 6: invitations per person and minute.
export const INVITATION_PACE = { most: 10, window: sql`interval '1 minute'` }
export const Status = z.enum(['pending', 'accepted', 'rejected', 'canceled'])

/** The library's invitation row, with the role it gives in the company. */
export const pending = {
  id: invitation.id,
  email: invitation.email,
  role: invitation.role,
  expiresAt: invitation.expiresAt,
  revision: invitation.revision,
}

/** Still open by the database's clock; the plugin's own check reads the application's. */
export const LIVE = sql`${invitation.expiresAt} > statement_timestamp()`
export const ADDRESS = sql`lower(${invitation.email})`

export const PendingRow = z.object({
  id: InvitationId,
  email: Email,
  role: Role,
  expiresAt: z.date(),
  revision: z.number().int().nonnegative(),
})
export type PendingRow = z.infer<typeof PendingRow>

export function pendingOf(row: PendingRow) {
  return PendingInvitation.parse({
    ...row,
    state: 'PENDING',
    expiresAt: row.expiresAt.toISOString(),
  })
}

/** A company route's scope: the company its address names, for the person of the session. */
export function companyScope(input: { person: Person; companyId: CompanyId }) {
  return { kind: 'COMPANY', companyId: input.companyId, personId: input.person.id } as const
}

/**
 * Admits the operator on the company: these routes are the Central's, whose operator is no member
 * and so has no endpoint of the library. A member's invitations are the library's own (U4).
 */
export async function admitInvitingOperator(
  tx: ReadTx,
  input: { personId: PersonId; companyId: CompanyId; action: 'invite' | 'readInvitations' },
): Promise<CompanyOperatorProof> {
  const admitted = await admitCompany({ tx, ...input })
  if (admitted.kind !== 'COMPANY_OPERATOR') {
    throw new Failure('NOT_FOUND', { details: { reason: 'OUTSIDER' } })
  }
  return admitted
}

/** The operator invites as Conexus, a company's first owner or another (steps 4.2 and 6). */
export function operatorInviter(admitted: CompanyOperatorProof): Inviter {
  return { kind: 'CONEXUS', firstOwner: admitted.firstOwner }
}

/** A client's first owner is never an operator: Conexus is never a member (step 4.2). */
export async function checkOwnerNotOperator(tx: CommandTx, email: Email): Promise<void> {
  if (await isOperator(tx, email)) throw new Failure('CLIENT_OWNER_IS_OPERATOR')
}

/**
 * Cancels an invitation of the operator, who is no member and so has no endpoint of the library,
 * through its adapter, the Hub's admission having decided (docs/reference/boundaries.md).
 */
export async function cancelThrough(auth: Auth, invitationId: InvitationId): Promise<void> {
  const adapter = await organizationAdapter(auth)
  await adapter.updateInvitation({ invitationId, status: 'canceled' })
}

/**
 * The operator invites one owner at a time, only as owner. An expired one the operator replaces is
 * not live, so it does not count.
 */
export async function checkOwnerInvitation(
  tx: CommandTx,
  input: { admitted: CompanyOperatorProof; email: Email; role: Role },
) {
  const { admitted } = input
  if (!OPERATOR_INVITES_AS.includes(input.role)) throw new Failure('INVITATION_ROLE_REFUSED')
  const live = await tx.$count(
    invitation,
    and(
      eq(invitation.organizationId, admitted.companyId),
      eq(invitation.role, 'owner'),
      eq(invitation.status, 'pending'),
      LIVE,
    ),
  )
  if (live > 0) throw new Failure('OWNER_INVITATION_OPEN')
  await checkOwnerNotOperator(tx, input.email)
}
