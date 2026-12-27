import { randomUUID } from 'node:crypto'
import type { AdminEntry, CompanyId, PersonId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { CommandTx, Database } from '../../infra/database/database.ts'
import type { FailureLog } from '../../infra/failure.ts'
import { adminEntry } from './schema.ts'

/** Who did the act, and how they entered. */
export type Actor = Readonly<{ personId: PersonId; kind: 'MEMBER' | 'OPERATOR' | 'SELF' }>

function snapshotName(personId: PersonId, maskOperator = false) {
  const name = maskOperator ? sql`'Conexus'` : sql`account.name`
  return sql`(select ${name} from auth."user" as account where account.id = ${personId})`
}

/** One entry, in the caller's transaction: the act and its line commit together. */
export async function recordAdmin(
  tx: CommandTx,
  companyId: CompanyId,
  actor: Actor,
  entry: AdminEntry,
): Promise<void> {
  const { kind, ...fields } = entry
  const { subjectPersonId, ...detail }: Record<string, unknown> & { subjectPersonId?: PersonId } =
    fields
  await tx.insert(adminEntry).values({
    id: randomUUID(),
    companyId,
    actorId: actor.personId,
    actorName: snapshotName(actor.personId, actor.kind === 'OPERATOR'),
    actorKind: actor.kind,
    kind,
    subjectPersonId: subjectPersonId ?? null,
    subjectName: subjectPersonId === undefined ? null : snapshotName(subjectPersonId),
    detail,
  })
}

/**
 * The line of an act a library endpoint already committed, in a command of its own. A failure is a
 * line in the log with the kind and the ids, never thrown: the act stands.
 */
export async function recordAfterLibrary(
  deps: { database: Database; log: FailureLog },
  companyId: CompanyId,
  actor: Actor,
  entry: AdminEntry,
  // The lines the act leads to, read in the same command.
  more?: (tx: CommandTx) => Promise<readonly AdminEntry[]>,
): Promise<void> {
  try {
    await deps.database.command(
      { kind: 'COMPANY', companyId, personId: actor.personId },
      async (tx) => {
        await recordAdmin(tx, companyId, actor, entry)
        for (const next of (await more?.(tx)) ?? []) await recordAdmin(tx, companyId, actor, next)
      },
    )
  } catch {
    // Only the ids leave: a detail may hold what a person wrote (S41).
    const ids = Object.entries(entry).filter(([name]) => /Ids?$/.test(name))
    const fields = { companyId, by: actor.personId, kind: entry.kind, ...Object.fromEntries(ids) }
    deps.log.error(fields, 'ADMIN_ENTRY_NOT_RECORDED')
  }
}
