import { randomUUID } from 'node:crypto'
import type {
  AutomationId,
  AutomationRunId,
  CompanyId,
  NotificationId,
  Person,
  PersonId,
  ProjectId,
  RunOutcome,
  RunTrigger,
} from '@conexus/hub-api'
import { automationPath, conversationPath } from '@conexus/hub-api'
import { and, desc, eq, inArray, isNull, lt, or, sql } from 'drizzle-orm'
import type { PublicOrigin } from '../../platform/config.ts'
import type { Database, ReadTx, Scope } from '../../platform/database.ts'
import { databaseFailure } from '../../platform/database.ts'
import type { FailureLog, Scalar } from '../../platform/failure.ts'
import { Failure, logFailure } from '../../platform/failure.ts'
import type { SendMail } from '../../platform/mail.ts'
import { pageOf } from '../../platform/pages.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { automationMail } from './mail.ts'
import { rowOf } from './notification-row.ts'
import { AUTOMATION_KINDS, microsOf, notification } from './tables.ts'
import { treatmentChanged } from './treatment-notices.ts'
import type { NoticedTables, TreatmentNews } from './treatment-ports.ts'

/** A run that ended, for the person who owns its automation. */
export type AutomationRan = {
  companyId: CompanyId
  personId: PersonId
  automationId: AutomationId
  name: string
  projectId: ProjectId | null
  runId: AutomationRunId
  trigger: RunTrigger
  outcome: RunOutcome
}

/** What the Hub tells a person when an automation's run ends (step 24.2). */
type Notify = {
  /** One notification per run; mails the owner only for a new one fired by the schedule, or a pause. */
  automationRan(ran: AutomationRan): Promise<void>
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

/** What the notification says of the run: its kind, and the conversation and the code it keeps. */
function summaryOf(outcome: RunOutcome) {
  switch (outcome.kind) {
    case 'DONE':
      return {
        kind: 'AUTOMATION_DONE',
        conversationId: outcome.conversationId,
        failureCode: null,
      } as const
    case 'FAILED':
      return {
        kind: 'AUTOMATION_FAILED',
        conversationId: outcome.conversationId,
        failureCode: outcome.code,
      } as const
    case 'SKIPPED':
      return {
        kind: 'AUTOMATION_PAUSED',
        conversationId: null,
        failureCode: null,
      } as const
    default:
      return outcome satisfies never
  }
}

/**
 * Where the button of the e-mail opens: the conversation of the run, by its place; else the
 * automation's page. A pause names no page: its owner can no longer ask, so the page would not be
 * found (criterion 10), and the Início opens.
 */
function linkOf(deps: Deps, ran: AutomationRan): string {
  const { companyId, projectId, automationId, outcome } = ran
  function path(): string {
    switch (outcome.kind) {
      case 'SKIPPED':
        return `/companies/${companyId}`
      case 'FAILED':
        return outcome.conversationId === null
          ? automationPath(companyId, projectId, automationId)
          : conversationPath(companyId, projectId, outcome.conversationId)
      case 'DONE':
        return conversationPath(companyId, projectId, outcome.conversationId)
      default:
        return outcome satisfies never
    }
  }
  return `${deps.publicOrigin}${path()}`
}

/** The notification of the run, once: the row that is new, or `undefined` for a repeated step. */
async function recorded(deps: Deps, ran: AutomationRan, scope: Scope) {
  const summary = summaryOf(ran.outcome)
  const [inserted] = await deps.database.command(scope, (tx) =>
    tx
      .insert(notification)
      .values({
        id: randomUUID(),
        companyId: ran.companyId,
        personId: ran.personId,
        kind: summary.kind,
        automationId: ran.automationId,
        automationName: ran.name,
        projectId: ran.projectId,
        conversationId: summary.conversationId,
        failureCode: summary.failureCode,
        runId: ran.runId,
        createdAt: sql`statement_timestamp()`,
      })
      .onConflictDoNothing({
        target: [notification.companyId, notification.runId],
        where: AUTOMATION_KINDS,
      })
      .returning({ id: notification.id }),
  )
  return inserted === undefined ? undefined : summary
}

/** Whether the run's end reaches the owner's mailbox: a pause always, a run only when the schedule fired it. */
function mails(ran: AutomationRan): boolean {
  return ran.outcome.kind === 'SKIPPED' || ran.trigger === 'SCHEDULED'
}

/**
 * A refused e-mail, printed under the one message the process has for it, with the failure's own
 * fields: its causes and frames, and never the address (security S40).
 */
function mailRefused(deps: Deps, ran: AutomationRan, failure: Failure): void {
  const { companyId, automationId, runId } = ran
  function print(fields: Record<string, Scalar>): void {
    deps.log.error(fields, 'AUTOMATION_MAIL_FAILED')
  }
  logFailure({ info: print, error: print }, failure, {
    companyId,
    automationId,
    runId,
    failure: failure.code,
  })
}

/** The e-mail never undoes the notification or the run: a refusal is printed and the run ends as it did. */
async function mailed(
  deps: Deps,
  ran: AutomationRan,
  scope: Scope,
  summary: ReturnType<typeof summaryOf>,
): Promise<void> {
  try {
    const named = await deps.database.read(scope, (tx) =>
      deps.identity.peopleNamed(tx, [ran.personId]),
    )
    const to = named.get(ran.personId)?.email
    if (to === undefined) {
      return mailRefused(
        deps,
        ran,
        new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'OWNER' } }),
      )
    }
    await deps.sendMail(
      await automationMail({ to, name: ran.name, kind: summary.kind, link: linkOf(deps, ran) }),
    )
  } catch (error) {
    mailRefused(deps, ran, databaseFailure(error))
  }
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
    const named = page.rows.flatMap((row) => row.modelName ?? [])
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

/** The Hub's notifications (step 24.2, U2): what a run tells its owner, and what the bell reads. */
export function createNotifications(deps: Deps) {
  const notify: Notify = {
    async automationRan(ran) {
      const { companyId, automationId, runId } = ran
      const scope: Scope = { kind: 'COMPANY', companyId, personId: ran.personId }
      let summary: Awaited<ReturnType<typeof recorded>>
      try {
        summary = await recorded(deps, ran, scope)
      } catch (error) {
        // The Hub's database is the one that failed, so the owner stays unannounced; the run's
        // outcome is already the history's, and a throw here would only fail the step (card, failure table).
        logFailure(deps.log, databaseFailure(error), { companyId, automationId, runId })
        return
      }
      if (summary === undefined) return
      deps.log.info({ companyId, automationId, kind: summary.kind }, 'NOTIFICATION_CREATED')
      if (mails(ran)) await mailed(deps, ran, scope, summary)
    },
    treatmentChanged: (changes) => treatmentChanged(deps, changes),
  }
  return Object.freeze({
    notify,
    list: (input: Of & { after: NotificationId | undefined }) => list(deps, input),
    markRead: (input: Of & { ids: readonly NotificationId[] | 'ALL' }) => markRead(deps, input),
  })
}

export type Notifications = ReturnType<typeof createNotifications>
