import { z } from 'zod'

/** From the most privileged to the least: the four roles every company has, and the only ones. */
export const FIXED_ROLES = ['owner', 'admin', 'developer', 'member'] as const

/** The one role a member holds, or an invitation gives. */
export const Role = z.enum(FIXED_ROLES)
export type Role = z.infer<typeof Role>

/** The roles the Operations Central invites with in a client: the rule, read by the Hub and its form. */
export const OPERATOR_INVITES_AS: readonly Role[] = ['owner']

/** The Portuguese name of each role, on the screens and in the mail. */
export const ROLE_LABELS: Record<Role, string> = {
  owner: 'Dono',
  admin: 'Administrador',
  developer: 'Desenvolvedor',
  member: 'Membro',
}

/**
 * What the person may do in the company, for the screens to read instead of the role: the Hub
 * answers from the same table its routes admit by (code C26).
 */
export const CompanyMay = z.object({
  manageAgents: z.boolean(),
  manageAutomations: z.boolean(),
  manageCopies: z.boolean(),
  manageNetwork: z.boolean(),
  openAllNetwork: z.boolean(),
  openConversationNetwork: z.boolean(),
  proposeTreatment: z.boolean(),
  approveTreatment: z.boolean(),
  readDataReads: z.boolean(),
  readAdminEntries: z.boolean(),
  manageTeams: z.boolean(),
  manageDataGrants: z.boolean(),
  viewAppData: z.boolean(),
  publishUnattendedWrite: z.boolean(),
})
export type CompanyMay = z.infer<typeof CompanyMay>
