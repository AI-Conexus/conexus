import type { sql } from 'drizzle-orm'
import { pgPolicy } from 'drizzle-orm/pg-core'

type Rows = ReturnType<typeof sql>

type Verb = 'select' | 'insert' | 'update' | 'delete'

/** A role's policy for one verb: the rows it reads or changes, and the rows it may leave. */
export function policy(role: string, verb: Verb | 'all', rows: Rows) {
  const name = `${role.replace('hub_', '')}_${verb}`
  if (verb === 'select' || verb === 'delete')
    return pgPolicy(name, { for: verb, to: role, using: rows })
  if (verb === 'insert') return pgPolicy(name, { for: verb, to: role, withCheck: rows })
  return pgPolicy(name, { for: verb, to: role, using: rows, withCheck: rows })
}
