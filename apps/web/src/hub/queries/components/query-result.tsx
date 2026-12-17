import type { CompanyId, ReadAnswer, SavedQuery } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { DataGrid } from '../../../components/data-grid.tsx'
import { Empty } from '../../../components/states.tsx'
import { Alert } from '../../../components/ui/alert.tsx'
import { buttonVariants } from '../../../components/ui/button.tsx'
import { cn } from '../../../platform/cn.ts'
import { clockOf, lengthText } from '../../../platform/dates.ts'
import { answerSentence } from '../../../platform/lake-read.ts'

type Rows = Extract<ReadAnswer, { kind: 'ROWS' }>

/** The rows a query brought as the grid of the table page, with the foot the approved capture draws. */
function Grid({ rows, ms }: { rows: Rows; ms: number }) {
  const { t, i18n } = useTranslation('queries')
  const seconds = new Intl.NumberFormat(i18n.language, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  const copiedAt = rows.copiedAt
  return (
    <div className="flex max-h-128 min-h-0 min-w-0 flex-col overflow-hidden rounded-object bg-raised shadow-1">
      <DataGrid
        label={t('result.label')}
        columns={rows.columns}
        rows={rows.rows}
        total={null}
        size={[
          t('result.rows', { count: rows.rows.length }),
          t('result.seconds', { seconds: seconds.format(ms / 1000) }),
        ].join(' · ')}
        freshness={
          copiedAt === null
            ? t('result.copyUnknown')
            : t('result.age', { age: lengthText(copiedAt, new Date().toISOString()) })
        }
        written={copiedAt === null ? null : clockOf(copiedAt)}
        more={rows.more ? <span>{t('result.cut')}</span> : null}
        onSelect={() => undefined}
      />
    </div>
  )
}

/** What the lake answered: its rows in the grid, or the sentence of why there are none. */
export function Answered({ answer, ms }: { answer: ReadAnswer; ms: number }) {
  const { t } = useTranslation('queries')
  if (answer.kind !== 'ROWS') {
    return <Alert tone="danger">{answerSentence(answer, 'QUERY')}</Alert>
  }
  if (answer.rows.length === 0) return <Empty>{t('result.empty')}</Empty>
  return <Grid rows={answer} ms={ms} />
}

/** Before the first run: what to do, and the saved queries to start from. */
export function Waiting(props: { companyId: CompanyId; saved: readonly SavedQuery[] }) {
  const { t } = useTranslation('queries')
  return (
    <div className="flex flex-col items-center gap-sm px-lg py-2xl text-center">
      <p className="font-medium text-text">{t('waiting.title')}</p>
      <p className="max-w-message text-text-2">{t('waiting.body')}</p>
      <ul className="flex flex-wrap justify-center gap-sm">
        {props.saved.slice(0, 2).map((query) => (
          <li key={query.id}>
            <Link
              from="/$company"
              to="/$company/data/queries"
              search={{ saved: query.id }}
              className={cn(
                buttonVariants(),
                'h-auto min-h-control max-w-full py-xs whitespace-normal wrap-anywhere',
              )}
            >
              {query.name}
            </Link>
          </li>
        ))}
      </ul>
    </div>
  )
}
