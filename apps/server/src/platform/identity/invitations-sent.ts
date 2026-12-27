import type { CompanyId, PersonId } from '@conexus/contracts'
import { and, eq, sql } from 'drizzle-orm'
import type { CommandTx } from '../../infra/database/database.ts'
import { invitation } from './schema.ts'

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
