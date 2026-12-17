import type { ReadAnswer } from '@conexus/hub-api'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { dayAndHour } from '../../../platform/dates.ts'
import type { Verb } from '../../../platform/lake-read.ts'
import { answerSentence } from '../../../platform/lake-read.ts'
import type { Rows } from './rows-table.tsx'
import { RowsTable } from './rows-table.tsx'

/**
 * One answer of the lake: its rows with when they were copied (and, for a query, how many and how
 * long), or the sentence of why there are none.
 */
export function Answer(props: {
  answer: ReadAnswer
  verb: Verb
  label: string
  ms?: number
  /** How the rows show, when not as the plain table. */
  show?: (rows: Rows) => ReactNode
}) {
  const { answer, ms } = props
  const { t, i18n } = useTranslation('explorer')
  if (answer.kind !== 'ROWS') {
    return <Alert tone="danger">{answerSentence(answer, props.verb)}</Alert>
  }
  const seconds = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  const facts = [
    ...(ms === undefined
      ? []
      : [
          t('result.rows', { count: answer.rows.length }),
          t('result.seconds', { seconds: seconds.format(ms / 1000) }),
        ]),
    answer.copiedAt === null
      ? t('result.copyUnknown')
      : t('result.copied', { when: dayAndHour(answer.copiedAt) }),
  ]
  return (
    <div className="flex min-w-0 flex-col gap-sm">
      <p className="text-text-2 tabular-nums">{facts.join(' · ')}</p>
      {answer.rows.length === 0 ? (
        <Empty>{t('result.empty')}</Empty>
      ) : (
        (props.show?.(answer) ?? <RowsTable label={props.label} rows={answer} />)
      )}
      {answer.more && <p className="text-text-2">{t('result.cut')}</p>}
    </div>
  )
}
