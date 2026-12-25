import type {
  Connection,
  ConnectionState,
  ConnectorEntry,
  Native,
  NoteApproval,
  ProjectAccess,
  SignInCompleted,
} from '@conexus/hub-api'
import { clockOf, dayAndMonth } from '../../../platform/dates.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'

type Auth = ConnectorEntry['auth']

/** The connector's name, or its id for one the catalog no longer holds. */
export function connectorName(connectors: readonly ConnectorEntry[], id: string): string {
  return connectors.find((one) => one.id === id)?.name ?? id
}

export function connectionsCount(count: number): string {
  return i18n.t('connectors:connections', { count })
}

/** The state as a badge, in words and a tone (design V35); a connection never tested has none. What a refusal means depends on how the connector links. */
export function stateBadge(
  connection: Pick<Connection, 'state'> & Partial<Pick<Connection, 'database'>>,
  auth: Auth,
): { text: string; tone: 'success' | 'warning' | 'danger' } | null {
  if (connection.state === 'REMOVING')
    return { text: i18n.t('connectors:state.removing'), tone: 'warning' }
  const discovery = connection.database?.discovery.kind
  if (discovery === 'FAILED')
    return { text: i18n.t('connectors:database.state.failed'), tone: 'danger' }
  if (discovery === 'RUNNING')
    return { text: i18n.t('connectors:database.state.testing'), tone: 'success' }
  if (connection.state === 'ACTIVE')
    return { text: i18n.t('connectors:state.working'), tone: 'success' }
  if (connection.state !== 'NEEDS_REAUTH') return null
  return {
    text: i18n.t(
      auth === 'oauth2_code' ? 'connectors:state.reconnect' : 'connectors:state.keysRefused',
    ),
    tone: 'danger',
  }
}

/** "conta PADARIASOL": the provider's account the connection is of, for a connector that reports one. */
export function accountText(connection: Connection): string | null {
  return connection.account === null
    ? null
    : i18n.t('connectors:account', { account: connection.account.label })
}

/** "Ligada por Ana em 29/10", and ", ainda não testada" until the first test. */
export function linkedText(connection: Connection): string {
  const day = dayAndMonth(connection.linkedAt)
  const linked =
    connection.linkedBy === null
      ? i18n.t('connectors:linked.on', { day })
      : i18n.t('connectors:linked.onBy', { name: connection.linkedBy.name, day })
  // A test that failed leaves it NEW too, and the header says that itself.
  return connection.state === 'NEW' && connection.testedAt === null
    ? i18n.t('connectors:linked.untested', { linked })
    : linked
}

/** "testada em 29/10, 14:02". */
export function testedText(testedAt: string): string {
  return i18n.t('connectors:testedOn', { day: dayAndMonth(testedAt), clock: clockOf(testedAt) })
}

/** The refusal that asks the company to connect again, in the words of how the connector links; a reader who cannot manage is told who can. */
export function reauthText(name: string, auth: Auth, mayManage: boolean): string {
  const sentence = i18n.t(
    auth === 'oauth2_code' ? 'connectors:refusal.reconnect' : 'connectors:refusal.keysBy',
    { name },
  )
  return mayManage ? sentence : `${sentence} ${i18n.t('connectors:askManager')}`
}

/** The wait a provider asked for, rounded up to whole seconds, or minutes from a minute on. */
function waitText(waitMs: number): string {
  const seconds = Math.max(1, Math.ceil(waitMs / 1000))
  if (seconds < 60) return i18n.t('connectors:wait.second', { count: seconds })
  return i18n.t('connectors:wait.minute', { count: Math.ceil(seconds / 60) })
}

/** The provider answered 429: it asked for a wait, with the time when it named one. */
export function busyText(name: string, waitMs: number | null): string {
  return waitMs === null
    ? i18n.t('connectors:refusal.busy', { name })
    : i18n.t('connectors:refusal.busyFor', { name, wait: waitText(waitMs) })
}

/** What the provider answered, on one line: "Sankhya respondeu 403, código ACESSO"; no status where the system is not an HTTP one. */
export function nativeText(
  native: { status: number | null; code: string | null; message: string | null },
  name: string,
): string {
  const { status, code, message } = native
  const answered =
    status === null
      ? i18n.t('connectors:native.answered', { name })
      : i18n.t('connectors:native.answeredStatus', { name, status })
  const coded =
    code === null
      ? answered
      : i18n.t(status === null ? 'connectors:native.code' : 'connectors:native.codeAfterStatus', {
          answered,
          code,
        })
  return message === null ? coded : `${coded}: ${message}`
}

