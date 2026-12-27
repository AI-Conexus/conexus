import type {
  CompanyId,
  ConnectionId,
  LakeCopyRun,
  LakeTablesOfConnection,
} from '@conexus/contracts'
import {
  getLakeTablesOfConnection,
  listLakeCopyRuns,
  refreshLakeTables,
  runLakeCopy,
  setLakeCopy,
  stopLakeCopyRun,
} from '@conexus/contracts'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { useFollowRun } from '../../../platform/follow-run.ts'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'

/** A connection's tables. `useLakeTables` is the one reader that follows a round. */
export function lakeTablesQuery(companyId: CompanyId, connectionId: ConnectionId) {
  return queryOptions(
    hubQuery(getLakeTablesOfConnection, {
      params: { companyId, connectionId },
    }),
  )
}

function isRunning(lake: LakeTablesOfConnection | undefined): boolean {
  return lake?.lastRun?.outcome === 'RUNNING' || lake?.dictionary?.reading === true
}

const OWN_WRITES: ReadonlySet<unknown> = new Set([
  setLakeCopy.id,
  runLakeCopy.id,
  refreshLakeTables.id,
])

/**
 * The same read, read again every 5 s while a round of its copy or a reading of its dictionary runs,
 * and for a bounded time after a Salvar, a Rodar agora or a Ligar of this browser: the re-read the write makes can come before
 * the Hub opens the round (web W12).
 */
export function useLakeTables(companyId: CompanyId, connectionId: ConnectionId) {
  const refetchInterval = useFollowRun(OWN_WRITES, isRunning)
  return useQuery({
    ...lakeTablesQuery(companyId, connectionId),
    refetchInterval,
  })
}

function hasOpenRun(rounds: LakeCopyRun[] | undefined): boolean {
  return rounds?.some(({ run }) => run.outcome === 'RUNNING') ?? false
}

/** The rounds of a connection's copy, followed as its tables are. */
export function useLakeCopyRuns(companyId: CompanyId, connectionId: ConnectionId) {
  const refetchInterval = useFollowRun(OWN_WRITES, hasOpenRun)
  return useQuery({
    ...hubQuery(listLakeCopyRuns, { params: { companyId, connectionId } }),
    refetchInterval,
  })
}

export const sendLakeCopy = hubMutation(setLakeCopy)
export const sendLakeRun = hubMutation(runLakeCopy)
export const sendLakeStop = hubMutation(stopLakeCopyRun)
export const sendLakeRefresh = hubMutation(refreshLakeTables)
