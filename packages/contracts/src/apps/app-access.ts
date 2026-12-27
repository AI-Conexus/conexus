import { RoleName } from '@conexus/app-contract'
import { z } from 'zod'
import { ProjectId } from '../core/library-ids.ts'
import { defineOperation } from '../core/operation.ts'
import { edit } from '../core/write.ts'
import { AppEntry, ProjectAddressName } from '../identity/address.ts'
import { CompanyId, InvitationId, Next, Page } from '../identity/companies.ts'
import { Email, PersonId } from '../identity/identity.ts'

/**
 * A person on the app's list, a member or not, with the role given; `roleDeclared` is false when the
 * published version does not declare it, or declares roles and the row has none. `everyRole` is of a
 * member who used the app before the list, holding every role until one is chosen.
 */
export const AppAccessRow = z.object({
  personId: PersonId,
  name: z.string().min(1),
  email: Email,
  role: RoleName.nullable(),
  everyRole: z.boolean(),
  roleDeclared: z.boolean(),
  grantedAt: z.iso.datetime(),
})
export type AppAccessRow = z.infer<typeof AppAccessRow>

/** An app's open invitation: the address and the role it gives, `null` in an app without roles. */
export const AppAccessInvitation = z.object({
  id: InvitationId,
  email: Email,
  role: RoleName.nullable(),
  expiresAt: z.iso.datetime(),
})
export type AppAccessInvitation = z.infer<typeof AppAccessInvitation>

const AppRole = z.object({ name: RoleName, label: z.string() })

/**
 * Who is on a Projeto's app list and the open invitations. `roles` are the published version's, none
 * before the first Publicar; `mayAddMembers` are the company's members not on the list.
 */
export const AppAccessList = z.object({
  roles: z.array(AppRole),
  published: z.boolean(),
  mayAddMembers: z.array(z.object({ personId: PersonId, name: z.string(), email: Email })),
  people: z.array(AppAccessRow),
  invitations: z.array(AppAccessInvitation),
})
export type AppAccessList = z.infer<typeof AppAccessList>

/** A person from outside the company, with each of its apps they use. */
export const CompanyAppPerson = z.object({
  personId: PersonId,
  name: z.string().min(1),
  email: Email,
  apps: z.array(
    z.object({
      projectId: ProjectId,
      projectName: z.string().min(1),
      /** The Projeto's address name (#2136), its page's address; null for one made with no app address. */
      projectAddressName: ProjectAddressName.nullable(),
      role: RoleName.nullable(),
      // Null with a role: the published version no longer declares it.
      roleLabel: z.string().nullable(),
    }),
  ),
})
export type CompanyAppPerson = z.infer<typeof CompanyAppPerson>

const InCompany = z.object({ companyId: CompanyId })
const OfProject = InCompany.extend({ projectId: ProjectId })
const OfPerson = OfProject.extend({ personId: PersonId })

