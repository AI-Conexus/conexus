import type { CompanyId, LakeLayer } from '@conexus/contracts'
import {
  listDataGrants,
  listLakeFolders,
  listLakeTables,
  listTreatedTables,
  setConnectionAccess,
  setLakeAccess,
} from '@conexus/contracts'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'

/** Every grant of data of the company, by target, for an owner or an administrator. */
export function dataGrantsQuery(companyId: CompanyId) {
  return hubQuery(listDataGrants, { params: { companyId } })
}

/** The copied tables, the `bronze` layer: an owner and an administrator read every one. */
export function copiedTablesQuery(companyId: CompanyId) {
  return hubQuery(listLakeTables, { params: { companyId } })
}

/** The `silver` and `gold` tables. */
export function treatedTablesQuery(companyId: CompanyId) {
  return hubQuery(listTreatedTables, { params: { companyId } })
}

/** One layer's folders, each with the tables directly in it: an owner and an administrator read every one. */
export function lakeFoldersQuery(companyId: CompanyId, layer: LakeLayer) {
  return hubQuery(listLakeFolders, { params: { companyId, layer } })
}

export const sendConnectionAccess = hubMutation(setConnectionAccess)
export const sendLakeAccess = hubMutation(setLakeAccess)
