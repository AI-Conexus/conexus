import type {
  CompanyId,
  LakeTableName,
  LakeTableSummary,
  LakeTableView,
  listConnections,
  TreatedTable,
} from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import type { z } from 'zod'
import { connectionsQuery } from '../../connectors/api/queries.ts'
import { connectorName } from '../../connectors/utils/connection-sentences.ts'
import { datedRun, datedTable } from '../../connectors/utils/connection-standing.ts'
import { useTreatedTables } from '../../transformation/api/queries.ts'
import { lakeTablesListQuery } from '../api/lake-queries.ts'
import { useMay } from '../utils/member.ts'
import { bronzeView, treatedView } from './table-page-parts.tsx'
import type { ListedView } from './table-page-view.ts'
import { bronzeReaders, factsView } from './table-page-view.ts'

/** A copy's page from the lists, or null until they hold it. */
function copiedView(read: {
  name: LakeTableName
  tables: readonly LakeTableSummary[] | undefined
  connections: z.infer<typeof listConnections.success.body> | undefined
  treated: readonly TreatedTable[] | undefined
  administers: boolean
}): ListedView | null {
  const { name, tables, connections, treated, administers } = read
  const copy = tables?.find((one) => one.name === name)
  if (copy === undefined || connections === undefined) return null
  const connection = connections.connections.find((one) => one.id === copy.connection.id)
  const named = tables?.filter((one) => one.connection.id === copy.connection.id) ?? []
  return bronzeView(
    { ...copy, lastRun: datedRun(copy.lastRun, connection) },
    named,
    connectorName(connections.connectors, copy.connection.connector),
    connection ?? null,
    administers ? named.length : null,
    treated === undefined ? null : bronzeReaders(copy, treated),
  )
}

/** A treatment's table from the lists, or null until they hold it. */
function processedView(read: {
  layer: 'silver' | 'gold'
  name: LakeTableName
  copies: readonly LakeTableSummary[] | undefined
  treated: readonly TreatedTable[] | undefined
}): ListedView | null {
  const { layer, name, copies, treated } = read
  const found = treated?.find((one) => one.layer === layer && one.name === name)
  if (found === undefined) return null
  const copy = found.layer === 'silver' ? copies?.find((one) => one.id === found.id) : undefined
  return treatedView(found, copy, treated ?? [])
}

/**
 * What the page reads beyond the table itself, and only when it shows: the copy's own list for a
 * Bronze table (its system, rounds and missing source) and the treatments' list for a treated one.
 * Who administers the layer reads it with the page; a Bronze reader, when a tab or the panel asks.
 */
export function useListed(companyId: CompanyId, table: LakeTableView, open: boolean) {
  const may = useMay()
  const { layer, name } = table
  const failed = factsView(table).failed
  const administers = layer === 'bronze' ? may.manageCopies : may.proposeTreatment
  const wanted = layer === 'bronze' ? administers || failed || open : administers
  const lake = useQuery({ ...lakeTablesListQuery(companyId), enabled: wanted })
  const connections = useQuery({
    ...connectionsQuery(companyId),
    enabled: wanted && layer === 'bronze',
  })
  // The Hub lists the treated tables only to who reads the treatments: to the rest, who reads a
  // Bronze table is not known.
  const treated = useTreatedTables(companyId, wanted && may.proposeTreatment)

  const needed = layer === 'bronze' ? [lake, connections] : [treated]
  const broken = wanted ? needed.filter((query) => query.isError) : []
  const retry = broken.length === 0 ? null : () => broken.forEach((query) => void query.refetch())
  const linked = connections.data?.connections.find((one) => one.id === table.connection?.id)
  return {
    /** The table's own read, dated as the lists are (card #2424). */
    table: datedTable(table, linked),
    view:
      layer === 'bronze'
        ? copiedView({
            name,
            tables: lake.data,
            connections: connections.data,
            treated: treated.data?.tables,
            administers: may.manageCopies,
          })
        : processedView({ layer, name, copies: lake.data, treated: treated.data?.tables }),
    // Who administers waits for the list, so the header never changes under them.
    holds: administers && needed.some((query) => query.isLoading),
    // The header of who administers is drawn from the list, so its failure takes the page. For
    // anyone else only a tab or the panel asked for it, and only those say it did not come.
    failed: administers ? retry : null,
    unread: administers ? null : retry,
  }
}
