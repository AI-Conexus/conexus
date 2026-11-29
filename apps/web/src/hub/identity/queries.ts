import type { ListedInvitation, Member, RoleView } from '@conexus/hub-api'
import {
  acceptInvitation,
  CAPACITY,
  cancelInvitation,
  changeMemberRole,
  CompanyId,
  createInvitation,
  createInvitationPassword,
  declineInvitation,
  connectorResource,
  Email,
  FIXED_ROLES,
  fixedRole,
  getCompany,
  getInvitation,
  InvitationId,
  listCompanies,
  listCompanyAppAccess,
  listInvitations,
  listMembers,
  listMyApps,
  Person,
  removeMember,
  renewInvitation,
  ROLE_LABELS,
  Role,
  RoleConnectors,
  readsAll,
  revokeAllAppAccess,
  setCompanyNickname,
  setMemberProfile,
} from '@conexus/hub-api'
import type { QueryClient, QueryFunctionContext } from '@tanstack/react-query'
import { z } from 'zod'
import { authClient } from '../../lib/auth-client.ts'
import {
  INVITE_TOO_MANY,
  RECOVERY_TOO_MANY,
  SIGN_IN_TOO_MANY,
} from '../../platform/auth-failures.ts'
import { authData, HubFailure, hubMutation, hubQuery, hubQueryPrefix } from '../../platform/hub.ts'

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
/** A row of the invitation list, from either door: the library's has no revision (U4). */
export type ListedRow = Pick<ListedInvitation, 'id' | 'email' | 'role' | 'state' | 'expiresAt'> & {
  revision?: number
}

const LibraryInvitations = z.array(
  z.object({
    id: InvitationId,
    email: Email,
    role: Role,
    status: z.string(),
    expiresAt: z.coerce.date(),
  }),
)

/**
 * The company's open invitations through the library's own list, all of them and unpaged; one past
 * its date reads as expired.
 */
export function libraryInvitationsQuery(companyId: CompanyId) {
  return {
    queryKey: ['libraryInvitations', companyId],
    queryFn: async ({ signal }: QueryFunctionContext): Promise<ListedRow[]> => {
      const data = await authData(
        authClient.organization.listInvitations({
          query: { organizationId: companyId },
          fetchOptions: { signal },
        }),
      )
      const now = Date.now()
      return LibraryInvitations.parse(data ?? [])
        .filter((row) => row.status === 'pending')
        .map((row) => ({
          id: row.id,
          email: row.email,
          role: row.role,
          state: row.expiresAt.getTime() > now ? ('PENDING' as const) : ('EXPIRED' as const),
          expiresAt: row.expiresAt.toISOString(),
        }))
    },
  }
}
/** Every open invitation of the company, for what must not miss one. */
export const everyInvitationQuery = libraryInvitationsQuery

export function receivedInvitationQuery(invitationId: InvitationId) {
  return hubQuery(getInvitation, { params: { invitationId } })
}

export const inviteThroughLibrary = {
  mutationKey: ['inviteMember'],
  mutationFn: async (input: {
    companyId: CompanyId
    email: string
    role: string
    resend?: boolean
  }) => {
    const { companyId, ...rest } = input
    return authData(
      authClient.organization.inviteMember({ ...rest, organizationId: companyId }),
      INVITE_TOO_MANY,
    )
  },
}
export const cancelThroughLibrary = {
  mutationKey: ['cancelInvitation'],
  mutationFn: async (input: { invitationId: InvitationId }) =>
    authData(authClient.organization.cancelInvitation(input)),
}

export const chooseNickname = hubMutation(setCompanyNickname)
export const inviteToCompany = hubMutation(createInvitation)
export const cancelCompanyInvitation = hubMutation(cancelInvitation)
export const renewCompanyInvitation = hubMutation(renewInvitation)
export const createReceivedPassword = { ...hubMutation(createInvitationPassword), meta: KEEP_CACHE }
export const declineReceivedInvitation = hubMutation(declineInvitation)
export const acceptReceivedInvitation = hubMutation(acceptInvitation)
/** A company's invitation is the library's: the plugin takes the password and the refusal, the library the acceptance. */
export const createCompanyPassword = {
  mutationKey: ['invitationPassword'],
  meta: KEEP_CACHE,
  mutationFn: async (input: { invitationId: InvitationId; name: string; password: string }) => {
    await authData(authClient.invitation.password(input))
  },
}
export const declineCompanyInvitation = {
  mutationKey: ['invitationDecline'],
  mutationFn: async (input: { invitationId: InvitationId }) => {
    await authData(authClient.invitation.decline(input))
  },
}
export const acceptCompanyInvitation = {
  mutationKey: ['acceptInvitation'],
  mutationFn: async (input: { invitationId: InvitationId }) => {
    const data = await authData(authClient.organization.acceptInvitation(input))
    return data === null ? undefined : CompanyId.parse(data.invitation.organizationId)
  },
}

const LibraryRoles = z.array(
  z.object({
    role: Role,
    label: z.string(),
    permission: z.record(z.string(), z.array(z.string())),
  }),
)
const LibraryMembers = z.object({
  members: z.array(z.object({ id: z.string(), role: z.string() })),
})
const UNATTENDED = 'publishUnattendedWrite'

/** What a role's statements say it uses of each connector, by the connector's id. */
function connectorsOf(permission: Record<string, string[]>) {
  const prefix = connectorResource('')
  return RoleConnectors.parse(
    Object.fromEntries(
      Object.entries(permission)
        .filter(([resource]) => resource.startsWith(prefix))
        .map(([resource, operations]) => [resource.slice(prefix.length), operations]),
    ),
  )
}