export const listAppAccess = defineOperation({
  id: 'listAppAccess',
  summary: 'Lists who is on a Projeto’s app list, for who is in the Projeto.',
  method: 'GET',
  path: '/api/companies/{companyId}/projects/{projectId}/access',
  bodyLimit: 1024,
  input: { params: OfProject },
  success: { status: 200, body: AppAccessList },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const inviteToApp = defineOperation({
  id: 'inviteToApp',
  summary:
    'Invites an e-mail from outside the company to use a Projeto’s app with a role, and sends the invitation.',
  method: 'POST',
  path: '/api/companies/{companyId}/projects/{projectId}/access/invitations',
  write: { kind: 'command', outside: 'The invitation is written before the e-mail is sent.' },
  bodyLimit: 4096,
  input: { params: OfProject, body: z.object({ email: Email, role: RoleName.nullable() }) },
  attemptKey: true,
  success: { status: 201, body: z.object({ invitation: AppAccessInvitation }) },
  failures: [
    'NOT_FOUND',
    'APP_NOT_PUBLISHED',
    'APP_ACCESS_MEMBER',
    'APP_ACCESS_EXISTS',
    'APP_ROLE_UNKNOWN',
    'INVITATION_CLOSED',
    'INVITATIONS_FULL',
    'IDEMPOTENCY_CONFLICT',
    'INVITATIONS_EXCEEDED',
    'MAIL_BOUNCED',
    'MAIL_UNAVAILABLE',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})

/**
 * A person's place on the app's list: `null` when they are not on it. The list is left by
 * `revokeAppAccess`, so a write never wants `null`, and `everyRole` is only ever read.
 */
const AppAccessState = z.object({
  access: z.object({ role: RoleName.nullable(), everyRole: z.boolean() }).nullable(),
})

export const changeAppAccess = defineOperation({
  id: 'changeAppAccess',
  summary:
    'Puts a member on a Projeto’s app list with a role, or changes the role of a person on it, from what the author saw.',
  method: 'PUT',
  path: '/api/companies/{companyId}/projects/{projectId}/access/{personId}',
  bodyLimit: 1024,
  ...edit(AppAccessState, { params: OfPerson }),
  success: { status: 200, body: z.object({ person: AppAccessRow }) },
  failures: [
    'NOT_FOUND',
    'APP_NOT_PUBLISHED',
    'APP_ROLE_UNKNOWN',
    'REQUEST_MALFORMED',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})

export const revokeAppAccess = defineOperation({
  id: 'revokeAppAccess',
  summary:
    'Takes a person’s access to a Projeto’s app, with their open invitation to it and their sessions in it.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/projects/{projectId}/access/{personId}',
  write: { kind: 'command' },
  bodyLimit: 1024,
  input: { params: OfPerson },
  success: { status: 204 },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const cancelAppInvitation = defineOperation({
  id: 'cancelAppInvitation',
  summary: 'Cancels an open invitation to a Projeto’s app.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/projects/{projectId}/access/invitations/{invitationId}',
  write: { kind: 'command' },
  bodyLimit: 1024,
  input: { params: OfProject.extend({ invitationId: InvitationId }) },
  success: { status: 204 },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const listCompanyAppAccess = defineOperation({
  id: 'listCompanyAppAccess',
  summary:
    'Lists the people from outside the company who use its apps, for an owner or an administrator.',
  method: 'GET',
  path: '/api/companies/{companyId}/app-access',
  bodyLimit: 1024,
  input: { params: InCompany, query: Page },
  success: {
    status: 200,
    body: z.object({ people: z.array(CompanyAppPerson), next: Next }),
  },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const revokeAllAppAccess = defineOperation({
  id: 'revokeAllAppAccess',
  summary:
    'Takes a person’s access to every app of the company, with their open invitations and sessions.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/app-access/{personId}',
  write: { kind: 'command' },
  bodyLimit: 1024,
  input: { params: InCompany.extend({ personId: PersonId }) },
  success: { status: 204 },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

/** An app of the company on whose list the caller is, with the address it opens at. */
export const CompanyApp = z.object({
  projectId: ProjectId,
  projectName: z.string().min(1),
  address: z.string().min(1),
})
export type CompanyApp = z.infer<typeof CompanyApp>

export const listCompanyApps = defineOperation({
  id: 'listCompanyApps',
  summary: 'Lists the apps of the company on whose list the caller is.',
  method: 'GET',
  path: '/api/companies/{companyId}/apps',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: { status: 200, body: z.object({ apps: z.array(CompanyApp) }) },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const listMyApps = defineOperation({
  id: 'listMyApps',
  summary: 'Lists the apps the person uses without being a member of their company.',
  method: 'GET',
  path: '/api/apps',
  bodyLimit: 1024,
  input: {},
  success: { status: 200, body: z.object({ apps: z.array(AppEntry) }) },
  failures: ['SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
