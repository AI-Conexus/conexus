import type { CompanyId, ReadAnswer, SavedQuery } from '@conexus/hub-api'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { DataGrid, GridFoot } from '../../../components/data-grid.tsx'
import { Empty } from '../../../components/states.tsx'
import { Alert, AlertBox } from '../../../components/ui/alert.tsx'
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
    <>
      <DataGrid
        label={t('result.label')}
        columns={rows.columns}
        rows={rows.rows}
        onSelect={() => undefined}
      />
      <GridFoot
        className="justify-between border-line border-t px-lg py-sm md:px-xl"
        total={null}
        shown={rows.rows.length}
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
      />
    </>
  )
}

/** What the lake answered: its rows in the grid, or the sentence of why there are none. */
export function Answered({ answer, ms }: { answer: ReadAnswer; ms: number }) {
  const { t } = useTranslation('queries')
  if (answer.kind !== 'ROWS') {
    return (
      <div className="px-lg md:px-5">
        <AlertBox>
          <Alert tone="danger">{answerSentence(answer, 'QUERY')}</Alert>
        </AlertBox>
      </div>
    )
  }
  if (answer.rows.length === 0) {
    return (
      <div className="px-lg md:px-5">
        <Empty>{t('result.empty')}</Empty>
      </div>
    )
  }
  return <Grid rows={answer} ms={ms} />
}

const CELLS = Array.from({ length: 24 }, (_, at) => ({ id: `cell-${at}`, head: at < 6 }))

/** The shape of a result that is not here yet: a header row and three of cells, as the capture draws it. */
function GridGlyph() {
  return (
    <div
      aria-hidden="true"
      data-slot="grid-glyph"
      className="grid w-71 max-w-full grid-cols-6 gap-1"
    >
      {CELLS.map((cell) => (
        <span
          key={cell.id}
          className={cn('rounded-xs', 'h-2.5', cell.head ? 'bg-text-2/40' : 'bg-text-2/15')}
        />
      ))}
    </div>
  )
}

/** Before the first run: what to do, and the saved queries to start from, in the middle of the result's room. */
export function Waiting(props: { companyId: CompanyId; saved: readonly SavedQuery[] }) {
  const { t } = useTranslation('queries')
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-sm px-lg py-2xl text-center">
      <GridGlyph />
      <p className="mt-sm font-medium text-text">{t('waiting.title')}</p>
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
