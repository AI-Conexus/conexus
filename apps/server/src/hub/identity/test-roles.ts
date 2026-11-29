import assert from 'node:assert/strict'
import type { TestContext } from 'node:test'
import type { GenericEndpointContext } from '@better-auth/core'
import { CompanyId, PersonId } from '@conexus/hub-api'
import { hasPermission } from 'better-auth/plugins'
import type { TestDatabase } from '../../platform/test-database.ts'
import { silent, testConfig } from '../../platform/test-database.ts'
import { libraryCommandOn, organizationAdapter } from './auth.ts'
import { organizationWith } from './organization.ts'
import { createAuth } from './public.ts'
import type { Person } from './test-hub.ts'
import { ANA_OWNER, BRUNO, CARLA, hubWithMail, personOn, TEST_ROLES } from './test-hub.ts'
import { NO_APPS, NO_MAIL, NO_PERSON, NO_RELEASE, SANKHYA_READS } from './test-kit.ts'
import {
  CREATE_ROLE,
  DELETE_ROLE,
  LIST_ROLES,
  libraryCall,
  memberOn,
  plantCompany,
  UPDATE_ROLE,
} from './test-library.ts'

export const OPERATOR = { name: 'Central Conexus', email: 'central@example.test', role: 'admin' }
export const ATENDENTE = { label: 'Atendente', connectors: { sankhya: ['pedidos'] } }
export const UNATTENDED = 'publishUnattendedWrite'
export const FINANCEIRO = ['contasAReceber', 'contasAPagar']

export async function world(t: TestContext) {
  const hub = await hubWithMail(t)
  const ana = await personOn(hub, ANA_OWNER)
  const companyId = await plantCompany(hub.test, ana.id)
  const admin = await memberOn(hub, companyId, CARLA, 'admin')
  const developer = await memberOn(
    hub,
    companyId,
    { name: 'Dora Reis', email: 'dora@example.test' },
    'developer',
  )
  const bruno = await memberOn(hub, companyId, BRUNO, 'member')
  const base = `/api/companies/${companyId}`
  return { hub, ana, admin, developer, bruno, companyId, base }
}
export type World = Awaited<ReturnType<typeof world>>

/** The statements of a role's connectors as the library keeps them: the resource is the kit's, `connector_` and the id. */
export function statementsOf(connectors: Record<string, readonly string[]>) {
  return Object.fromEntries(
    Object.entries(connectors).map(([id, operations]) => [`connector_${id}`, [...operations]]),
  )
}

/** A role as the library lists it. */
export type RoleRow = { role: string; label: string; permission: Record<string, string[]> }

export async function roles(w: World, person: Person = w.ana): Promise<RoleRow[]> {
  const response = await libraryCall(w.hub, person, {
    method: 'GET',
    url: `${LIST_ROLES}?organizationId=${w.companyId}`,
  })
  assert.equal(response.statusCode, 200, response.body)
  return Object.values(response.json()).map((row) => {
    const one = Object(row)
    return { role: one.role, label: one.label, permission: one.permission }
  })
}

export function roleOf(list: RoleRow[], name: string) {
  const found = list.find((one) => one.role === name)
  assert.ok(found, name)
  return found
}

/** What the web sends to create a role: the label, which the Hub's hook turns into the name, and the connectors' statements. */
export function createRole(
  w: World,
  person: Person,
  input: { label: string; connectors: Record<string, readonly string[]> },
  more: Record<string, unknown> = {},
) {
  return libraryCall(w.hub, person, {
    method: 'POST',
    url: CREATE_ROLE,
    body: {
      organizationId: w.companyId,
      role: input.label,
      permission: { ...statementsOf(input.connectors), ...more },
      additionalFields: { label: input.label },
    },
  })
}

export function updateRole(
  w: World,
  person: Person,
  roleName: string,
  permission: Record<string, string[]>,
  more: Record<string, unknown> = {},
) {
  return libraryCall(w.hub, person, {
    method: 'POST',
    url: UPDATE_ROLE,
    body: { organizationId: w.companyId, roleName, data: { permission, ...more } },
  })
}

export function deleteRole(w: World, person: Person, roleName: string) {
  return libraryCall(w.hub, person, {
    method: 'POST',
    url: DELETE_ROLE,
    body: { organizationId: w.companyId, roleName },
  })
}

/** What the test kit offers, written out so a change of the kit's code moves nothing here (T6). */
export const everyRead = {
  sankhya: [...SANKHYA_READS],
  'mercado-livre': ['anuncios', 'pedidos', 'perguntas', 'envio', 'notaFiscalDoPedido'],
  hubspot: ['contatos', 'empresas', 'negocios'],
}
export const everyOperation = {
  sankhya: [...everyRead.sankhya, 'lancarPedido'],
  'mercado-livre': everyRead['mercado-livre'],
  hubspot: [...everyRead.hubspot, 'notaNoContato'],
}

/** Asks the library whether the company's `member` role holds the statements, as the Hub's adapter reads its rows. */
export async function memberMay(database: TestDatabase, companyId: string, ownerId: string) {
  const auth = createAuth({
    roles: TEST_ROLES,
    database: database.database,
    config: testConfig(database.runtimeUrl),
    log: silent,
    sendMail: NO_MAIL,
    apps: NO_APPS,
    releaseConversations: NO_RELEASE,
    createPerson: () => NO_PERSON,
  })
  const command = libraryCommandOn(auth, database.database)
  const context = await auth.$context
  const scope = {
    kind: 'COMPANY',
    companyId: CompanyId.parse(companyId),
    personId: PersonId.parse(ownerId),
  } as const
  // biome-ignore lint/nursery/noUnsafeTypeAssertion: the library types its context as an endpoint's, and the permission check reads only `context`
  const endpoint = { context } as GenericEndpointContext
  return (permissions: Record<string, string[]>) =>
    command(scope, () =>
      hasPermission(
        {
          options: organizationWith(TEST_ROLES),
          organizationId: companyId,
          role: 'member',
          permissions,
        },
        endpoint,
      ),
    )
}

/** Makes the member an administrator through the plugin's own adapter, which answers the row with its extra fields. */
export async function promoteThroughPlugin(w: World, personId: string) {
  const auth = createAuth({
    roles: TEST_ROLES,
    database: w.hub.test.database,
    config: testConfig(w.hub.test.runtimeUrl),
    log: silent,
    sendMail: NO_MAIL,
    apps: NO_APPS,
    releaseConversations: NO_RELEASE,
    createPerson: () => NO_PERSON,
  })
  const scope = {
    kind: 'COMPANY',
    companyId: CompanyId.parse(w.companyId),
    personId: PersonId.parse(w.ana.id),
  } as const
  return await libraryCommandOn(auth, w.hub.test.database)(scope, async () => {
    const adapter = await organizationAdapter(auth)
    const found = await adapter.findMemberByOrgId({ userId: personId, organizationId: w.companyId })
    return await adapter.updateMember(String(found?.id), 'admin')
  })
}

/** What a person who may do nothing of the company's actions reads of `may`. */
export const NO_MAY = {
  manageAgents: false,
  manageAutomations: false,
  manageCopies: false,
  manageNetwork: false,
  openAllNetwork: false,
  openConversationNetwork: false,
  proposeTreatment: false,
  approveTreatment: false,
  manageRoles: false,
  readDataReads: false,
  viewAppData: false,
  publishUnattendedWrite: false,
}
