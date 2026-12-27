import type {
  CompanyId,
  LakeCatalog,
  LakeLayer,
  LakeTableId,
  LakeTableName,
  LakeTableSummary,
} from '@conexus/contracts'
import {
  createLakeFolder,
  getLakeTable,
  listLakeCatalog,
  listLakeFolders,
  listLakeTableRuns,
  listLakeTables,
} from '@conexus/contracts'
import { queryOptions } from '@tanstack/react-query'
import { WHILE_QUIET, WHILE_RUNNING } from '../../../platform/follow-run.ts'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'

/** The copies' clock opens a round at its time; the screen asks this long after. */
const AFTER_DUE = 5_000
/** How long past a copy's time the screen goes on asking, for a round the Hub is late to open. */
const LATE_FOR = 120_000

/**
 * When Dados reads again: every 5 s while a round runs, just after the earliest copy's next time,
 * and every 60 s with neither, so an open page sees what starts meanwhile: the clock's round, a
 * treatment, another person's ask. A hidden tab asks nothing (TanStack's
 * `refetchIntervalInBackground`), so a page nobody looks at adds no reads (data D27).
 */
function nextReadIn(
  tables: readonly Readonly<{ running: boolean; next: string | null }>[],
  now: number,
): number {
  if (tables.some((table) => table.running)) return WHILE_RUNNING
  const waits = tables.flatMap(({ next }) => {
    if (next === null) return []
    const due = Date.parse(next)
    if (now < due + AFTER_DUE) return [due + AFTER_DUE - now]
    return now < due + LATE_FOR ? [WHILE_RUNNING] : []
  })
  return Math.min(WHILE_QUIET, ...waits)
}

/** The company's lake tables of the connections the person reads, followed as `nextReadIn` says (web W12): Dados and the tree read it. */
export function lakeTablesListQuery(companyId: CompanyId) {
  return queryOptions({
    ...hubQuery(listLakeTables, { params: { companyId } }),
    refetchInterval: (query) => nextReadIn((query.state.data ?? []).map(ofSummary), Date.now()),
  })
}

function ofSummary(table: LakeTableSummary) {
  return { running: table.lastRun?.outcome === 'RUNNING', next: table.next }
}

function ofCatalog(table: LakeCatalog['tables'][number]) {
  const running = table.freshness.kind === 'COPY' && table.freshness.run.outcome === 'RUNNING'
  return { running, next: table.next }
}

/** The lake the person reads, in one read: the tree, the layers, their folders and Visão geral. */
export function lakeCatalogQuery(companyId: CompanyId) {
  return queryOptions({
    ...hubQuery(listLakeCatalog, { params: { companyId } }),
    refetchInterval: (query) =>
      nextReadIn((query.state.data?.tables ?? []).map(ofCatalog), Date.now()),
  })
}

/** One table of the lake by its layer and name, as the person reads it: its facts and columns. */
export function lakeTableQuery(companyId: CompanyId, layer: LakeLayer, table: LakeTableName) {
  return queryOptions({
    ...hubQuery(getLakeTable, { params: { companyId, layer, table } }),
    refetchInterval: (query) => {
      const read = query.state.data
      if (read === undefined) return false
      // A treatment has no next time to wait for: its open run is what tells a reader to ask again.
      return read.treating ? WHILE_RUNNING : nextReadIn([ofCatalog(read)], Date.now())
    },
  })
}

/** The folders of one layer that the person reaches: the tree and the layer's lists read it. */
export function lakeFoldersQuery(companyId: CompanyId, layer: LakeLayer) {
  return hubQuery(listLakeFolders, { params: { companyId, layer } })
}

export const sendLakeFolder = hubMutation(createLakeFolder)

/**
 * The rounds of the copy that carried one table, read again every 5 s while one runs: in its own
 * answer, or as the list of Dados says (`running`), which is how a round it does not hold yet shows.
 */
export function lakeTableRunsQuery(companyId: CompanyId, tableId: LakeTableId, running: boolean) {
  return queryOptions({
    ...hubQuery(listLakeTableRuns, { params: { companyId, tableId } }),
    refetchInterval: (query) =>
      running || query.state.data?.some((run) => run.outcome === 'RUNNING') ? WHILE_RUNNING : false,
  })
}
