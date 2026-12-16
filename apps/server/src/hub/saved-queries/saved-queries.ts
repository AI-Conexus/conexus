import { randomUUID } from 'node:crypto'
import type { CompanyId, NewSavedQuery, PersonId, SavedQueryId } from '@conexus/hub-api'
import { SavedQuery } from '@conexus/hub-api'
import { desc, eq } from 'drizzle-orm'
import type { Database } from '../../platform/database.ts'
import { Failure } from '../../platform/failure.ts'
import type { IdentityPorts } from '../identity/public.ts'
import { memberNameColumn } from '../identity/public.ts'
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
  shared: savedQuery.shared,
  ownerId: savedQuery.personId,
  ownerName: memberNameColumn(savedQuery.companyId, savedQuery.personId),
}

type Row = {
  id: string
  name: string
  sql: string
  createdAt: Date
  shared: boolean
  ownerId: PersonId
  ownerName: string | null
}

function viewOf(row: Row, asker: PersonId): SavedQuery {
  const { ownerId, ownerName, createdAt, ...rest } = row
  return SavedQuery.parse({
    ...rest,
    createdAt: createdAt.toISOString(),
    owner: { id: ownerId, name: ownerName },
    mine: ownerId === asker,
  })
}

/**
 * A member's saved queries and the company's shared ones. The row policies keep a read to the
 * asker's rows and the shared ones of their company, and a write or delete to the asker's own.
 */
export function createSavedQueries(deps: Deps) {
  return Object.freeze({
    list(who: Asker) {
      return deps.identity.readAs(who, 'readSavedQueries', async (tx) => {
        const rows = await tx
          .select(columns)
          .from(savedQuery)
          .orderBy(desc(savedQuery.createdAt), desc(savedQuery.id))
        return rows.map((row) => viewOf(row, who.personId))
      })
    },
    save(who: Asker, query: NewSavedQuery) {
      return deps.identity.commandAs(who, 'keepSavedQueries', async (tx) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...query }
        await tx.insert(savedQuery).values({ ...who, ...row })
        const [owner] = await tx
          .select({ name: memberNameColumn(savedQuery.companyId, savedQuery.personId) })
          .from(savedQuery)
          .where(eq(savedQuery.id, row.id))
        return viewOf(
          { ...row, ownerId: who.personId, ownerName: owner?.name ?? null },
          who.personId,
        )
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
