import { randomUUID } from 'node:crypto'
import type { CompanyId, NewSavedQuery, PersonId, SavedQueryId } from '@conexus/hub-api'
import { SavedQuery } from '@conexus/hub-api'
import { desc, eq } from 'drizzle-orm'
import type { Database } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { savedQuery } from './tables.ts'

export type Deps = {
  database: Database
  identity: Pick<IdentityPorts, 'commandAs' | 'readAs'>
}

type Asker = { personId: PersonId; companyId: CompanyId }

const columns = {
  id: savedQuery.id,
  name: savedQuery.name,
  sql: savedQuery.sql,
  createdAt: savedQuery.createdAt,
}

type Row = { id: string; name: string; sql: string; createdAt: Date }

function viewOf(row: Row): SavedQuery {
  return SavedQuery.parse({ ...row, createdAt: row.createdAt.toISOString() })
}

/** A member's saved queries; the row policy OWN keeps every statement to their own rows. */
export function createSavedQueries(deps: Deps) {
  return Object.freeze({
    list(who: Asker) {
      return deps.identity.readAs(who, 'readSavedQueries', async (tx) => {
        const rows = await tx
          .select(columns)
          .from(savedQuery)
          .orderBy(desc(savedQuery.createdAt), desc(savedQuery.id))
        return rows.map(viewOf)
      })
    },
    save(who: Asker, query: NewSavedQuery) {
      return deps.identity.commandAs(who, 'keepSavedQueries', async (tx) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...query }
        await tx.insert(savedQuery).values({ ...who, ...row })
        return viewOf(row)
      })
    },
    remove(who: Asker, id: SavedQueryId) {
      return deps.identity.commandAs(who, 'keepSavedQueries', async (tx) => {
        const removed = await tx
          .delete(savedQuery)
          .where(eq(savedQuery.id, id))
          .returning({ id: savedQuery.id })
        if (removed.length === 0) throw new Failure('NOT_FOUND')
      })
    },
  })
}

export type SavedQueries = ReturnType<typeof createSavedQueries>
