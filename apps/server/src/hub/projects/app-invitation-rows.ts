import type { CompanyId, PersonId } from '@conexus/hub-api'
import { AppAccessInvitation, ProjectId } from '@conexus/hub-api'
import { and, asc, eq, sql } from 'drizzle-orm'
import type { CommandTx, ReadTx } from '../../platform/database.ts'
import { appInvitation } from './tables.ts'

/** Still open by the database's clock, as the company's invitations are read. */
export const LIVE = sql`${appInvitation.expiresAt} > statement_timestamp()`
export const ADDRESS = sql`lower(${appInvitation.email})`

/** The open invitations to a Projeto's app, the oldest first, for its list. */
export async function openAppInvitations(
  tx: ReadTx,
  ids: { companyId: CompanyId; projectId: ProjectId },
): Promise<AppAccessInvitation[]> {
  const rows = await tx
    .select({
      id: appInvitation.id,
      email: appInvitation.email,
      role: appInvitation.role,
      expiresAt: appInvitation.expiresAt,
    })
    .from(appInvitation)
    .where(
      and(
        eq(appInvitation.companyId, ids.companyId),
        eq(appInvitation.projectId, ids.projectId),
        eq(appInvitation.status, 'pending'),
        LIVE,
      ),
    )
    .orderBy(asc(appInvitation.createdAt), asc(appInvitation.id))
  return rows.map((row) =>
    AppAccessInvitation.parse({ ...row, expiresAt: row.expiresAt.toISOString() }),
  )
}

/**
 * Cancels the open invitations to the company's apps for an address, all of them or one Projeto's,
 * and answers their Projetos. An expired one still holds the address in the unique index, so it is
 * canceled too. A company invitation replaces them, a member using every app (E1).
 */
export async function cancelOpenAppInvitations(
  tx: CommandTx,
  input: { companyId: CompanyId; email: string; projectId?: ProjectId },
): Promise<ProjectId[]> {
  const canceled = await tx
    .update(appInvitation)
    .set({ status: 'canceled', revision: sql`${appInvitation.revision} + 1` })
    .where(
      and(
        eq(appInvitation.companyId, input.companyId),
        sql`${ADDRESS} = ${input.email.toLowerCase()}`,
        input.projectId === undefined ? undefined : eq(appInvitation.projectId, input.projectId),
        eq(appInvitation.status, 'pending'),
      ),
    )
    .returning({ projectId: appInvitation.projectId })
  return canceled.map((row) => ProjectId.parse(row.projectId))
}

/** Cancels what a person sent to a company when they leave it, as the company's own are. */
export async function cancelAppInvitationsSentBy(
  tx: CommandTx,
  input: { companyId: CompanyId; personId: PersonId },
): Promise<void> {
  await tx
    .update(appInvitation)
    .set({ status: 'canceled', revision: sql`${appInvitation.revision} + 1` })
    .where(
      and(
        eq(appInvitation.companyId, input.companyId),
        eq(appInvitation.inviterId, input.personId),
        eq(appInvitation.status, 'pending'),
      ),
    )
}
