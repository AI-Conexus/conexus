import { z } from 'zod'
import { AppVersionId } from './apps.ts'
import { CompanyId, InvitationId, Next, Page } from './companies.ts'
import { ConnectionId, ConnectorId } from './connectors.ts'
import { ConnectionAccess, GrantTo, LakeAccess } from './data-grants.ts'
import { PersonId } from './identity.ts'
import { ProjectId } from './library-ids.ts'
import { defineOperation } from './operation.ts'
import { Role } from './roles.ts'
import { TeamId } from './teams.ts'

/** What the administration record says happened, the one owner of the list (C26). */
export const ADMIN_ENTRY_KINDS = [
  'MEMBER_ROLE_CHANGED',
  'MEMBER_REMOVED',
  'MEMBER_LEFT',
  'INVITATION_CREATED',
  'INVITATION_CANCELED',
  'INVITATION_RENEWED',
  'INVITATION_ACCEPTED',
  'APP_ACCESS_CHANGED',
  'APP_ACCESS_REVOKED',
  'CONNECTION_LINKED',
  'CONNECTION_REMOVED',
  'PROJECT_CONNECTION_GRANTED',
  'PROJECT_CONNECTION_REVOKED',
  'PUBLISH_REQUEST_DECIDED',
  'APP_VERSION_PUBLISHED',
  'TEAM_CREATED',
  'TEAM_RENAMED',
  'TEAM_REMOVED',
  'TEAM_MEMBER_ADDED',
  'TEAM_MEMBER_REMOVED',
  'DATA_GRANT_SET',
  'APP_REASSIGNED',
  'APP_PUBLISHER_LEFT',
] as const

/** How the one who acted entered: a member, the installation's operator, or the person on themself. */
export const ADMIN_ACTOR_KINDS = ['MEMBER', 'OPERATOR', 'SELF'] as const

export const AdminEntryId = z.uuid().brand('AdminEntryId')
export type AdminEntryId = z.infer<typeof AdminEntryId>

// The person acted on has their own column; every other field is the line's `detail`.
const subject = { subjectPersonId: PersonId }
const invitation = { invitationId: InvitationId }
const connection = { connectionId: ConnectionId, connector: ConnectorId }
const grant = { projectId: ProjectId, connectionId: ConnectionId }

function of<K extends (typeof ADMIN_ENTRY_KINDS)[number], S extends z.ZodRawShape>(
  kind: K,
  shape: S,
) {
  return z.object({ kind: z.literal(kind), ...shape })
}

/** One act: ids, roles and numbers only, never a person's name or address (S41). */
export const AdminEntry = z.discriminatedUnion('kind', [
  of('MEMBER_ROLE_CHANGED', { ...subject, role: Role }),
  of('MEMBER_REMOVED', subject),
  of('MEMBER_LEFT', subject),
  of('INVITATION_CREATED', { ...invitation, role: Role, teamIds: z.array(TeamId).optional() }),
  of('INVITATION_RENEWED', { ...invitation, role: Role }),
  of('INVITATION_CANCELED', invitation),
  of('INVITATION_ACCEPTED', invitation),
  of('APP_ACCESS_CHANGED', { ...subject, projectId: ProjectId, access: z.string().nullable() }),
  of('APP_ACCESS_REVOKED', { ...subject, projectId: ProjectId }),
  of('CONNECTION_LINKED', connection),
  of('CONNECTION_REMOVED', connection),
  of('PROJECT_CONNECTION_GRANTED', grant),
  of('PROJECT_CONNECTION_REVOKED', grant),
  of('PUBLISH_REQUEST_DECIDED', {
    ...subject,
    projectId: ProjectId,
    number: z.int().positive(),
    decision: z.enum(['APPROVED', 'DECLINED']),
  }),
  of('APP_VERSION_PUBLISHED', { projectId: ProjectId, versionId: AppVersionId }),
  of('TEAM_CREATED', { teamId: TeamId, name: z.string() }),
  of('TEAM_RENAMED', { teamId: TeamId, name: z.string() }),
  of('TEAM_REMOVED', { teamId: TeamId }),
  of('TEAM_MEMBER_ADDED', { ...subject, teamId: TeamId }),
  of('TEAM_MEMBER_REMOVED', { ...subject, teamId: TeamId }),
  of('DATA_GRANT_SET', {
    subjectPersonId: PersonId.optional(),
    to: GrantTo,
    on: z.discriminatedUnion('kind', [
      z.object({
        kind: z.literal('CONNECTION'),
        connectionId: ConnectionId,
        access: ConnectionAccess,
        previous: ConnectionAccess,
      }),
      z.object({ kind: z.literal('LAKE'), access: LakeAccess, previous: LakeAccess }),
    ]),
  }),
  // Who answers for a published app now, the subject, and who did before, null when nobody did.
  of('APP_REASSIGNED', { ...subject, projectId: ProjectId, from: PersonId.nullable() }),
  // Who published these apps left the company: they read nothing until someone answers.
  of('APP_PUBLISHER_LEFT', { ...subject, projectIds: z.array(ProjectId).min(1) }),
])
export type AdminEntry = z.infer<typeof AdminEntry>

// A name is read from the company's members: one who left, or the operator, has none.
const Named = z.object({ personId: PersonId, name: z.string().nullable() })

export const AdminEntryView = z.object({
  id: AdminEntryId,
  at: z.iso.datetime({ offset: true }),
  actor: Named.extend({ kind: z.enum(ADMIN_ACTOR_KINDS) }),
  subject: Named.nullable(),
  /** None when the stored line no longer fits its kind: a record of an older shape. */
  entry: AdminEntry.nullable(),
})
export type AdminEntryView = z.infer<typeof AdminEntryView>

export const listAdminEntries = defineOperation({
  id: 'listAdminEntries',
  summary: 'Lists the acts of administration, newest first, a page at a time, for the owner.',
  method: 'GET',
  path: '/api/companies/{companyId}/admin-entries',
  bodyLimit: 1024,
  input: { params: z.object({ companyId: CompanyId }), query: Page },
  success: { status: 200, body: z.object({ entries: z.array(AdminEntryView), next: Next }) },
  failures: ['NOT_FOUND', 'SESSION_REQUIRED', 'DATABASE_UNAVAILABLE'],
})
