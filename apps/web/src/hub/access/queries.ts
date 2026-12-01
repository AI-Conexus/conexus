import type { CompanyId } from '@conexus/hub-api'
import {
  listDataGrants,
  listLakeTables,
  listTreatedTables,
  setConnectionAccess,
  setLakeAccess,
} from '@conexus/hub-api'
import { hubMutation, hubQuery } from '../../platform/hub.ts'

/** Every grant of data of the company, by target, for an owner or an administrator. */
export function dataGrantsQuery(companyId: CompanyId) {
  return hubQuery(listDataGrants, { params: { companyId } })
}

/** The copied tables, the `current` layer: an owner and an administrator read every one. */
export function copiedTablesQuery(companyId: CompanyId) {
  return hubQuery(listLakeTables, { params: { companyId } })
}

/** The `tratado` and `negocio` tables. */
export function treatedTablesQuery(companyId: CompanyId) {
  return hubQuery(listTreatedTables, { params: { companyId } })
}

export const sendConnectionAccess = hubMutation(setConnectionAccess)
export const sendLakeAccess = hubMutation(setLakeAccess)
