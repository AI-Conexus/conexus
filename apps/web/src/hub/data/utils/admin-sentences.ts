import type {
  AdminEntryView,
  ConnectionAccess,
  ConnectionId,
  GrantTo,
  ProjectId,
  TeamId,
} from '@conexus/hub-api'
import { i18n } from '../../../platform/i18n.ts'
import { roleLabel } from '../../../platform/role-label.ts'

/** The names the sentences read from their owners; one gone has none. */
export type AdminNames = Readonly<{
  project: (id: ProjectId) => string | undefined
  connection: (id: ConnectionId) => string | undefined
  connector: (id: string) => string | undefined
  team: (id: TeamId) => string | undefined
}>

const ACCESS_WORDS = {
  NONE: 'data:admin.access.none',
  READ: 'data:admin.access.read',
  WRITE: 'data:admin.access.write',
  TOOLS: 'data:admin.access.tools',
} as const satisfies Record<ConnectionAccess['kind'], string>

/** Who did it: a member's name, or Conexus for the installation's operator. */
export function actorOf({ actor }: AdminEntryView): string {
  if (actor.kind === 'OPERATOR') return i18n.t('data:admin.operator')
  return actor.name ?? i18n.t('data:admin.personWhoLeft')
}

type Entry = NonNullable<AdminEntryView['entry']>
type PeopleKind =
  | 'MEMBER_ROLE_CHANGED'
  | 'MEMBER_REMOVED'
  | 'MEMBER_LEFT'
  | 'INVITATION_CREATED'
  | 'INVITATION_RENEWED'
  | 'INVITATION_CANCELED'
  | 'INVITATION_ACCEPTED'
  | 'TEAM_CREATED'
  | 'TEAM_RENAMED'
  | 'TEAM_REMOVED'
  | 'TEAM_MEMBER_ADDED'
  | 'TEAM_MEMBER_REMOVED'

/** The words a sentence names things by: the person the line is about, and each thing by its name. */
type Words = Readonly<{
  person: string
  project: (id: ProjectId) => string
  connection: (id: ConnectionId) => string
  connector: (id: string) => string
  group: (id: TeamId) => string
  target: (to: GrantTo) => string
}>

function wordsOf(line: AdminEntryView, names: AdminNames): Words {
  const person = line.subject?.name ?? i18n.t('data:admin.aPersonWhoLeft')
  function group(id: TeamId) {
    const name = names.team(id)
    return name === undefined
      ? i18n.t('data:admin.deletedGroup')
      : i18n.t('data:admin.theGroup', { name })
  }
  function target(to: GrantTo) {
    switch (to.kind) {
      case 'COMPANY':
        return i18n.t('data:admin.wholeCompany')
      case 'TEAM':
        return group(to.teamId)
      case 'PERSON':
        return person
      default:
        return to satisfies never
    }
  }
  return {
    person,
    group,
    target,
    project: (id) => names.project(id) ?? i18n.t('data:admin.aProject'),
    connection(id) {
      const name = names.connection(id)
      return name === undefined
        ? i18n.t('data:admin.aConnection')
        : i18n.t('data:admin.theConnection', { name })
    },
    connector: (id) => names.connector(id) ?? id,
  }
}

