import type { CompanyId, Next, PersonId } from '@conexus/contracts'
import {
  AdminEntry,
  AdminEntryId,
  AdminEntryView,
  PAGE_SIZE,
  PersonId as PersonIdSchema,
} from '@conexus/contracts'
import { and, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database, ReadTx } from '../../infra/database/database.ts'
import { after, pageKey, pageOf } from '../../infra/http/pages.ts'
import { adminEntry } from './tables.ts'

/** What the record asks of identity, which `main.ts` hands it: identity writes here too (code C4). */
type AuditIdentity = {
  readAs<T>(
    who: { personId: PersonId; companyId: CompanyId },
    action: 'readAdminEntries',
    work: (tx: ReadTx) => Promise<T>,
  ): Promise<T>
}

export type AuditDeps = { database: Database; identity: AuditIdentity }

const Stored = z
  .object({
    id: AdminEntryId,
    at: z.date(),
    actorId: PersonIdSchema,
    actorKind: AdminEntryView.shape.actor.shape.kind,
    actorName: z.string(),
    kind: z.string(),
    detail: z.record(z.string(), z.unknown()),
  })
  .and(
    z.union([
      z.object({ subjectPersonId: z.null(), subjectName: z.null() }),
      z.object({ subjectPersonId: PersonIdSchema, subjectName: z.string() }),
    ]),
  )

function viewOf(row: z.infer<typeof Stored>): AdminEntryView {
  const { actorId, actorKind, actorName, subjectPersonId, subjectName } = row
  const entry = AdminEntry.safeParse({
    ...row.detail,
    kind: row.kind,
    ...(subjectPersonId === null ? {} : { subjectPersonId }),
  })
  return {
    id: row.id,
    at: row.at.toISOString(),
    actor: { personId: actorId, kind: actorKind, name: actorName },
    subject: subjectPersonId === null ? null : { personId: subjectPersonId, name: subjectName },
    entry: entry.success ? entry.data : null,
  }
}

/** One page of the company's acts, newest first, cut after the row (at, id); only the owner reads it. */
export function listAdminEntries(
  deps: AuditDeps,
  input: { companyId: CompanyId; personId: PersonId; page: string | undefined },
): Promise<{ entries: AdminEntryView[]; next: Next }> {
  const { companyId, personId } = input
  return deps.identity.readAs({ companyId, personId }, 'readAdminEntries', async (tx) => {
    const anchor = after(
      sql`(${adminEntry.at}, ${adminEntry.id})`,
      pageKey(input.page, AdminEntryId),
      (id) =>
        tx
          .select({ at: adminEntry.at, id: adminEntry.id })
          .from(adminEntry)
          .where(and(eq(adminEntry.id, id), eq(adminEntry.companyId, companyId))),
      'DESC',
    )
    const rows = await tx
      .select()
      .from(adminEntry)
      .where(and(eq(adminEntry.companyId, companyId), anchor))
      .orderBy(desc(adminEntry.at), desc(adminEntry.id))
      .limit(PAGE_SIZE + 1)
    const page = pageOf(
      rows.map((row) => Stored.parse(row)),
      (row) => row.id,
    )
    return { entries: page.rows.map(viewOf), next: page.next }
  })
}
