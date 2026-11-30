import type { AdminEntryView, ConnectionId, ProjectId, TeamId } from '@conexus/hub-api'
import { ROLE_LABELS } from '@conexus/hub-api'

export const ADMIN_TEXT = {
  empty: 'Aqui aparece cada mudança de pessoas, acessos e publicações.',
  failed: 'Não deu para ler o registro. Tente de novo.',
  old: 'Registro de formato antigo.',
} as const

/** The names the sentences read from their owners; one gone has none. */
export type AdminNames = Readonly<{
  project: (id: ProjectId) => string | undefined
  connection: (id: ConnectionId) => string | undefined
  connector: (id: string) => string | undefined
  team: (id: TeamId) => string | undefined
}>

/** Who did it: a member's name, or Conexus for the installation's operator. */
export function actorOf({ actor }: AdminEntryView): string {
  if (actor.kind === 'OPERATOR') return 'Conexus'
  return actor.name ?? 'Pessoa que saiu'
}

/** The act as one sentence that reads after the name of who did it. */
export function actOf(line: AdminEntryView, names: AdminNames): string {
  const { entry } = line
  if (entry === null) return ADMIN_TEXT.old
  const person = line.subject?.name ?? 'uma pessoa que saiu'
  function project(id: ProjectId) {
    return names.project(id) ?? 'um Projeto'
  }
  function connection(id: ConnectionId) {
    const name = names.connection(id)
    return name === undefined ? 'uma conexão' : `a conexão ${name}`
  }
  function group(id: TeamId) {
    const name = names.team(id)
    return name === undefined ? 'um grupo apagado' : `o grupo ${name}`
  }
  switch (entry.kind) {
    case 'MEMBER_ROLE_CHANGED':
      return `Mudou o papel de ${person} para ${ROLE_LABELS[entry.role]}`
    case 'MEMBER_REMOVED':
      return `Tirou ${person} da empresa`
    case 'MEMBER_LEFT':
      return 'Saiu da empresa'
    case 'INVITATION_CREATED': {
      const into = entry.teamIds?.map(group).join(' e ')
      const made = `Criou um convite de ${ROLE_LABELS[entry.role]}`
      return into === undefined ? made : `${made} para ${into}`
    }
    case 'INVITATION_RENEWED':
      return `Reenviou um convite de ${ROLE_LABELS[entry.role]}`
    case 'INVITATION_CANCELED':
      return 'Cancelou um convite'
    case 'INVITATION_ACCEPTED':
      return 'Aceitou um convite'
    case 'APP_ACCESS_CHANGED': {
      const role = entry.access === null ? '' : ` para ${entry.access}`
      return `Mudou o acesso de ${person} ao app de ${project(entry.projectId)}${role}`
    }
    case 'APP_ACCESS_REVOKED':
      return `Tirou o acesso de ${person} ao app de ${project(entry.projectId)}`
    case 'CONNECTION_LINKED':
      return `Ligou uma conexão ${names.connector(entry.connector) ?? entry.connector}`
    case 'CONNECTION_REMOVED':
      return `Removeu uma conexão ${names.connector(entry.connector) ?? entry.connector}`
    case 'PROJECT_CONNECTION_GRANTED':
      return `Liberou ${connection(entry.connectionId)} para ${project(entry.projectId)}`
    case 'PROJECT_CONNECTION_REVOKED':
      return `Tirou ${connection(entry.connectionId)} de ${project(entry.projectId)}`
    case 'PUBLISH_REQUEST_DECIDED': {
      const verb = entry.decision === 'APPROVED' ? 'Aprovou' : 'Recusou'
      return `${verb} o pedido de ${person} para publicar a versão ${entry.number} de ${project(entry.projectId)}`
    }
    case 'APP_VERSION_PUBLISHED':
      return `Publicou uma versão do app de ${project(entry.projectId)}`
    case 'TEAM_CREATED':
      return `Criou o grupo ${entry.name}`
    case 'TEAM_RENAMED':
      return `Renomeou um grupo para ${entry.name}`
    case 'TEAM_REMOVED':
      return `Apagou ${group(entry.teamId)}`
    case 'TEAM_MEMBER_ADDED':
      return `Pôs ${person} n${group(entry.teamId)}`
    case 'TEAM_MEMBER_REMOVED':
      return `Tirou ${person} d${group(entry.teamId)}`
    default:
      return entry satisfies never
  }
}