/** A kind as Zod's issues and the Hub name it, in the founder's words. */
const KINDS = {
  array: 'connectors:kind.array',
  object: 'connectors:kind.object',
  string: 'connectors:kind.string',
  number: 'connectors:kind.number',
  boolean: 'connectors:kind.boolean',
  null: 'connectors:kind.null',
  undefined: 'connectors:kind.undefined',
  json: 'connectors:kind.json',
  text: 'connectors:kind.text',
} as const

function isKnownKind(kind: string): kind is keyof typeof KINDS {
  return Object.hasOwn(KINDS, kind)
}

function kindText(kind: string): string {
  return isKnownKind(kind) ? i18n.t(KINDS[kind]) : kind
}

/** Why a 2xx did not read, on one line: "data: esperava lista, veio objeto", or "Resposta acima de 2 MB". */
export function reasonText(reason: NonNullable<Native['reason']>): string {
  if (reason.kind === 'TOO_LARGE')
    return i18n.t('connectors:reason.tooLarge', { megabytes: reason.limitBytes / (1024 * 1024) })
  return reason.issues
    .map(({ path, expected, received }) =>
      i18n.t('connectors:reason.issue', {
        path: path === '' ? i18n.t('connectors:reason.answer') : path,
        expected: kindText(expected),
        received: kindText(received),
      }),
    )
    .join('; ')
}

/** What the return page says when the authorization did not link: the provider's word, the person's, or the Hub's. `name` is the catalog's name of `answer.connector`. */
export function signInEndText(
  answer: Exclude<SignInCompleted, { result: 'LINKED' }>,
  name: string,
): string {
  switch (answer.result) {
    case 'REFUSED':
    case 'UNREADABLE':
      return i18n.t('connectors:signIn.refused', { name })
    case 'APP_REFUSED':
      return i18n.t('connectors:refusal.appRefused', { name })
    case 'UNREACHABLE':
      return i18n.t('connectors:refusal.unreachable', { name })
    case 'CANCELLED':
      return i18n.t('connectors:signIn.cancelled', { name })
    case 'ACCOUNT_REFUSED':
      return textOf(answer.text)
  }
}

/** What the line says the Projeto does with the connection; the server decided it (`ProjectAccess`). */
export function readingText(access: ProjectAccess): string {
  switch (access.kind) {
    case 'READS':
      return i18n.t('connectors:project.reads')
    case 'RELEASED_NOT_WORKING':
      return i18n.t('connectors:project.releasedNotReading')
    case 'NOT_RELEASED':
    case 'NOT_RELEASED_NOT_WORKING':
      return i18n.t('connectors:project.notReleased')
  }
}

/** The way to make a connection that does not work work again, by how it stopped; none for one that works. */
export function remedyText(access: ProjectAccess, state: ConnectionState): string | null {
  // Nothing makes it work again: it is leaving.
  if (state === 'REMOVING') return null
  switch (access.kind) {
    case 'READS':
    case 'NOT_RELEASED':
      return null
    case 'RELEASED_NOT_WORKING':
      return i18n.t(
        state === 'NEEDS_REAUTH'
          ? 'connectors:project.reconnectInCompany'
          : 'connectors:project.testInCompany',
      )
    case 'NOT_RELEASED_NOT_WORKING':
      return i18n.t(
        state === 'NEEDS_REAUTH'
          ? 'connectors:project.reconnectInCompany'
          : 'connectors:project.testBeforeGrant',
      )
  }
}

/** "Aprovada por Ana": who said yes on the card, if approval was recorded. */
export function approvedText(note: { approval: NoteApproval }) {
  const { approval } = note
  if (approval.kind === 'NONE') return i18n.t('connectors:notebook.noApproval')
  return i18n.t('connectors:notebook.approvedBy', { name: approval.name })
}

/** "provado em 30/10 por Bruno, com 20 linhas": what an entry of the notebook says about its proof. */
export function provedText(note: { provedAt: string; provedRows: number; writtenBy: string }) {
  return i18n.t('connectors:notebook.proved', {
    day: dayAndMonth(note.provedAt),
    by: note.writtenBy,
    count: note.provedRows,
  })
}
