import type { ReadAnswer } from '@conexus/hub-api'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from '../../../components/ui/table.tsx'
import { dayAndHour } from '../../../platform/dates.ts'
import type { Verb } from '../utils/answer-sentence.ts'
import { answerSentence } from '../utils/answer-sentence.ts'

type Rows = Extract<ReadAnswer, { kind: 'ROWS' }>

/** The rows as the lake sent them; a cell with no value is empty. */
function RowsTable({ label, columns, rows }: Pick<Rows, 'columns' | 'rows'> & { label: string }) {
  return (
    <div className="max-h-96 overflow-y-auto rounded-object border border-transparent bg-raised shadow-1">
      <Table aria-label={label}>
        <TableHeader>
          <TableRow>
            {columns.map((column, at) => (
              // biome-ignore lint/suspicious/noArrayIndexKey: a query may name two columns alike.
              <TableHead key={at} className="font-mono">
                {column.name}
              </TableHead>
            ))}
          </TableRow>
        </TableHeader>
        <TableBody>
          {rows.map((row, at) => (
            // biome-ignore lint/suspicious/noArrayIndexKey: a row of a read has no identity.
            <TableRow key={at}>
              {row.map((cell, column) => (
                // biome-ignore lint/suspicious/noArrayIndexKey: a cell is its column's position.
                <TableCell key={column} className="tabular-nums">
                  {cell}
                </TableCell>
              ))}
            </TableRow>
          ))}
        </TableBody>
      </Table>
    </div>
  )
}

/**
 * One answer of the lake: its rows with when they were copied (and, for a query, how many and how
 * long), or the sentence of why there are none.
 */
export function Answer(props: {
  answer: ReadAnswer
  verb: Verb
  label: string
  ms?: number
  /** What a person may do with the rows, over them. */
  actions?: ReactNode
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
        <>
          {props.actions && (
            <div className="flex flex-wrap justify-end gap-md">{props.actions}</div>
          )}
          <RowsTable label={props.label} columns={answer.columns} rows={answer.rows} />
        </>
      )}
      {answer.more && <p className="text-text-2">{t('result.cut')}</p>}
    </div>
  )
}
