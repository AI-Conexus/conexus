import type { CatalogTable, CompanyId, ReadAnswer } from '@conexus/hub-api'
import {
  deleteSavedQuery,
  describeCompanyData,
  listSavedQueries,
  readCompanyData,
  saveQuery,
} from '@conexus/hub-api'
import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'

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
 * Each table named in the screen's language. The catalog's `label` is the Portuguese the agents
 * read, and stays what a Portuguese screen shows.
 */
export function inScreenLanguage(tables: readonly CatalogTable[]): readonly CatalogTable[] {
  if (i18n.language !== 'en') return tables
  return tables.map((table) =>
    table.localizedLabel === null ? table : { ...table, label: textOf(table.localizedLabel) },
  )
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
