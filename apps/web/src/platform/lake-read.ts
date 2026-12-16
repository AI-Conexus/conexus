import type { CompanyId, ReadAnswer } from '@conexus/hub-api'
import { readCompanyData } from '@conexus/hub-api'
import { queryOptions } from '@tanstack/react-query'
import { hubMutation } from './hub.ts'
import { i18n } from './i18n.ts'

/** Above the 30 s the Hub gives a screen's query, so the Hub's answer is the one that arrives. */
const READ_DEADLINE_MS = 40_000
/** A read costs a query of the lake, a line in the data log and one of the 30 a minute. */
const ROWS_STAY_FOR = 60_000

/** One read of the company's lake: the first rows of a table, or a query. */
export const lakeRead = hubMutation(readCompanyData, { deadlineMs: READ_DEADLINE_MS })

/**
 * The first rows of one table (`<layer>.<name>`): the Explorer and the table page read them by this
 * one key, so the same table costs one of the 30 reads a minute. The Hub reads by POST, so the key
 * is written here.
 */
export function firstRowsQuery(companyId: CompanyId, table: string) {
  return queryOptions({
    queryKey: [readCompanyData.id, { params: { companyId }, table }],
    queryFn: () => lakeRead.mutationFn({ params: { companyId }, body: { kind: 'TABLE', table } }),
    staleTime: ROWS_STAY_FOR,
    refetchOnWindowFocus: false,
    refetchOnReconnect: false,
  })
}

/** An answer of the lake that brought no rows. */
export type Refused = Exclude<ReadAnswer, { kind: 'ROWS' }>
/** The read the answer is for: each stops at its own time. */
export type Verb = 'TABLE' | 'QUERY'

type Say = (answer: Refused, verb: Verb) => string

const other: Say = () => i18n.t('explorer:refusal.other')
const unreachable: Say = () => i18n.t('explorer:refusal.unreachable')

const SENTENCE: { [Kind in Refused['kind']]: Say } = {
  NOT_IN_CATALOG: () => i18n.t('explorer:refusal.notInCatalog'),
  QUERY_REFUSED: (answer) =>
    answer.kind === 'QUERY_REFUSED'
      ? i18n.t('explorer:refusal.queryRefused', { reason: answer.message })
      : other(answer, 'QUERY'),
  DEADLINE: (_, verb) =>
    verb === 'TABLE'
      ? i18n.t('explorer:refusal.tableDeadline')
      : i18n.t('explorer:refusal.queryDeadline'),
  BUSY: () => i18n.t('explorer:refusal.busy'),
  LAKE_NOT_READY: () => i18n.t('explorer:refusal.notReady'),
  UNREACHABLE: unreachable,
  CATALOG_UNAVAILABLE: unreachable,
  TABLE_UNAVAILABLE: () => i18n.t('explorer:refusal.unrecorded'),
  // The kinds only a live read of a system answers; the lake never does.
  LIVE: other,
  NOT_GRANTED: other,
  REFUSED: other,
  AUTH_REFUSED: other,
  TOKEN_EXPIRED: other,
  UNREADABLE: other,
  NOT_IN_ROLE: other,
  CALLS_SPENT: other,
}

/** What a person reads for an answer of the lake that brought no rows. */
export function answerSentence(answer: Refused, verb: Verb): string {
  return SENTENCE[answer.kind](answer, verb)
}