/** The acts on people, invitations and groups; the others go on to `dataAct`. */
function peopleAct(entry: Entry, { person, group, ...words }: Words): string {
  switch (entry.kind) {
    case 'MEMBER_ROLE_CHANGED':
      return i18n.t('data:admin.act.roleChanged', { person, role: roleLabel(entry.role) })
    case 'MEMBER_REMOVED':
      return i18n.t('data:admin.act.memberRemoved', { person })
    case 'MEMBER_LEFT':
      return i18n.t('data:admin.act.memberLeft')
    case 'INVITATION_CREATED': {
      const groups = entry.teamIds?.map(group).join(i18n.t('data:admin.and'))
      const role = roleLabel(entry.role)
      return groups === undefined
        ? i18n.t('data:admin.act.invited', { role })
        : i18n.t('data:admin.act.invitedInto', { role, groups })
    }
    case 'INVITATION_RENEWED':
      return i18n.t('data:admin.act.invitationRenewed', { role: roleLabel(entry.role) })
    case 'INVITATION_CANCELED':
      return i18n.t('data:admin.act.invitationCanceled')
    case 'INVITATION_ACCEPTED':
      return i18n.t('data:admin.act.invitationAccepted')
    case 'TEAM_CREATED':
      return i18n.t('data:admin.act.groupCreated', { name: entry.name })
    case 'TEAM_RENAMED':
      return i18n.t('data:admin.act.groupRenamed', { name: entry.name })
    case 'TEAM_REMOVED':
      return i18n.t('data:admin.act.groupRemoved', { group: group(entry.teamId) })
    case 'TEAM_MEMBER_ADDED':
      return i18n.t('data:admin.act.groupMemberAdded', { person, group: group(entry.teamId) })
    case 'TEAM_MEMBER_REMOVED':
      return i18n.t('data:admin.act.groupMemberRemoved', { person, group: group(entry.teamId) })
    default:
      return dataAct(entry, { person, group, ...words })
  }
}

/** The acts on apps, connections and grants. */
function dataAct(entry: Exclude<Entry, { kind: PeopleKind }>, words: Words): string {
  const { person, project, connection, connector, target } = words
  switch (entry.kind) {
    case 'APP_ACCESS_CHANGED': {
      const app = { person, project: project(entry.projectId) }
      return entry.access === null
        ? i18n.t('data:admin.act.appAccessChanged', app)
        : i18n.t('data:admin.act.appAccessChangedTo', { ...app, access: entry.access })
    }
    case 'APP_ACCESS_REVOKED':
      return i18n.t('data:admin.act.appAccessRevoked', {
        person,
        project: project(entry.projectId),
      })
    case 'CONNECTION_LINKED':
      return i18n.t('data:admin.act.connectionLinked', { connector: connector(entry.connector) })
    case 'CONNECTION_REMOVED':
      return i18n.t('data:admin.act.connectionRemoved', { connector: connector(entry.connector) })
    case 'PROJECT_CONNECTION_GRANTED':
      return i18n.t('data:admin.act.connectionGranted', {
        connection: connection(entry.connectionId),
        project: project(entry.projectId),
      })
    case 'PROJECT_CONNECTION_REVOKED':
      return i18n.t('data:admin.act.connectionRevoked', {
        connection: connection(entry.connectionId),
        project: project(entry.projectId),
      })
    case 'PUBLISH_REQUEST_DECIDED':
      return i18n.t(
        entry.decision === 'APPROVED'
          ? 'data:admin.act.publishApproved'
          : 'data:admin.act.publishRefused',
        { person, number: entry.number, project: project(entry.projectId) },
      )
    case 'APP_VERSION_PUBLISHED':
      return i18n.t('data:admin.act.versionPublished', { project: project(entry.projectId) })
    case 'DATA_GRANT_SET':
      return entry.on.kind === 'CONNECTION'
        ? i18n.t('data:admin.act.connectionAccessSet', {
            target: target(entry.to),
            connection: connection(entry.on.connectionId),
            access: i18n.t(ACCESS_WORDS[entry.on.access.kind]),
          })
        : i18n.t('data:admin.act.dataAccessSet', { target: target(entry.to) })
    case 'APP_PUBLISHER_LEFT':
      return i18n.t('data:admin.act.publisherLeft', {
        person,
        projects: entry.projectIds.map(project).join(', '),
      })
    default:
      return entry satisfies never
  }
}

/** The act as one sentence that reads after the name of who did it. */
export function actOf(line: AdminEntryView, names: AdminNames): string {
  const { entry } = line
  if (entry === null) return i18n.t('data:admin.old')
  return peopleAct(entry, wordsOf(line, names))
}
