import { z } from 'zod'
import type { FailureCode } from '../core/failures.ts'
import { LocalizedText } from '../core/localized-text.ts'
import { defineOperation } from '../core/operation.ts'
import type { CompanyNickname } from '../identity/address.ts'
import { ConnectionSlug } from '../identity/address.ts'
import { CompanyId, Next, Page } from '../identity/companies.ts'
import { LakeTableName } from '../lakehouse/lake-copies.ts'

export const NotificationId = z.uuid().brand('NotificationId')
export type NotificationId = z.infer<typeof NotificationId>

/** The table a treatment notice is about, as the screen opens it: by its layer and its name. */
const NoticedTable = z.discriminatedUnion('layer', [
  z.object({ layer: z.literal('silver'), name: LakeTableName, label: LocalizedText }),
  z.object({ layer: z.literal('gold'), name: LakeTableName }),
])
export type NoticedTable = z.infer<typeof NoticedTable>

const NoticeBase = { id: NotificationId, createdAt: z.iso.datetime(), read: z.boolean() }

/** The connection a notice is about, as the screen names it and opens it. */
export const NoticedConnection = z.object({ slug: ConnectionSlug, name: z.string() })
export type NoticedConnection = z.infer<typeof NoticedConnection>

/** What the Hub tells a person: a treated table held or came back, or a connection stopped. */
export const NotificationRow = z.discriminatedUnion('kind', [
  z.object({
    ...NoticeBase,
    kind: z.enum(['TREATMENT_HELD', 'TREATMENT_BACK']),
    /** Null once the table left: the notice stays and opens the company's page. */
    table: NoticedTable.nullable(),
  }),
  z.object({
    ...NoticeBase,
    kind: z.literal('CONNECTION_REFUSED'),
    /** The notice leaves with its connection. */
    connection: NoticedConnection,
  }),
])
export type NotificationRow = z.infer<typeof NotificationRow>

/** The most notifications one marking names. */
const READ_MAX = 100

const MarkRead = z.union([
  z.strictObject({ ids: z.array(NotificationId).min(1).max(READ_MAX) }),
  z.strictObject({ all: z.literal(true) }),
])

/** Where a connection opens in Integrações, under the company's nickname. */
export function noticedConnectionPath(
  company: CompanyNickname,
  connection: Pick<NoticedConnection, 'slug'>,
): string {
  return `/${company}/data/sources/${connection.slug}`
}

/** Where a treated table opens in Dados, by its layer and its name under the company's nickname (code C26). */
export function noticedTablePath(company: CompanyNickname, table: NoticedTable): string {
  return `/${company}/data/${table.layer}/${table.name}`
}

const InCompany = z.object({ companyId: CompanyId })
const FAILURES = [
  'NOT_FOUND',
  'SESSION_REQUIRED',
  'DATABASE_UNAVAILABLE',
] as const satisfies readonly FailureCode[]

export const listNotifications = defineOperation({
  id: 'listNotifications',
  summary:
    'Lists the person’s own notifications in the company, newest first, with how many are unread.',
  method: 'GET',
  path: '/api/companies/{companyId}/notifications',
  bodyLimit: 1024,
  input: { params: InCompany, query: Page },
  success: {
    status: 200,
    body: z.object({
      notifications: z.array(NotificationRow),
      unread: z.int().min(0),
      next: Next,
    }),
  },
  failures: FAILURES,
})

export const markNotificationsRead = defineOperation({
  id: 'markNotificationsRead',
  summary: 'Marks some of the person’s own notifications read, or all of them.',
  method: 'POST',
  path: '/api/companies/{companyId}/notifications/read',
  write: { kind: 'command' },
  bodyLimit: 8192,
  input: { params: InCompany, body: MarkRead },
  success: { status: 204 },
  failures: FAILURES,
})