/** The statements the library keeps for a role's connectors. */
function statementsOf(connectors: Record<string, readonly string[]>) {
  return Object.fromEntries(
    Object.entries(connectors).map(([id, operations]) => [connectorResource(id), [...operations]]),
  )
}

/**
 * The company's roles as its screens list them, from the library's own list of the rows and of the
 * people: the four fixed first (the owner and the administrator keep no row, and use all), then
 * the company's own by label. Only those who may manage roles read it.
 */
export function rolesQuery(companyId: CompanyId) {
  return {
    queryKey: ['roles', companyId] as const,
    queryFn: async ({ signal }: QueryFunctionContext): Promise<{ roles: RoleView[] }> => {
      const fetchOptions = { signal }
      const rows = LibraryRoles.parse(
        (await authData(
          authClient.organization.listRoles({ query: { organizationId: companyId }, fetchOptions }),
        )) ?? [],
      )
      const people = LibraryMembers.parse(
        await authData(
          authClient.organization.listMembers({
            query: { organizationId: companyId, limit: CAPACITY.members },
            fetchOptions,
          }),
        ),
      )
      const held = (role: string) => people.members.filter((one) => one.role === role).length
      const stored = new Map(rows.map((row) => [row.role, row]))
      const fixed = FIXED_ROLES.map((name): RoleView => {
        const role = fixedRole(name)
        const permission = stored.get(role)?.permission ?? {}
        const all = readsAll(name)
        return {
          role,
          label: ROLE_LABELS[name],
          kind: all ? 'ALL' : 'EDITABLE',
          connectors: all ? {} : connectorsOf(permission),
          unattended: all || permission.agent?.includes(UNATTENDED) === true,
          members: held(role),
        }
      })
      const own = rows
        .filter((row) => !FIXED_ROLES.some((name) => fixedRole(name) === row.role))
        .toSorted((a, b) => a.label.localeCompare(b.label) || a.role.localeCompare(b.role))
        .map(
          (row): RoleView => ({
            role: row.role,
            label: row.label,
            kind: 'CUSTOM',
            connectors: connectorsOf(row.permission),
            unattended: false,
            members: held(row.role),
          }),
        )
      return { roles: [...fixed, ...own] }
    },
  }
}

export const createCompanyRole = {
  mutationKey: ['createRole'],
  mutationFn: async (input: {
    companyId: CompanyId
    label: string
    connectors: Record<string, readonly string[]>
  }) =>
    authData(
      authClient.organization.createRole({
        organizationId: input.companyId,
        role: input.label,
        permission: statementsOf(input.connectors),
        additionalFields: { label: input.label },
      }),
    ),
}
export const changeCompanyRole = {
  mutationKey: ['updateRole'],
  mutationFn: async (input: {
    companyId: CompanyId
    role: Role
    connectors: Record<string, readonly string[]>
    unattended: boolean | undefined
  }) =>
    authData(
      authClient.organization.updateRole({
        organizationId: input.companyId,
        roleName: input.role,
        data: {
          permission: {
            ...statementsOf(input.connectors),
            ...(input.unattended === true ? { agent: [UNATTENDED] } : {}),
          },
        },
      }),
    ),
}
export const deleteCompanyRole = {
  mutationKey: ['deleteRole'],
  mutationFn: async (input: { companyId: CompanyId; role: Role }) =>
    authData(
      authClient.organization.deleteRole({
        organizationId: input.companyId,
        roleName: input.role,
      }),
    ),
}

/** The library's id of a person's membership, which its write endpoints take in place of the person. */
async function memberIdOf(companyId: CompanyId, personId: string): Promise<string> {
  const data = await authData(
    authClient.organization.listMembers({
      query: {
        organizationId: companyId,
        filterField: 'userId',
        filterOperator: 'eq',
        filterValue: personId,
        limit: 1,
      },
    }),
  )
  const found = LibraryMembers.parse(data).members[0]
  if (found === undefined) throw new HubFailure('NOT_FOUND', { outcomeUnknown: false })
  return found.id
}

/** The Central's door: it is no member, so the library's endpoints refuse it and the Hub's own routes serve it. */
export const removeByOperator = hubMutation(removeMember)
export const changeByOperator = hubMutation(changeMemberRole)

export const removePerson = {
  mutationKey: ['removeMember'],
  mutationFn: async (input: { companyId: CompanyId; personId: string }) =>
    authData(
      authClient.organization.removeMember({
        memberIdOrEmail: await memberIdOf(input.companyId, input.personId),
        organizationId: input.companyId,
      }),
    ),
}
export const leaveCompany = {
  mutationKey: ['leaveCompany'],
  mutationFn: async (input: { companyId: CompanyId }) =>
    authData(authClient.organization.leave({ organizationId: input.companyId })),
}
export const changePersonRole = {
  mutationKey: ['changeMemberRole'],
  mutationFn: async (input: { companyId: CompanyId; personId: string; role: Role }) =>
    authData(
      authClient.organization.updateMemberRole({
        memberId: await memberIdOf(input.companyId, input.personId),
        role: input.role,
        organizationId: input.companyId,
      }),
    ),
}
export const writeMemberProfile = hubMutation(setMemberProfile)

/** What the cache holds of a company the person has left: its page, its people and its invitations. */
export function forgetCompany(queryClient: QueryClient, companyId: CompanyId): void {
  for (const read of [getCompany, listMembers, listInvitations]) {
    queryClient.removeQueries({ queryKey: hubQueryPrefix(read, { companyId }) })
  }
  queryClient.removeQueries({ queryKey: ['libraryInvitations', companyId] })
  queryClient.removeQueries({ queryKey: ['roles', companyId] })
}
