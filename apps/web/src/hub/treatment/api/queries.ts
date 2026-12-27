import type {
  CompanyId,
  LakeFolder,
  LakeLayer,
  LakeTableName,
  TreatedTables,
  TreatmentModelId,
} from '@conexus/contracts'
import {
  approveTreatmentVersion,
  getMovedLakeTable,
  getTableMoveReach,
  getTreatmentModel,
  listLakeFolders,
  listLakeTables,
  listTableReaders,
  listTreatedTableRuns,
  listTreatedTables,
  moveLakeTable,
  proposeTreatment,
  proposeTreatmentVersion,
  runTreatmentNow,
  stopTreatmentRun,
} from '@conexus/contracts'
import { queryOptions, useQuery } from '@tanstack/react-query'
import { useFollowRun } from '../../../platform/follow-run.ts'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'

export function isOpen(run: TreatedTables['lastRun']): run is NonNullable<typeof run> & {
  state: 'STARTING' | 'RUNNING'
} {
  return run?.state === 'STARTING' || run?.state === 'RUNNING'
}

/** The company's treated and business tables, with the lake's recipe and the last run. `useTreatedTables` is the one reader that follows a run. */
export function treatedTablesQuery(companyId: CompanyId) {
  return queryOptions(hubQuery(listTreatedTables, { params: { companyId } }))
}

const OWN_WRITES: ReadonlySet<unknown> = new Set([runTreatmentNow.id])

/** The same read, read again every 5 s while a run is open, and for a bounded time after a Rodar agora of this browser (web W12). */
export function useTreatedTables(companyId: CompanyId, enabled = true) {
  const refetchInterval = useFollowRun<TreatedTables>(OWN_WRITES, (data) =>
    isOpen(data?.lastRun ?? null),
  )
  return useQuery({ ...treatedTablesQuery(companyId), refetchInterval, enabled })
}

/** The runs of one Prata or Ouro table, newest first (U6 #2231): the table page's Execuções. */
export function treatedTableRunsQuery(
  companyId: CompanyId,
  layer: 'silver' | 'gold',
  table: LakeTableName,
) {
  return queryOptions(hubQuery(listTreatedTableRuns, { params: { companyId, layer, table } }))
}

export function treatmentModelQuery(companyId: CompanyId, modelId: TreatmentModelId) {
  return queryOptions(hubQuery(getTreatmentModel, { params: { companyId, modelId } }))
}

/** The lake's tables, to link a table the SQL reads from the copy to its page. */
export function copiedTablesQuery(companyId: CompanyId) {
  return queryOptions(hubQuery(listLakeTables, { params: { companyId } }))
}

/** A layer's folders, for the choice of where a table goes. */
export function tableFoldersQuery(companyId: CompanyId, layer: LakeLayer) {
  return queryOptions(hubQuery(listLakeFolders, { params: { companyId, layer } }))
}

/** The treatments a move of the table rewrites. */
export function tableReadersQuery(companyId: CompanyId, layer: LakeLayer, table: LakeTableName) {
  return queryOptions(hubQuery(listTableReaders, { params: { companyId, layer, table } }))
}

/** Who stops and who starts reading the table if it moves into `folder` (null: the layer's top). */
export function tableMoveReachQuery(
  companyId: CompanyId,
  layer: LakeLayer,
  table: LakeTableName,
  folder: LakeFolder | null,
) {
  return queryOptions(
    hubQuery(getTableMoveReach, {
      params: { companyId, layer, table },
      query: folder === null ? {} : { folder },
    }),
  )
}

/** The name a Prata or Ouro table has now, when a move renamed the one an old address names (#2136). */
export function movedTableQuery(companyId: CompanyId, layer: LakeLayer, table: LakeTableName) {
  return queryOptions(hubQuery(getMovedLakeTable, { params: { companyId, layer, table } }))
}

export const sendTableMove = hubMutation(moveLakeTable)
export const sendTreatmentRun = hubMutation(runTreatmentNow)
export const sendTreatmentStop = hubMutation(stopTreatmentRun)
export const sendProposal = hubMutation(proposeTreatment)
export const sendVersion = hubMutation(proposeTreatmentVersion)
export const sendApproval = hubMutation(approveTreatmentVersion)
