import type { CompanyId, InvitationId, Next } from '@conexus/hub-api'
import {
  acceptInvitation,
  CAPACITY,
  cancelInvitation,
  changeMemberRole,
  createInvitation,
  createInvitationPassword,
  createRole,
  declineInvitation,
  deleteRole,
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
type Paged<Item> = { items: Item[]; next: Next }

/** Every item of a list, page after page up to its capacity: what a screen that names or picks cannot stop short of. */
async function everyPage<Item>(
  read: (page: string | undefined) => Promise<Paged<Item>>,
  capacity: number,
): Promise<Item[]> {
  const items: Item[] = []
  let page: string | undefined
  do {
    const one = await read(page)
    items.push(...one.items)
    page = one.next.kind === 'MORE' ? one.next.page : undefined
  } while (page !== undefined && items.length < capacity)
  return items
}

/** Every member of a company, for a screen that names or picks people and cannot stop at the first page. */
export function everyMemberQuery(companyId: CompanyId) {
  const first = membersQuery(companyId, undefined)
  return {
    queryKey: [...hubQueryPrefix(listMembers, { companyId }), 'every'],
    queryFn: (context: Parameters<typeof first.queryFn>[0]) =>
      everyPage(async (page) => {
        const read = await membersQuery(companyId, page).queryFn(context)
        return { items: read.members, next: read.next }
      }, CAPACITY.members),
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
    queryFn: (context: Parameters<ReturnType<typeof invitationsQuery>['queryFn']>[0]) =>
      everyPage(async (page) => {
        const read = await invitationsQuery(companyId, page).queryFn(context)
        return { items: read.invitations, next: read.next }
      }, CAPACITY.openInvitations),
  }
}
export function receivedInvitationQuery(invitationId: InvitationId) {
  return hubQuery(getInvitation, { params: { invitationId } })
}

export const chooseNickname = hubMutation(setCompanyNickname)
export const inviteToCompany = hubMutation(createInvitation)
export const cancelCompanyInvitation = hubMutation(cancelInvitation)
export const renewCompanyInvitation = hubMutation(renewInvitation)
export const createReceivedPassword = { ...hubMutation(createInvitationPassword), meta: KEEP_CACHE }
export const declineReceivedInvitation = hubMutation(declineInvitation)
export const acceptReceivedInvitation = hubMutation(acceptInvitation)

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
