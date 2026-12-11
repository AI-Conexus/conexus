import type { ReadAnswer } from '@conexus/hub-api'
import { i18n } from '../../../platform/i18n.ts'

type Refused = Exclude<ReadAnswer, { kind: 'ROWS' }>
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
