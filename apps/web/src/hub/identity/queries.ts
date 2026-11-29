import type { CompanyId, InvitationId, ListedInvitation, Member } from '@conexus/hub-api'
import {
  acceptAppInvitation,
  acceptInvitation,
  CAPACITY,
  cancelInvitation,
  changeMemberRole,
  createAppInvitationPassword,
  createInvitation,
  createInvitationPassword,
  createRole,
  declineAppInvitation,
  declineInvitation,
  deleteRole,
  getAppInvitation,
  getCompany,
  getInvitation,
  listCompanies,
  listCompanyAppAccess,
  listInvitations,
  listMembers,
  listMyApps,
  listRoles,
  Person,
  removeMember,
  renewInvitation,
  revokeAllAppAccess,
  setCompanyNickname,
  setMemberProfile,
  updateRole,
} from '@conexus/hub-api'
import type { QueryClient, QueryFunctionContext } from '@tanstack/react-query'
import { authClient } from '../../lib/auth-client.ts'
import { RECOVERY_TOO_MANY, SIGN_IN_TOO_MANY } from '../../platform/auth-failures.ts'
import { authData, hubMutation, hubQuery, hubQueryPrefix } from '../../platform/hub.ts'

// A session write replaces the cache itself (web W28), so it keeps the cache the others refresh.
const KEEP_CACHE = { keepCache: true } as const

/** Who is in, as the library's own session read says it: nobody is an answer, not a failure. */
export type SessionState = { state: 'SIGNED_IN'; person: Person } | { state: 'SIGNED_OUT' }

export const sessionQuery = {
  queryKey: ['session'] as const,
  queryFn: async ({ signal }: QueryFunctionContext): Promise<SessionState> => {
    const data = await authData(authClient.getSession({ fetchOptions: { signal } }))
    return data === null
      ? { state: 'SIGNED_OUT' }
      : { state: 'SIGNED_IN', person: Person.parse(data.user) }
  },
}
export const signIn = {
  mutationKey: ['signIn'],
  mutationFn: async (values: { email: string; password: string }) => {
    await authData(authClient.signIn.email(values), SIGN_IN_TOO_MANY)
  },
  meta: KEEP_CACHE,
}
export const signOut = {
  mutationKey: ['signOut'],
  mutationFn: async () => {
    await authData(authClient.signOut())
  },
  meta: KEEP_CACHE,
}
export const choosePassword = {
  mutationKey: ['choosePassword'],
  mutationFn: async (values: { token: string; newPassword: string }) => {
    await authData(authClient.resetPassword(values))
  },
}
export const requestRecovery = {
  mutationKey: ['requestRecovery'],
  mutationFn: async (values: { email: string }) => {
    await authData(authClient.requestPasswordReset(values), RECOVERY_TOO_MANY)
  },
}

export function companiesQuery(page: string | undefined) {
  return hubQuery(listCompanies, { query: { page } })
}
export function companyQuery(companyId: CompanyId) {
  return hubQuery(getCompany, { params: { companyId } })
}
export function membersQuery(companyId: CompanyId, page: string | undefined) {
  return hubQuery(listMembers, { params: { companyId }, query: { page } })
}
/**
 * Every member of a company, page after page up to the company's capacity, for a screen that
 * names or picks people and cannot stop at the first page.
 */
export function everyMemberQuery(companyId: CompanyId) {
  const first = membersQuery(companyId, undefined)
  return {
    queryKey: [...hubQueryPrefix(listMembers, { companyId }), 'every'],
    queryFn: async (context: Parameters<typeof first.queryFn>[0]) => {
      const members: Member[] = []
      let page: string | undefined
      do {
        const read = await membersQuery(companyId, page).queryFn(context)
        members.push(...read.members)
        page = read.next.kind === 'MORE' ? read.next.page : undefined
      } while (page !== undefined && members.length < CAPACITY.members)
      return members
    },
  }
}
export function companyAppAccessQuery(companyId: CompanyId, page: string | undefined) {
  return hubQuery(listCompanyAppAccess, { params: { companyId }, query: { page } })
}
export const myAppsQuery = hubQuery(listMyApps)
export const revokeEveryApp = hubMutation(revokeAllAppAccess)
export function invitationsQuery(companyId: CompanyId, page: string | undefined) {
  return hubQuery(listInvitations, { params: { companyId }, query: { page } })
}
/** Every open invitation of the company, all the pages of the list, for what must not miss one. */
export function everyInvitationQuery(companyId: CompanyId) {
  return {
    queryKey: [...hubQueryPrefix(listInvitations, { companyId }), 'every'],
    queryFn: async (context: Parameters<ReturnType<typeof invitationsQuery>['queryFn']>[0]) => {
      const invitations: ListedInvitation[] = []
      let page: string | undefined
      do {
        const read = await invitationsQuery(companyId, page).queryFn(context)
        invitations.push(...read.invitations)
        page = read.next.kind === 'MORE' ? read.next.page : undefined
      } while (page !== undefined && invitations.length < CAPACITY.openInvitations)
      return invitations
    },
  }
}
export function receivedInvitationQuery(invitationId: InvitationId) {
  return hubQuery(getInvitation, { params: { invitationId } })
}

export function receivedAppInvitationQuery(invitationId: InvitationId) {
  return hubQuery(getAppInvitation, { params: { invitationId } })
}

export const chooseNickname = hubMutation(setCompanyNickname)
export const inviteToCompany = hubMutation(createInvitation)
export const cancelCompanyInvitation = hubMutation(cancelInvitation)
export const renewCompanyInvitation = hubMutation(renewInvitation)
export const createReceivedPassword = { ...hubMutation(createInvitationPassword), meta: KEEP_CACHE }
export const declineReceivedInvitation = hubMutation(declineInvitation)
export const acceptReceivedInvitation = hubMutation(acceptInvitation)
export const createReceivedAppPassword = {
  ...hubMutation(createAppInvitationPassword),
  meta: KEEP_CACHE,
}
export const declineReceivedAppInvitation = hubMutation(declineAppInvitation)
export const acceptReceivedAppInvitation = hubMutation(acceptAppInvitation)

export function rolesQuery(companyId: CompanyId) {
  return hubQuery(listRoles, { params: { companyId } })
}
export const createCompanyRole = hubMutation(createRole)
export const changeCompanyRole = hubMutation(updateRole)
export const deleteCompanyRole = hubMutation(deleteRole)

export const removePerson = hubMutation(removeMember)
export const changePersonRole = hubMutation(changeMemberRole)
export const writeMemberProfile = hubMutation(setMemberProfile)

/** What the cache holds of a company the person has left: its page, its people and its invitations. */
export function forgetCompany(queryClient: QueryClient, companyId: CompanyId): void {
  for (const read of [getCompany, listMembers, listInvitations]) {
    queryClient.removeQueries({ queryKey: hubQueryPrefix(read, { companyId }) })
  }
}
