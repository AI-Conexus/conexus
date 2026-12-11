import type { CatalogTable, CompanyId, ReadAnswer } from '@conexus/hub-api'
import {
  deleteSavedQuery,
  describeCompanyData,
  listLakeTables,
  listSavedQueries,
  listTreatedTables,
  readCompanyData,
  saveQuery,
} from '@conexus/hub-api'
import { mutationOptions, queryOptions, useQuery } from '@tanstack/react-query'
import { useTranslation } from 'react-i18next'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'
import { FALLBACK, textOf } from '../../../platform/i18n.ts'
import { useMay } from '../utils/may.ts'

/** Above the 30 s the Hub gives a screen's query, so the Hub's answer is the one that arrives. */
const READ_DEADLINE_MS = 40_000
/** A read costs a query of the lake, a line in the data log and one of the 30 a minute. */
const ROWS_STAY_FOR = 60_000

const read = hubMutation(readCompanyData, { deadlineMs: READ_DEADLINE_MS })

/** The lake tables the person reads: the Explorer lists them and each Explorar asks them. */
export function catalogQuery(companyId: CompanyId) {
  return queryOptions(hubQuery(describeCompanyData, { params: { companyId } }))
}

/**
 * The catalog names each table in Portuguese, the language the agents read. In another language the
 * name its connector declares comes from the copied and treated lists, by the catalog's own table
 * name. A table neither list names keeps the catalog's.
 */
export function useShownTables(companyId: CompanyId, tables: readonly CatalogTable[]) {
  const enabled = useTranslation().i18n.language !== FALLBACK
  const { proposeTreatment } = useMay()
  const copied = useQuery({ ...hubQuery(listLakeTables, { params: { companyId } }), enabled })
  const treated = useQuery({
    ...hubQuery(listTreatedTables, { params: { companyId } }),
    // The Hub refuses this list to whoever may not propose a treatment.
    enabled: enabled && proposeTreatment,
  })
  const names = new Map<string, string>()
  if (enabled) {
    for (const one of copied.data ?? []) names.set(`bronze.${one.name}`, textOf(one.label))
    for (const one of treated.data?.tables ?? []) {
      if (one.layer === 'silver') names.set(`silver.${one.name}`, textOf(one.label))
    }
  }
  return {
    // Only the first answer holds the screen: a failed read goes back to pending when it is asked
    // again, and holding then would throw away what the person typed. A disabled read still reports
    // loading while another piece asks for the same list, so Portuguese never holds.
    naming: enabled && [copied, treated].some((read) => read.isLoading && !read.isFetched),
    tables: tables.map((table) => ({ ...table, label: names.get(table.table) ?? table.label })),
  }
}

/** The first rows of one table of the catalog. The Hub reads by POST, so the key is written here. */
export function firstRowsQuery(companyId: CompanyId, table: string) {
  return queryOptions({
    queryKey: [readCompanyData.id, { params: { companyId }, table }],
    queryFn: () => read.mutationFn({ params: { companyId }, body: { kind: 'TABLE', table } }),
    staleTime: ROWS_STAY_FOR,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

type Ran = { answer: ReadAnswer; ms: number }

/** One query, with how long the browser waited for it. It reads, so it leaves the cache as it was. */
export function runQueryMutation(companyId: CompanyId) {
  return mutationOptions({
    mutationKey: read.mutationKey,
    meta: { keepCache: true },
    mutationFn: async (sql: string): Promise<Ran> => {
      const started = performance.now()
      const answer = await read.mutationFn({
        params: { companyId },
        body: { kind: 'QUERY', sql },
      })
      return { answer, ms: performance.now() - started }
    },
  })
}

export function savedQueriesQuery(companyId: CompanyId) {
  return queryOptions(hubQuery(listSavedQueries, { params: { companyId } }))
}

// A saved query is no table's row: the write keeps the cache, so the lake is not read again, and
// its screen reads the list again.
export function saveQueryMutation(companyId: CompanyId) {
  const write = hubMutation(saveQuery)
  return mutationOptions({
    ...write,
    mutationKey: [...write.mutationKey, companyId],
    meta: { keepCache: true },
  })
}

export function deleteSavedQueryMutation(companyId: CompanyId) {
  const write = hubMutation(deleteSavedQuery)
  return mutationOptions({
    ...write,
    mutationKey: [...write.mutationKey, companyId],
    meta: { keepCache: true },
  })
}
