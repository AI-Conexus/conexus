import { z } from 'zod'
import { LIBRARY_ID } from '../core/library-ids.ts'
import { defineOperation } from '../core/operation.ts'
import { edit } from '../core/write.ts'
import { AppEntry, CompanyNickname } from './address.ts'
import { Email, Password, PersonId } from './identity.ts'
import { Member } from './members.ts'
import { CompanyMay, Role } from './roles.ts'

export const CompanyId = z.string().regex(LIBRARY_ID).brand('CompanyId')
export type CompanyId = z.infer<typeof CompanyId>

export const InvitationId = z.string().regex(LIBRARY_ID).brand('InvitationId')
export type InvitationId = z.infer<typeof InvitationId>

export const Company = z.object({ id: CompanyId, name: z.string().min(1) })
export type Company = z.infer<typeof Company>

/**
 * The company as its own pages read it: the nickname in its apps' addresses, `null` until its owner
 * chooses it, and the apps' domain, so a form shows an address before the Hub stores it.
 */
export const CompanyDetail = Company.extend({
  nickname: CompanyNickname.nullable(),
  appsDomain: z.string().min(1),
})
export type CompanyDetail = z.infer<typeof CompanyDetail>

export const Membership = z.object({ company: Company, role: Role })
export type Membership = z.infer<typeof Membership>

export const PendingInvitation = z.object({
  state: z.literal('PENDING'),
  id: InvitationId,
  email: Email,
  role: Role,
  expiresAt: z.iso.datetime(),
  revision: z.number().int().nonnegative(),
})
export type PendingInvitation = z.infer<typeof PendingInvitation>

const InvitationState = z.enum(['PENDING', 'EXPIRED', 'ACCEPTED', 'DECLINED', 'CANCELED'])

/** A row of "Convites pendentes": whether it still opens is the Hub's clock, not the browser's. */
export const ListedInvitation = PendingInvitation.extend({
  state: InvitationState.extract(['PENDING', 'EXPIRED']),
})
export type ListedInvitation = z.infer<typeof ListedInvitation>

/** An open invitation into the company with `role`; an app's is `AppInvitationView` (Projects). */
const OpenInvitation = z.object({
  company: Company,
  role: Role,
  inviterName: z.string().min(1),
  /** The company has no member yet: Conexus invites its first owner (step 4.2). */
  firstOwner: z.boolean(),
  expiresAt: z.iso.datetime(),
})
export const InvitationView = z.discriminatedUnion('kind', [
  OpenInvitation.extend({ kind: z.literal('NEW'), email: Email }),
  OpenInvitation.extend({ kind: z.literal('HAS_PASSWORD'), email: Email }),
  OpenInvitation.extend({ kind: z.literal('INVITED') }),
  z.object({ kind: z.literal('OTHER'), signedInAs: Email }),
  z.object({ kind: z.literal('CLOSED'), state: InvitationState.exclude(['PENDING']) }),
  z.object({ kind: z.literal('JOINED'), company: Company }),
])
export type InvitationView = z.infer<typeof InvitationView>

const AppOpenInvitation = z.object({
  company: Company,
  app: z.object({ projectName: z.string().min(1) }),
  inviterName: z.string().min(1),
  expiresAt: z.iso.datetime(),
  revision: z.number().int().nonnegative(),
})

/** What the link of an invitation to an app shows its reader, who need not be signed in. */
export const AppInvitationView = z.discriminatedUnion('kind', [
  AppOpenInvitation.extend({ kind: z.literal('NEW'), email: Email }),
  AppOpenInvitation.extend({ kind: z.literal('HAS_PASSWORD'), email: Email }),
  AppOpenInvitation.extend({ kind: z.literal('INVITED') }),
  z.object({ kind: z.literal('OTHER'), signedInAs: Email }),
  z.object({ kind: z.literal('CLOSED'), state: InvitationState.exclude(['PENDING']) }),
  z.object({ kind: z.literal('JOINED'), company: Company, app: AppEntry }),
])
export type AppInvitationView = z.infer<typeof AppInvitationView>

/** Where the next page starts, opaque to the client (code C44); only the Hub reads it. */
const PageToken = z.string().regex(/^[A-Za-z0-9_-]{1,64}$/)

