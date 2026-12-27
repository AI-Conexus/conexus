import { and, eq } from 'drizzle-orm'
import type { Database } from '../../infra/database/database.ts'
import type { CopyConnection, CopySource, CopyTable } from '../../modules/connectors/index.ts'
import { databaseTableOf } from '../../modules/connectors/index.ts'
import { companyScope } from './lake-close.ts'
import { lakeTable, stillMarked } from './tables.ts'

type Found = Extract<CopyConnection, { kind: 'FOUND' }>

/** A marked table the connection's list lacks, declared again so the screens keep it. */
function markedOf(
  source: CopySource,
  found: Found,
  table: Readonly<{ source: string; label: string }>,
): CopyTable | null {
  if (found.account === true) return source.copied(found.connector, table)
  const label = table.source.replace('__', '.')
  return { ...databaseTableOf({ source: table.source, label, key: [] }), keyless: false }
}

/**
 * A database's discovery lists only what the database has now, and an account's own tables are
 * listed by asking the source. A marked table the list lacks keeps a declaration here, so that the
 * screens show it, missing once the source says so, and it can stay marked or be unmarked.
 */
export function declaringMarked(source: CopySource, database: Database): CopySource {
  return Object.freeze({
    ...source,
    async connection(at: Parameters<CopySource['connection']>[0]) {
      const found = await source.connection(at)
      // Only a database and an account with tables of its own leave marked tables out.
      if (found.kind !== 'FOUND' || (found.uncopyable === undefined && found.account !== true))
        return found
      const marked = await database.read(companyScope(at.companyId), (tx) =>
        tx
          .select({ source: lakeTable.sourceTable, label: lakeTable.label })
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
      const unlisted = marked
        .filter((table) => !listed.has(table.source))
        .flatMap((table) => markedOf(source, found, table) ?? [])
      return { ...found, tables: [...found.tables, ...unlisted] }
    },
  })
}
