import type { CompanyId, PersonId, TeamId } from '@conexus/contracts'
import { listTeams } from '@conexus/contracts'
import { authClient } from '../../../platform/auth-client.ts'
import { authData, hubQuery } from '../../../platform/hub.ts'

/** The company's groups and who is in each, as the Hub lists them for every member. */
export function teamsQuery(companyId: CompanyId) {
  return hubQuery(listTeams, { params: { companyId } })
}

// A group is written only through the library's own endpoints, which check who may.
type InGroup = { companyId: CompanyId; teamId: TeamId }

export const createGroup = {
  mutationKey: ['createTeam'],
  mutationFn: async ({ companyId, name }: { companyId: CompanyId; name: string }) =>
    authData(authClient.organization.createTeam({ name, organizationId: companyId })),
}
export const renameGroup = {
  mutationKey: ['updateTeam'],
  // This one endpoint takes the company inside `data`.
  mutationFn: async ({ companyId, teamId, name }: InGroup & { name: string }) =>
    authData(
      authClient.organization.updateTeam({ teamId, data: { name, organizationId: companyId } }),
    ),
}
export const removeGroup = {
  mutationKey: ['removeTeam'],
  mutationFn: async ({ companyId, teamId }: InGroup) =>
    authData(authClient.organization.removeTeam({ teamId, organizationId: companyId })),
}
export const addToGroup = {
  mutationKey: ['addTeamMember'],
  mutationFn: async ({ companyId, teamId, personId }: InGroup & { personId: PersonId }) =>
    authData(
      authClient.organization.addTeamMember({
        teamId,
        userId: personId,
        organizationId: companyId,
      }),
    ),
}
export const takeFromGroup = {
  mutationKey: ['removeTeamMember'],
  mutationFn: async ({ companyId, teamId, personId }: InGroup & { personId: PersonId }) =>
    authData(
      authClient.organization.removeTeamMember({
        teamId,
        userId: personId,
        organizationId: companyId,
      }),
    ),
}
