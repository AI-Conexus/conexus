import type { CompanyId, DataRun, DataRuns } from '@conexus/contracts'
import { countedAs, DAY_ZONE, getDataRunLog, listDataRuns } from '@conexus/contracts'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { WHILE_QUIET, WHILE_RUNNING } from '../../../platform/follow-run.ts'
import { hubQuery } from '../../../platform/hub.ts'

const DAY = new Intl.DateTimeFormat('en-CA', { timeZone: DAY_ZONE })

/** Today as `listDataRuns` cuts it: the day in the copies' zone, `YYYY-MM-DD`. */
export function today(now = new Date()): string {
  return DAY.format(now)
}

function isOpen(run: DataRun): boolean {
  if (run.kind === 'copy') return run.run.outcome === 'RUNNING'
  return run.run.state === 'STARTING' || run.run.state === 'RUNNING'
}

/** The company's copies and treatment runs of today, followed while one is open (web W12). */
export function dataRunsQuery(companyId: CompanyId, day: string = today()) {
  return queryOptions({
    ...hubQuery(listDataRuns, { params: { companyId }, query: { day } }),
    refetchInterval: (query) => {
      const read: DataRuns | undefined = query.state.data
      return read?.runs.some(isOpen) ? WHILE_RUNNING : WHILE_QUIET
    },
  })
}

/** What a run's task wrote, read again while the run is open. */
export function runLogQuery(companyId: CompanyId, run: DataRun) {
  const runId = run.kind === 'copy' ? run.run.id : run.id
  return queryOptions({
    ...hubQuery(getDataRunLog, { params: { companyId, kind: run.kind, runId } }),
    refetchInterval: isOpen(run) ? WHILE_RUNNING : false,
  })
}

/** How many of today's runs failed, for the places that say it; null when the read did not come. */
export function useFailedRuns(companyId: CompanyId, asked: boolean): number | null {
  const read = useQuery({ ...dataRunsQuery(companyId), enabled: asked })
  if (asked && read.data === undefined && read.isError) return null
  return read.data?.runs.filter((run) => countedAs(run) === 'failed').length ?? 0
}
