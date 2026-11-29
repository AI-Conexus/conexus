import type { CompanyId, PersonId } from '@conexus/hub-api'
import { eq } from 'drizzle-orm'
import type { CommandTx, Database, ReadTx } from '../../platform/database.ts'
import { memberScope } from '../../platform/database.ts'
import type { MemberAction, MemberProof, MemberReadAction } from './admission.ts'
import { admit } from './admission.ts'
import type { LibraryCommand } from './auth.ts'
import { company } from './tables.ts'

/**
 * Inviting and accepting first lock the company, so the two serialize in one order and never
 * deadlock (C65, D23). The lock leaves foreign keys free: a new member still references the row.
 */
export async function lockCompany(tx: CommandTx, companyId: CompanyId): Promise<void> {
  await tx
    .select({ id: company.id })
    .from(company)
    .where(eq(company.id, companyId))
    .for('no key update')
}

/** The person and the company of the session, the only scope a member's work runs in. */
export type Member = Readonly<{ personId: PersonId; companyId: CompanyId }>

/**
 * Where the admission stands among a work's locks: `lockCompany` takes the company's row first, the
 * order every change of a membership takes it in, so a work that also locks the company and a role
 * removal never wait on each other in opposite orders.
 */
export type DoorOrder = Readonly<{ lockCompany?: true }>

/**
 * The one door of a member's work on their company: the admission and the work in one transaction,
 * in the member's scope, so the role that decided is held until the work commits (security S7, S8).
 * A read admits only an action that holds no row, which a read-only transaction cannot hold; the
 * library's command is the transaction the library's own adapter joins.
 */
export function memberDoors(database: Database, libraryCommand: LibraryCommand) {
  async function admitted(tx: CommandTx, who: Member, action: MemberAction, order?: DoorOrder) {
    if (order?.lockCompany === true) await lockCompany(tx, who.companyId)
    return admit({ tx, ...who, action })
  }
  return Object.freeze({
    commandAs<T>(
      who: Member,
      action: MemberAction,
      work: (tx: CommandTx, proof: MemberProof) => Promise<T>,
      order?: DoorOrder,
    ): Promise<T> {
      return database.command(memberScope(who), async (tx) =>
        work(tx, await admitted(tx, who, action, order)),
      )
    },
    libraryCommandAs<T>(
      who: Member,
      action: MemberAction,
      work: (tx: CommandTx, proof: MemberProof) => Promise<T>,
      order?: DoorOrder,
    ): Promise<T> {
      return libraryCommand(memberScope(who), async (tx) =>
        work(tx, await admitted(tx, who, action, order)),
      )
    },
    readAs<T>(
      who: Member,
      action: MemberReadAction,
      work: (tx: ReadTx, proof: MemberProof) => Promise<T>,
    ): Promise<T> {
      return database.read(memberScope(who), async (tx) =>
        work(tx, await admit({ tx, ...who, action })),
      )
    },
  })
}
