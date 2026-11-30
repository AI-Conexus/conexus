import type {
  AppEntry,
  AppInvitationView,
  Company,
  CompanyId,
  InvitationId,
  Person,
  PersonId,
  ProjectId,
} from '@conexus/hub-api'
import type { CommandTx } from '../../platform/database.ts'

/**
 * What a member's removal and a company's invitation ask of Projects (code C4), which owns the
 * Projeto, the rows of who uses its app, their invitations and the roles of its published version.
 * `main.ts` hands it over with the routes, Projects being made after identity.
 */
type Link = { invitationId: InvitationId; person: Person | undefined }

/**
 * An invitation to an app, which Projects owns, answers at the company invitation's link and API
 * addresses: the routes ask `owns` and hand the step to Projects when it does.
 */
export type AppInvitationLink = {
  owns(invitationId: InvitationId): Promise<boolean>
  read(input: Link): Promise<AppInvitationView>
  /** The new person's session cookies. */
  createPassword(
    input: Link & { revision: number; name: string; password: string; headers: Headers },
  ): Promise<string[]>
  /** True on the first declination, false on a repeat. */
  decline(input: Link & { revision: number }): Promise<boolean>
  accept(input: {
    person: Person
    sessionToken: string
    invitationId: InvitationId
    revision: number
  }): Promise<{ company: Company; app: AppEntry; accepted: boolean; projectId: ProjectId }>
}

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
  /** The Projetos whose published app the person answers for. */
  publishedBy(
    tx: CommandTx,
    input: { companyId: CompanyId; personId: PersonId },
  ): Promise<ProjectId[]>
  link: AppInvitationLink
}
