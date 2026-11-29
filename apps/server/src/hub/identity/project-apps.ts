import type { CompanyId, PersonId, ProjectId } from '@conexus/hub-api'
import type { CommandTx } from '../../platform/database.ts'

/**
 * What a member's removal and a company's invitation ask of Projects (code C4), which owns the
 * Projeto, the rows of who uses its app, their invitations and the roles of its published version.
 * `main.ts` hands it over with the routes, Projects being made after identity.
 */
export type ProjectApps = {
  /** Deletes the person's rows in the company, all of them, and answers their Projetos. */
  takeAccess(tx: CommandTx, ids: { companyId: CompanyId; personId: PersonId }): Promise<ProjectId[]>
  /** Ends the person's sessions in those Projetos' apps, after the commit that took the rows. */
  endSessions(ids: { projectIds: readonly ProjectId[]; personId: PersonId }): Promise<void>
  /** Cancels the address's open invitations to the company's apps, and answers their Projetos. */
  cancelOpenAppInvitations(
    tx: CommandTx,
    input: { companyId: CompanyId; email: string },
  ): Promise<ProjectId[]>
  /** Cancels the app invitations a person sent to the company, when they leave it. */
  cancelSentBy(tx: CommandTx, input: { companyId: CompanyId; personId: PersonId }): Promise<void>
}
