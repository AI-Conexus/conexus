import type { CompanyId, Connection, ConnectorEntry, LakeCatalog, LakeRun } from '@conexus/hub-api'
import { useQuery } from '@tanstack/react-query'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { copyingEntry } from '../utils/data-systems.ts'
import { useMay } from '../utils/member.ts'
import { lakeCatalogQuery } from './lake-queries.ts'

/** A connection the lake can copy, with its connector and what its copy last did. */
export type Source = {
  connection: Connection
  entry: ConnectorEntry
  /** Undefined while the copy is unread; null when no round ran. */
  lastRun: LakeRun | null | undefined
}

type CatalogTable = LakeCatalog['tables'][number]

export type ListedSource = Source & { tables: readonly CatalogTable[] | undefined }

/** The latest round that reached any of the tables. */
function latestRun(tables: readonly CatalogTable[]): LakeRun | null {
  const runs = tables.flatMap(({ freshness }) => (freshness.kind === 'COPY' ? [freshness.run] : []))
  return runs.toSorted((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))[0] ?? null
}

/**
 * The connections whose system can be copied, for Fontes, its item's count and the Visão geral:
 * the connections and the one lake read, never one that asks a company's system.
 */
export function useSources(companyId: CompanyId, asked = true) {
  const may = useMay()
  const listed = useQuery({ ...connectionsQuery(companyId), enabled: asked })
  const copied = useQuery({ ...lakeCatalogQuery(companyId), enabled: asked })
  const sources: ListedSource[] = (listed.data?.connections ?? []).flatMap((connection) => {
    const entry = copyingEntry(connection, listed.data?.connectors ?? [])
    if (entry === undefined) return []
    const tables = copied.data?.tables.filter((table) => table.connection?.id === connection.id)
    // Who reads none of its tables does not see the source; who manages copies sees every one.
    if (!may.manageCopies && (tables === undefined || tables.length === 0)) return []
    return [{ connection, entry, tables, lastRun: tables && latestRun(tables) }]
  })
  return { listed, copied, sources }
}
