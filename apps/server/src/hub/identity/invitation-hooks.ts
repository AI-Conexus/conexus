import { CompanyId, Email, PersonId, Role } from '@conexus/hub-api'
import { and, eq, sql } from 'drizzle-orm'
import type { Config } from '../../platform/config.ts'
import type { Database } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import { Failure, logFailure } from '../../platform/failure.ts'
import type { SendMail } from '../../platform/mail.ts'
import { roleLabelOf } from './company-roles.ts'
import { invitationMail } from './messages.ts'
import type { ProjectApps } from './project-apps.ts'
import { refuseRoleList } from './role-hooks.ts'
import { invitation } from './tables.ts'

type Deps = {
  database: Database
  config: Config
  sendMail: SendMail
  apps: () => ProjectApps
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
    const companyId = CompanyId.parse(data.organization.id)
    const to = Email.parse(data.email)
    try {
      const roleLabel = await deps.database.read(
        { kind: 'COMPANY', companyId, personId: PersonId.parse(data.inviter.user.id) },
        (tx) => roleLabelOf(tx, { companyId, role: Role.parse(data.role) }),
      )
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
 * address still holds the one-open-invitation index, and the address's open invitations to the
 * company's apps give way to the company's, a member using every app. A failure here stops the
 * invitation, and what was canceled stays canceled, the closed side.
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
    const canceled = await deps.database.command(
      { kind: 'COMPANY', companyId, personId },
      async (tx) => {
        await tx
          .update(invitation)
          .set({ status: 'canceled' })
          .where(
            and(
              eq(invitation.organizationId, companyId),
              sql`lower(${invitation.email}) = ${email}`,
              eq(invitation.status, 'pending'),
            ),
          )
        return deps.apps().cancelOpenAppInvitations(tx, { companyId, email })
      },
    )
    for (const projectId of canceled) {
      deps.log().info({ companyId, projectId }, 'INVITATION_CANCELED')
    }
  }
}

/** The library's invitation options the Hub fills: the e-mail and the one rule before a write. */
export function invitationHooks(deps: Deps) {
  return {
    sendInvitationEmail: sendInvitationEmailBy(deps),
    organizationHooks: { beforeCreateInvitation: cancelOpenOf(deps) },
  }
}
