import type { CatalogTable, CompanyId, ReadAnswer } from '@conexus/hub-api'
import {
  deleteSavedQuery,
  describeCompanyData,
  listSavedQueries,
  saveQuery,
} from '@conexus/hub-api'
import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'
import { i18n, textOf } from '../../../platform/i18n.ts'
import { lakeRead } from '../../../platform/lake-read.ts'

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

type Ran = { answer: ReadAnswer; ms: number }

/** One query, with how long the browser waited for it. It reads, so it leaves the cache as it was. */
export function runQueryMutation(companyId: CompanyId) {
  return mutationOptions({
    mutationKey: lakeRead.mutationKey,
    meta: { keepCache: true },
    mutationFn: async (sql: string): Promise<Ran> => {
      const started = performance.now()
      const answer = await lakeRead.mutationFn({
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
