import type { CompanyId, PersonId } from '@conexus/contracts'
import { sql } from 'drizzle-orm'
import type { Database } from './database.ts'

// Never called: `npm run typecheck` fails if a transaction opens without a scope, if a scope
// takes an id that no parse produced, such as a string from a request body, or if a door U6 took
// out of the library comes back (T9, decision 0039).
async function work() {
  return undefined
}

export function unscoped(database: Database, companyId: CompanyId, personId: PersonId) {
  // @ts-expect-error: a read names its scope.
  const read = database.read(work)
  // @ts-expect-error: a command names its scope.
  const command = database.command(work)
  // @ts-expect-error: the person's scope left with the library tables' row policies (card auth-do-zero, U6).
  const person = database.read({ kind: 'PERSON', personId }, work)
  // @ts-expect-error: the library joins a command through its own transaction, not a door of ours.
  const library = database.libraryCommand({}, { kind: 'COMPANY', companyId, personId }, work)
  // @ts-expect-error: no transaction switches to the person's scope and back.
  const asPerson = database.asPerson
  // @ts-expect-error: the first administrator's command is an installation command.
  const firstAdministrator = database.libraryInstallation
  // @ts-expect-error: a company's id is a parsed CompanyId, never a plain string.
  const fromBody = database.read({ kind: 'COMPANY', companyId: 'company', personId }, work)
  // @ts-expect-error: a company scope has the person its session names.
  const anonymous = database.read({ kind: 'COMPANY', companyId }, work)
  // @ts-expect-error: the operator's scope is for a person too.
  const nobody = database.read({ kind: 'OPERATOR', companyId: null }, work)
  const scoped = database.read({ kind: 'COMPANY', companyId, personId }, (tx) =>
    tx.execute(sql`select 1`),
  )
  return [
    read,
    command,
    person,
    library,
    asPerson,
    firstAdministrator,
    fromBody,
    anonymous,
    nobody,
    scoped,
  ]
}
