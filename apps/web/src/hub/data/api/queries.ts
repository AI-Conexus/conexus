import type { CompanyId, ConnectionId, DataReadFilters } from '@conexus/contracts'
import {
  exportDataReads,
  listAdminEntries,
  listDataReads,
  listSourceReaders,
} from '@conexus/contracts'
import { mutationOptions } from '@tanstack/react-query'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'

/** One page of the company's Registro de dados under the filters of the address. */
export function dataReadsQuery(
  companyId: CompanyId,
  filters: DataReadFilters,
  page: string | undefined,
) {
  return hubQuery(listDataReads, { params: { companyId }, query: { ...filters, page } })
}

/** Who read what came from a connection in the last week: an owner's or an administrator's. */
export function sourceReadersQuery(companyId: CompanyId, connectionId: ConnectionId) {
  return hubQuery(listSourceReaders, { params: { companyId, connectionId } })
}

/** One page of the company's administration record, which only its owner reads. */
export function adminEntriesQuery(companyId: CompanyId, page: string | undefined) {
  return hubQuery(listAdminEntries, { params: { companyId }, query: { page } })
}

/** The reads of a period for the file: a read, so it leaves the cache as it is (web W12). */
export const exportReads = mutationOptions({
  ...hubMutation(exportDataReads),
  meta: { keepCache: true },
})
