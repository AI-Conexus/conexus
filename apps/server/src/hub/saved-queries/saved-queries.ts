import { randomUUID } from 'node:crypto'
import type { NewSavedQuery, PersonId, SavedQueryId } from '@conexus/contracts'
import { SavedQuery } from '@conexus/contracts'
import { desc, eq } from 'drizzle-orm'
import type { Database } from '../../infra/database/database.ts'
import { Failure } from '../../infra/failure.ts'
import type { Door, IdentityPorts, MemberReadAction } from '../../platform/identity/index.ts'
import { personNameColumn } from '../../platform/identity/index.ts'
import { savedQuery } from './tables.ts'

export type Deps = {
  database: Database
  identity: Pick<IdentityPorts, 'commandAs' | 'readAs' | 'mayReadLake'>
}

const columns = {
  id: savedQuery.id,
  name: savedQuery.name,
  sql: savedQuery.sql,
  createdAt: savedQuery.createdAt,
  shared: savedQuery.shared,
  ownerId: savedQuery.personId,
  ownerName: personNameColumn(savedQuery.personId),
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
 * A member's saved queries and, for who reads the lake, the company's shared ones. The row policies
 * keep a read to the asker's rows and the shared ones of their company, and a write or delete to the
 * asker's own.
 */
export function createSavedQueries(deps: Deps) {
  return Object.freeze({
    list(door: Door<MemberReadAction>) {
      return door.read(async (tx, proof) => {
        // The shared ones go to who reads at least one lake table (founder, 2026-12-16, "2: B"); the
        // grants are another subject's, so the row policy keeps the company and this keeps the reader.
        const reach = await deps.identity.mayReadLake(tx, proof)
        const readsLake = reach.kind === 'ALL' || reach.containers.length > 0
        const rows = await tx
          .select(columns)
          .from(savedQuery)
          .where(readsLake ? undefined : eq(savedQuery.personId, proof.personId))
          .orderBy(desc(savedQuery.createdAt), desc(savedQuery.id))
        return rows.map((row) => viewOf(row, proof.personId))
      })
    },
    save(door: Door, query: NewSavedQuery) {
      const { who } = door
      return door.write(async (tx) => {
        const row = { id: randomUUID(), createdAt: new Date(), ...query }
        const [owner] = await tx
          .insert(savedQuery)
          .values({ ...who, ...row })
          .returning({ name: personNameColumn(savedQuery.personId) })
        return viewOf(
          { ...row, ownerId: who.personId, ownerName: owner?.name ?? null },
          who.personId,
        )
      })
    },
    remove(door: Door, id: SavedQueryId) {
      return door.write(async (tx) => {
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
