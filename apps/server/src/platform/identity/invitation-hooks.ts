import { CompanyId, Email, PersonId, ROLE_LABELS, Role } from '@conexus/contracts'
import { and, eq, sql } from 'drizzle-orm'
import type { Config } from '../../infra/config/config.ts'
import type { Database } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { Failure, logFailure } from '../../infra/failure.ts'
import type { SendMail } from '../../infra/mail/mail.ts'
import { invitationMail } from './messages.ts'
import { refuseRoleList } from './one-role.ts'
import { invitation } from './schema.ts'

type Deps = {
  database: Database
  config: Config
  sendMail: SendMail
  log: () => FailureLog
}

type Sending = {
  id: string
  role: string
  email: string
  organization: { id: string; name: string }
  invitation: { expiresAt: Date }
  inviter: { user: { id: string; name: string } }
}

/**
 * The library's invitation e-mail: the Hub's own words and link. The library does not wait for it,
 * so a send that fails is a line in the log with its code, as the recovery e-mail's is.
 */
function sendInvitationEmailBy(deps: Deps) {
  return async (data: Sending) => {
    const to = Email.parse(data.email)
    const roleLabel = ROLE_LABELS[Role.parse(data.role)]
    try {
      await deps.sendMail(
        await invitationMail({
          to,
          companyName: data.organization.name,
          inviter: { kind: 'MEMBER', name: data.inviter.user.name },
          gives: { kind: 'COMPANY', roleLabel },
          link: `${deps.config.publicOrigin}/invitations/${data.id}`,
          expiresAt: data.invitation.expiresAt.toISOString(),
        }),
      )
    } catch (error) {
      if (error instanceof Failure) logFailure(deps.log(), error)
      else throw error
    }
  }
}

/**
 * Before a company's invitation is written, what the library cannot see: an expired one of the
 * address still holds the one-open-invitation index. The address's invitations to the company's
 * apps stay: an app's list is not the company's. A failure here stops the invitation, and what was
 * canceled stays canceled, the closed side.
 */
function cancelOpenOf(deps: Deps) {
  return async (data: {
    invitation: { email: string; role: unknown }
    inviter: { id: string }
    organization: { id: string }
  }) => {
    refuseRoleList(data.invitation.role)
    const companyId = CompanyId.parse(data.organization.id)
    const email = data.invitation.email.toLowerCase()
    const personId = PersonId.parse(data.inviter.id)
    await deps.database.command({ kind: 'COMPANY', companyId, personId }, (tx) =>
      tx
        .update(invitation)
        .set({ status: 'canceled' })
        .where(
          and(
            eq(invitation.organizationId, companyId),
            sql`lower(${invitation.email}) = ${email}`,
            eq(invitation.status, 'pending'),
          ),
        ),
    )
  }
}

/** The library's invitation options the Hub fills: the e-mail and the one rule before a write. */
export function invitationHooks(deps: Deps) {
  return {
    sendInvitationEmail: sendInvitationEmailBy(deps),
    organizationHooks: { beforeCreateInvitation: cancelOpenOf(deps) },
  }
}
