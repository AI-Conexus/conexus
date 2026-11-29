import type { CompanyId, RoleView } from '@conexus/hub-api'
import {
  CAPACITY,
  connectorResource,
  FIXED_ROLES,
  fixedRole,
  ROLE_LABELS,
  Role,
  RoleConnectors,
  readsAll,
} from '@conexus/hub-api'
import type { QueryFunctionContext } from '@tanstack/react-query'
import { z } from 'zod'
import { authClient } from '../../platform/auth-client.ts'
import { authData } from '../../platform/hub.ts'
import { LibraryMembers } from './queries.ts'

const LibraryRoles = z.array(
  z.object({
    role: Role,
    label: z.string(),
    permission: z.record(z.string(), z.array(z.string())),
  }),
)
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
      function held(role: string) {
        return people.members.filter((one) => one.role === role).length
      }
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