/** A page of a list ends, or names the page that follows (code C41: never null). */
export const Next = z.discriminatedUnion('kind', [
  z.object({ kind: z.literal('END') }),
  z.object({ kind: z.literal('MORE'), page: PageToken }),
])
export type Next = z.infer<typeof Next>

/** Every list answers this many rows at most. */
export const PAGE_SIZE = 50

/** The longest company name, in characters. */
export const COMPANY_NAME_MAX_LENGTH = 100
export const CompanyName = z.string().trim().min(1).max(COMPANY_NAME_MAX_LENGTH)
export const PersonName = z.string().trim().min(1).max(100)
export const Page = z.object({ page: PageToken.optional() })
export const InCompany = z.object({ companyId: CompanyId })
const OfInvitation = z.object({ invitationId: InvitationId })

export const listCompanies = defineOperation({
  id: 'listCompanies',
  summary: 'Lists the companies the person can open.',
  method: 'GET',
  path: '/api/companies',
  bodyLimit: 1024,
  input: { query: Page },
  success: {
    status: 200,
    body: z.object({ companies: z.array(Membership), mayOperate: z.boolean(), next: Next }),
  },
  failures: ['SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const CompanyRead = z.object({
  company: CompanyDetail,
  role: Role,
  mayInviteAs: z.array(Role),
  may: CompanyMay,
})

export const getCompany = defineOperation({
  id: 'getCompany',
  summary:
    'Reads a company the person belongs to, the role, the roles it may invite as and what it may do.',
  method: 'GET',
  path: '/api/companies/{companyId}',
  bodyLimit: 1024,
  input: { params: InCompany },
  success: { status: 200, body: CompanyRead },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const listMembers = defineOperation({
  id: 'listMembers',
  summary: 'Lists the people of a company the person belongs to.',
  method: 'GET',
  path: '/api/companies/{companyId}/members',
  bodyLimit: 1024,
  input: { params: InCompany, query: Page },
  success: { status: 200, body: z.object({ members: z.array(Member), next: Next }) },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const OfMember = InCompany.extend({ personId: PersonId })

const MEMBER_READ_FAILURES = ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'] as const

export const removeMember = defineOperation({
  id: 'removeMember',
  summary: 'Removes a person from a company, or the person from theirs when it is their own.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/members/{personId}',
  write: { kind: 'command' },
  bodyLimit: 1024,
  input: { params: OfMember },
  success: { status: 204 },
  failures: [...MEMBER_READ_FAILURES, 'LAST_OWNER', 'PERSON_REMOVAL_PENDING'],
})

export const changeMemberRole = defineOperation({
  id: 'changeMemberRole',
  summary:
    'Changes the role of a person of a company from the role the author saw, for who may change roles or the Operations Central.',
  method: 'PUT',
  path: '/api/companies/{companyId}/members/{personId}',
  bodyLimit: 1024,
  ...edit(z.object({ role: Role }), { params: OfMember }),
  success: { status: 200, body: z.object({ member: Member }) },
  failures: [...MEMBER_READ_FAILURES, 'LAST_OWNER'],
})

export const listInvitations = defineOperation({
  id: 'listInvitations',
  summary:
    'Lists the pending invitations of a client company, live or expired, for the Operations Central.',
  method: 'GET',
  path: '/api/companies/{companyId}/invitations',
  bodyLimit: 1024,
  input: { params: InCompany, query: Page },
  success: {
    status: 200,
    body: z.object({ invitations: z.array(ListedInvitation), next: Next }),
  },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})

export const createInvitation = defineOperation({
  id: 'createInvitation',
  summary:
    'Invites an e-mail as a client’s owner and sends the invitation, for the Operations Central; a member invites through the library.',
  method: 'POST',
  path: '/api/companies/{companyId}/invitations',
  write: { kind: 'command', outside: 'The invitation is written before the e-mail is sent.' },
  bodyLimit: 4096,
  input: {
    params: InCompany,
    body: z.object({
      email: Email,
      role: Role,
      replaces: z.object({ id: InvitationId, revision: z.number().int().nonnegative() }).optional(),
    }),
  },
  attemptKey: true,
  success: { status: 201, body: z.object({ invitation: PendingInvitation }) },
  failures: [
    'NOT_FOUND',
    'INVITATION_ROLE_REFUSED',
    'INVITATION_STALE',
    'INVITATION_CLOSED',
    'OWNER_INVITATION_OPEN',
    'CLIENT_OWNER_IS_OPERATOR',
    'IDEMPOTENCY_CONFLICT',
    'MAIL_BOUNCED',
    'MAIL_UNAVAILABLE',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})

export const getInvitation = defineOperation({
  id: 'getInvitation',
  summary:
    'Reads the invitation, to the company or to an app, admitted by its secret link and the optional session.',
  session: 'optional',
  method: 'GET',
  path: '/api/invitations/{invitationId}',
  bodyLimit: 1024,
  input: { params: OfInvitation },
  // The app's view first: the company's would strip `app` from a JOINED one.
  success: {
    status: 200,
    body: z.object({ invitation: z.union([AppInvitationView, InvitationView]) }),
  },
  failures: ['NOT_FOUND', 'DATABASE_UNAVAILABLE'],
})

/** The revision a write was read at (code C38). */
export const Revision = z.object({ revision: z.number().int().nonnegative() })

const CompanyInvitation = InCompany.extend({ invitationId: InvitationId })

export const cancelInvitation = defineOperation({
  id: 'cancelInvitation',
  summary: 'Cancels an open invitation of a client’s owner, for the Operations Central.',
  method: 'DELETE',
  path: '/api/companies/{companyId}/invitations/{invitationId}',
  bodyLimit: 1024,
  input: { params: CompanyInvitation, body: Revision },
  success: { status: 204 },
  failures: [
    'NOT_FOUND',
    'SESSION_REQUIRED',
    'INVITATION_STALE',
    'INVITATION_CLOSED',
    'DATABASE_UNAVAILABLE',
  ],
})

export const renewInvitation = defineOperation({
  id: 'renewInvitation',
  summary:
    'Renews a live owner invitation without changing its link and sends it again, for the Operations Central.',
  method: 'PUT',
  path: '/api/companies/{companyId}/invitations/{invitationId}',
  bodyLimit: 1024,
  input: { params: CompanyInvitation, body: Revision },
  success: { status: 200, body: z.object({ invitation: PendingInvitation }) },
  failures: [
    'NOT_FOUND',
    'SESSION_REQUIRED',
    'INVITATION_STALE',
    'INVITATION_CLOSED',
    'MAIL_BOUNCED',
    'MAIL_UNAVAILABLE',
    'DATABASE_UNAVAILABLE',
  ],
})

export const createInvitationPassword = defineOperation({
  id: 'createInvitationPassword',
  summary:
    'Creates the password and session of a person invited to an app, without accepting the invitation.',
  session: 'optional',
  clientAddress: true,
  method: 'PUT',
  path: '/api/invitations/{invitationId}/password',
  bodyLimit: 4096,
  input: { params: OfInvitation, body: Revision.extend({ name: PersonName, password: Password }) },
  success: { status: 204 },
  failures: [
    'NOT_FOUND',
    'INVITATION_PASSWORD_EXISTS',
    'INVITATION_STALE',
    'INVITATION_CLOSED',
    'PASSWORD_COMPROMISED',
    'SIGN_IN_ATTEMPTS_EXCEEDED',
    'DATABASE_UNAVAILABLE',
  ],
})

export const declineInvitation = defineOperation({
  id: 'declineInvitation',
  summary: 'Declines an invitation to an app by its link without requiring an account.',
  session: 'optional',
  clientAddress: true,
  method: 'PUT',
  path: '/api/invitations/{invitationId}/declination',
  bodyLimit: 1024,
  input: { params: OfInvitation, body: Revision },
  success: { status: 204 },
  failures: [
    'NOT_FOUND',
    'INVITATION_STALE',
    'INVITATION_CLOSED',
    'SIGN_IN_ATTEMPTS_EXCEEDED',
    'DATABASE_UNAVAILABLE',
  ],
})

export const acceptInvitation = defineOperation({
  id: 'acceptInvitation',
  summary: 'Accepts an invitation to an app sent to the signed-in person’s e-mail.',
  method: 'PUT',
  path: '/api/invitations/{invitationId}/acceptance',
  bodyLimit: 1024,
  input: { params: OfInvitation, body: Revision },
  success: { status: 200, body: z.object({ company: Company, app: AppEntry.optional() }) },
  failures: [
    'NOT_FOUND',
    'INVITATION_CLOSED',
    'INVITATION_STALE',
    'SESSION_REQUIRED',
    'DATABASE_UNAVAILABLE',
  ],
})
