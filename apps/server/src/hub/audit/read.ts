import type { CompanyId, Next, PersonId } from '@conexus/hub-api'
import {
  AdminEntry,
  AdminEntryId,
  AdminEntryView,
  PAGE_SIZE,
  PersonId as PersonIdSchema,
} from '@conexus/hub-api'
import { and, desc, eq, sql } from 'drizzle-orm'
import { z } from 'zod'
import type { Database, ReadTx } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import { after, pageKey, pageOf } from '../../platform/pages.ts'
import { adminEntry } from './tables.ts'

/** What the record asks of identity, which `main.ts` hands it: identity writes here too (code C4). */
type AuditIdentity = {
  readAs<T>(
    who: { personId: PersonId; companyId: CompanyId },
    action: 'readAdminEntries',
    work: (tx: ReadTx) => Promise<T>,
  ): Promise<T>
  peopleNamed(tx: ReadTx, personIds: readonly PersonId[]): Promise<People>
}

type People = ReadonlyMap<PersonId, { name: string }>

function nameOf(people: People, personId: PersonId): string {
  const person = people.get(personId)
  if (person === undefined) {
    throw new Failure('INTERNAL_UNEXPECTED', { details: { reason: 'ADMIN_ENTRY_PERSON' } })
  }
  return person.name
}

export type AuditDeps = { database: Database; identity: AuditIdentity }

const Stored = z.object({
  id: AdminEntryId,
  at: z.date(),
  actorId: PersonIdSchema,
  actorKind: AdminEntryView.shape.actor.shape.kind,
  kind: z.string(),
  subjectPersonId: PersonIdSchema.nullable(),
  detail: z.record(z.string(), z.unknown()),
})

function viewOf(row: z.infer<typeof Stored>, names: People): AdminEntryView {
  const { actorId, actorKind, subjectPersonId } = row
  const actorName = actorKind === 'OPERATOR' ? 'Conexus' : nameOf(names, actorId)
  const entry = AdminEntry.safeParse({
    ...row.detail,
    kind: row.kind,
    ...(subjectPersonId === null ? {} : { subjectPersonId }),
  })
  return {
    id: row.id,
    at: row.at.toISOString(),
    actor: { personId: actorId, kind: actorKind, name: actorName },
    subject:
      subjectPersonId === null
        ? null
        : { personId: subjectPersonId, name: nameOf(names, subjectPersonId) },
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
    const people = page.rows.flatMap((row) => [row.actorId, row.subjectPersonId ?? row.actorId])
    const names = await deps.identity.peopleNamed(tx, [...new Set(people)])
    return { entries: page.rows.map((row) => viewOf(row, names)), next: page.next }
  })
}
