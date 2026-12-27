import type {
  CompanyId,
  Connection,
  ConnectionId,
  ConnectorEntry,
  LakeCatalog,
  LakeRun,
  LakeTablesOfConnection,
} from '@conexus/contracts'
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

type LastCopies = ReadonlyMap<ConnectionId, LakeRun | null | undefined>

export type ListedSource = Source & { tables: readonly CatalogTable[] | undefined }

/**
 * What the source says of these rounds: the latest that fell, else the latest. A round of new tables
 * alone does not speak for a table it left out.
 */
function summaryRun(runs: readonly LakeRun[]): LakeRun | null {
  const latest = runs.toSorted((a, b) => Date.parse(b.startedAt) - Date.parse(a.startedAt))
  return latest.find((run) => run.outcome === 'ERROR') ?? latest[0] ?? null
}

/** The source page's summary: its tables' rounds, and the connection's, which may fall after the lake took every table. */
export function summaryOfLake({ tables, lastRun }: LakeTablesOfConnection): LakeRun | null {
  const runs = tables.flatMap(({ copy }) => (copy.kind === 'MARKED' ? [copy.lastRun] : []))
  return summaryRun([...runs, lastRun].filter((run) => run !== null))
}

function runsOf(tables: readonly CatalogTable[]): LakeRun[] {
  return tables.flatMap(({ freshness }) => (freshness.kind === 'COPY' ? [freshness.run] : []))
}

/** Each copied connection's last round, for Integrações, which says what Fontes says (card #2425). */
export function useLastCopies(companyId: CompanyId): LastCopies {
  return new Map(useSources(companyId).sources.map((one) => [one.connection.id, one.lastRun]))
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
    return [{ connection, entry, tables, lastRun: tables && summaryRun(runsOf(tables)) }]
  })
  return { listed, copied, sources }
}
