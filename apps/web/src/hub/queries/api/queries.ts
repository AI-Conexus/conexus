import type { CompanyId, ReadAnswer } from '@conexus/contracts'
import { deleteSavedQuery, listOwnQueries, listSavedQueries, saveQuery } from '@conexus/contracts'
import { mutationOptions, queryOptions } from '@tanstack/react-query'
import { hubMutation, hubQuery } from '../../../platform/hub.ts'
import { lakeRead } from '../../../platform/lake-read.ts'

type Ran = { answer: ReadAnswer; ms: number }

/** The queries the person ran at this screen, as the Registro keeps them. */
export function ownQueriesQuery(companyId: CompanyId) {
  return queryOptions(hubQuery(listOwnQueries, { params: { companyId } }))
}

/**
 * One query, with how long the browser waited for it. It reads, so it leaves the cache as it was,
 * but for the recent ones: the Hub records the run, refused or not, before it answers.
 */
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
    onSettled: (_ran, _failure, _sql, _held, { client }) =>
      client.invalidateQueries({ queryKey: ownQueriesQuery(companyId).queryKey }),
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
