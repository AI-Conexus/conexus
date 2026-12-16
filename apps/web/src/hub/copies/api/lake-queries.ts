import type { CompanyId, LakeLayer, LakeTableId, LakeTableSummary } from '@conexus/hub-api'
import {
  createLakeFolder,
  listLakeFolders,
  listLakeTableRuns,
  listLakeTables,
  readCompanyData,
} from '@conexus/hub-api'
import { queryOptions } from '@tanstack/react-query'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'

const WHILE_RUNNING = 5_000
/** The copies' clock opens a round at its time; the screen asks this long after. */
const AFTER_DUE = 5_000
/** How long past a copy's time the screen goes on asking, for a round the Hub is late to open. */
const LATE_FOR = 120_000

/**
 * When Dados reads its list again: every 5 s while a round runs, else just after the earliest
 * copy's next time, so an open page sees the clock's round begin. With nothing scheduled it asks
 * nothing, and a hidden tab asks nothing either (TanStack's `refetchIntervalInBackground`), so a
 * page left open adds no reads between rounds (data D27).
 */
function nextReadIn(tables: readonly LakeTableSummary[], now: number): number | false {
  if (tables.some((table) => table.lastRun?.outcome === 'RUNNING')) return WHILE_RUNNING
  const waits = tables.flatMap(({ next }) => {
    if (next === null) return []
    const due = Date.parse(next)
    if (now < due + AFTER_DUE) return [due + AFTER_DUE - now]
    return now < due + LATE_FOR ? [WHILE_RUNNING] : []
  })
  return waits.length === 0 ? false : Math.min(...waits)
}

/** The company's lake tables of the connections the person reads, followed as `nextReadIn` says (web W12): Dados and the tree read it. */
export function lakeTablesListQuery(companyId: CompanyId) {
  return queryOptions({
    ...hubQuery(listLakeTables, { params: { companyId } }),
    refetchInterval: (query) => nextReadIn(query.state.data ?? [], Date.now()),
  })
}

/** The folders of one layer that the person reaches: the tree and the layer's lists read it. */
export function lakeFoldersQuery(companyId: CompanyId, layer: LakeLayer) {
  return hubQuery(listLakeFolders, { params: { companyId, layer } })
}

export const sendLakeFolder = hubMutation(createLakeFolder)

/** Above the 30 s the Hub gives a screen's query, so the Hub's answer is the one that arrives. */
const READ_DEADLINE_MS = 40_000
/** A read costs a query of the lake, a line in the data log and one of the 30 a minute. */
const ROWS_STAY_FOR = 60_000

const readRows = hubMutation(readCompanyData, { deadlineMs: READ_DEADLINE_MS })

/** The first rows of one table (`<layer>.<name>`), by the TABLE read the Explorer also makes. */
export function tableRowsQuery(companyId: CompanyId, table: string) {
  return queryOptions({
    queryKey: [readCompanyData.id, { params: { companyId } }, table],
    queryFn: () => readRows.mutationFn({ params: { companyId }, body: { kind: 'TABLE', table } }),
    staleTime: ROWS_STAY_FOR,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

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
