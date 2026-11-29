import { sql } from 'drizzle-orm'
import { pgPolicy } from 'drizzle-orm/pg-core'
import { RUNTIME_LOGIN, scoped } from '../../platform/database.ts'

const { personId, invitationId } = scoped
export const OPEN = sql`true`

/** The login's policy on a table the library reads and writes outside any scope. */
export const RUNTIME_ALL = pgPolicy('runtime_all', {
  for: 'all',
  to: RUNTIME_LOGIN,
  using: OPEN,
  withCheck: OPEN,
})

type Rows = ReturnType<typeof sql>

/** The rows of the person an invitation names, by its address, or of the transaction's person. */
export function invitedOrSignedIn(person: Rows): Rows {
  return sql`${person} = ${personId}
    or exists (select 1 from auth.invitation i join auth."user" u on u.email = lower(i.email)
      where i.id = ${invitationId} and u.id = ${person})`
}

type Verb = 'select' | 'insert' | 'update' | 'delete'

/** A role's policy for one verb: the rows it reads or changes, and the rows it may leave. */
export function policy(role: string, verb: Verb | 'all', rows: Rows) {
  const name = `${role.replace('hub_', '')}_${verb}`
  if (verb === 'select' || verb === 'delete')
    return pgPolicy(name, { for: verb, to: role, using: rows })
  if (verb === 'insert') return pgPolicy(name, { for: verb, to: role, withCheck: rows })
  return pgPolicy(name, { for: verb, to: role, using: rows, withCheck: rows })
}
