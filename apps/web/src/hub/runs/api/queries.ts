import type { CompanyId, DataRun, DataRuns } from '@conexus/hub-api'
import { DAY_ZONE, listDataRuns } from '@conexus/hub-api'
import { countedAs } from '@conexus/hub-api'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { hubQuery } from '../../../platform/hub.ts'

const WHILE_RUNNING = 5_000
/** A day with nothing open is read again this often, for the runs the clock starts. */
const WHILE_QUIET = 60_000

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

/** How many of today's runs failed, for the places that say it; 0 while unread or not asked. */
export function useFailedRuns(companyId: CompanyId, asked: boolean): number {
  const read = useQuery({ ...dataRunsQuery(companyId), enabled: asked })
  return read.data?.runs.filter((run) => countedAs(run) === 'failed').length ?? 0
}
