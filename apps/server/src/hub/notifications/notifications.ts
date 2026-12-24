import type { CompanyId, NotificationId, Person } from '@conexus/hub-api'
import { and, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import type { PublicOrigin } from '../../platform/config.ts'
import type { Database, ReadTx } from '../../platform/database.ts'
import type { FailureLog } from '../../platform/failure.ts'
import type { SendMail } from '../../platform/mail.ts'
import { pageOf } from '../../platform/pages.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { rowOf } from './notification-row.ts'
import { microsOf, notification, TREATMENT_KINDS } from './tables.ts'
import { treatmentChanged } from './treatment-notices.ts'
import type { NoticedTables, TreatmentNews } from './treatment-ports.ts'

type Notify = {
  /** One notice per person who approves, for each model that held or came back; never throws (U7). */
  treatmentChanged(changes: readonly TreatmentNews[]): Promise<void>
}

type Deps = {
  database: Database
  identity: Pick<IdentityPorts, 'commandAs' | 'readAs' | 'peopleNamed' | 'companyNicknameOf'>
  sendMail: SendMail
  publicOrigin: PublicOrigin
  log: FailureLog
  /** Which of the treatment's tables a notice names still exist, and where they open. */
  noticed: NoticedTables
}

/** Notifications per page of the bell (code C44). */
const NOTIFICATIONS_PER_PAGE = 30

type Of = { person: Person; companyId: CompanyId }

/** The person is a member of the company, who converses in it (the bell is theirs); else the same 404 (S10). */
function whoOf(input: Of) {
  return { personId: input.person.id, companyId: input.companyId }
}

function mine(input: Of) {
  return and(
    eq(notification.companyId, input.companyId),
    eq(notification.personId, input.person.id),
    TREATMENT_KINDS,
  )
}

async function anchorOf(tx: ReadTx, input: Of, id: NotificationId) {
  const [row] = await tx
    .select({ id: notification.id, micros: microsOf(notification.createdAt) })
    .from(notification)
    .where(and(mine(input), eq(notification.id, id)))
  return row
}

/**
 * Newest first, the order of the table's index. The anchor's instant is read in microseconds: a
 * `Date` keeps milliseconds, and a page boundary inside one millisecond would repeat or skip rows.
 */
async function list(deps: Deps, input: Of & { after: NotificationId | undefined }) {
  return deps.identity.readAs(whoOf(input), 'useConversations', async (tx) => {
    const last = input.after === undefined ? undefined : await anchorOf(tx, input, input.after)
    function after() {
      if (last === undefined) return mine(input)
      const at = sql`to_timestamp(${last.micros}::numeric / 1000000)`
      const before = or(
        lt(notification.createdAt, at),
        and(eq(notification.createdAt, at), lt(notification.id, last.id)),
      )
      return and(mine(input), before)
    }
    const rows = await tx
      .select()
      .from(notification)
      .where(after())
      .orderBy(desc(notification.createdAt), desc(notification.id))
      .limit(NOTIFICATIONS_PER_PAGE + 1)
    const [counted] = await tx
      .select({ unread: sql<number>`count(*)::int` })
      .from(notification)
      .where(and(mine(input), isNull(notification.readAt)))
    const page = pageOf(rows, (row) => row.id, NOTIFICATIONS_PER_PAGE)
    const named = page.rows.map((row) => row.modelName)
    const tables = await deps.noticed(tx, input.companyId, named)
    return {
      notifications: page.rows.map((row) => rowOf(row, tables)),
      unread: counted?.unread ?? 0,
      next: page.next,
    }
  })
}

async function markRead(deps: Deps, input: Of & { ids: readonly NotificationId[] | 'ALL' }) {
  await deps.identity.commandAs(whoOf(input), 'useConversations', async (tx) => {
    await tx
      .update(notification)
      .set({ readAt: sql`statement_timestamp()` })
      .where(
        and(
          mine(input),
          isNull(notification.readAt),
          input.ids === 'ALL' ? undefined : inArray(notification.id, [...input.ids]),
        ),
      )
  })
}

/** The Hub's notifications: what a treatment run tells who approves, and what the bell reads. */
export function createNotifications(deps: Deps) {
  const notify: Notify = {
    treatmentChanged: (changes) => treatmentChanged(deps, changes),
  }
  return Object.freeze({
    notify,
    list: (input: Of & { after: NotificationId | undefined }) => list(deps, input),
    markRead: (input: Of & { ids: readonly NotificationId[] | 'ALL' }) => markRead(deps, input),
  })
}

export type Notifications = ReturnType<typeof createNotifications>
