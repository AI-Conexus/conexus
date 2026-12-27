import type { CompanyId, PersonId } from '@conexus/contracts'
import { eq } from 'drizzle-orm'
import type { CommandTx, Database, ReadTx } from '../../infra/database/database.ts'
import { memberScope } from '../../infra/database/database.ts'
import type { MemberAction, MemberReadAction } from './actions.ts'
import type { MemberProof } from './admission.ts'
import { admit } from './admission.ts'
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

/**
 * The company's row held against new rows that name it: a link still committing is waited for, so
 * what it made is read by the next statement. A deletion takes it before it asks what is outside.
 */
export async function holdCompanyRows(tx: CommandTx, companyId: CompanyId): Promise<void> {
  await tx.select({ id: company.id }).from(company).where(eq(company.id, companyId)).for('update')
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
 * in the member's scope, so the rows that decided are held until the work commits (security S7,
 * S8). A read admits only an action that holds no row, which a read-only transaction cannot hold.
 */
export function memberDoors(database: Database) {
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
