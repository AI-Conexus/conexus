import { and, eq } from 'drizzle-orm'
import type { Database } from '../../platform/database.ts'
import type { CopySource } from '../connectors/public.ts'
import { databaseTableOf } from '../connectors/public.ts'
import { companyScope } from './lake-close.ts'
import { lakeTable, stillMarked } from './tables.ts'

/**
 * A database's discovery lists only what the database has now. A marked table that left it keeps a
 * declaration here, so that the screens show it missing and it can stay marked or be unmarked.
 */
export function declaringGone(source: CopySource, database: Database): CopySource {
  return Object.freeze({
    ...source,
    async connection(at: Parameters<CopySource['connection']>[0]) {
      const found = await source.connection(at)
      // Only a database lists what it cannot copy.
      if (found.kind !== 'FOUND' || found.uncopyable === undefined) return found
      const marked = await database.read(companyScope(at.companyId), (tx) =>
        tx
          .select({ source: lakeTable.sourceTable })
          .from(lakeTable)
          .where(
            and(
              eq(lakeTable.companyId, at.companyId),
              eq(lakeTable.connectionId, at.connectionId),
              stillMarked,
            ),
          ),
      )
      const listed = new Set(found.tables.map((table) => table.source))
      const gone = marked
        .filter((table) => !listed.has(table.source))
        .map((table) => {
          const label = table.source.replace('__', '.')
          return {
            ...databaseTableOf({ source: table.source, label, key: [] }),
            keyless: false,
          }
        })
      return { ...found, tables: [...found.tables, ...gone] }
    },
  })
}
