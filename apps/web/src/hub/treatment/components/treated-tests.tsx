import type { CompanyId, TestView, TreatedTable } from '@conexus/contracts'
import { CheckIcon, MinusIcon, TriangleAlertIcon } from 'lucide-react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { Empty, ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../platform/cn.ts'
import { useTreatedTables } from '../api/queries.ts'
import { levelName, resultText, ruleSentence } from '../utils/quality-sentences.ts'

/** The colour of a rule's line: that of its sign when it is broken, else the quiet one. */
function toneOf({ test, last }: TestView): string {
  if (last === null || last.outcome === 'PASS') return 'text-text-2'
  return test.level === 'BLOCK' ? 'text-danger-text' : 'text-warning-text'
}

/** The sign before a rule: kept, broken (red when it blocks, amber when it warns) or not yet run. */
function Sign({ view }: { view: TestView }) {
  const { test, last } = view
  if (last === null) return <MinusIcon className="size-4 shrink-0 text-text-2" aria-hidden="true" />
  if (last.outcome === 'PASS')
    return <CheckIcon className="size-4 shrink-0 text-success-text" aria-hidden="true" />
  return (
    <TriangleAlertIcon
      className={cn(
        'size-4 shrink-0',
        test.level === 'BLOCK' ? 'text-danger-text' : 'text-warning-text',
      )}
      aria-hidden="true"
    />
  )
}

function Line(props: { view: TestView; tables: readonly TreatedTable[] }) {
  const { t } = useTranslation('treatment')
  const { test, origin, last } = props.view
  const after = [
    levelName(test.level),
    ...(origin === 'MOLD' ? [t('tests.fromTemplate')] : []),
    resultText(test, last),
  ]
  return (
    <li className="flex items-start gap-sm">
      <span className="flex h-lh items-center">
        <Sign view={props.view} />
      </span>
      <span className="flex min-w-0 flex-wrap gap-x-sm">
        <span className="wrap-anywhere">{ruleSentence(test, props.tables)}</span>
        <span className={toneOf(props.view)}>{after.join(' · ')}</span>
      </span>
    </li>
  )
}

/**
 * The Qualidade tab's rules: each test of the table `is` finds as a sentence with its sign, its level and its last result. Nothing is
 * edited here; `action` is what an empty table offers.
 */
export function Tests(props: {
  companyId: CompanyId
  is: (table: TreatedTable) => boolean
  action?: ReactNode
}) {
  const { t } = useTranslation('treatment')
  const treated = useTreatedTables(props.companyId)
  if (treated.isPending) return <Skeleton className="h-24 w-full" />
  if (treated.isError) {
    return <ReadFailure text={t('readFailed')} onRetry={() => void treated.refetch()} />
  }
  const { lake, tables } = treated.data
  if (lake === 'OUTDATED') return <p className="font-medium">{t('outdatedLake')}</p>
  const tests = tables.find(props.is)?.tests ?? []
  if (tests.length === 0) {
    return (
      <div className="flex flex-col items-start gap-md">
        <Empty>{t('tests.noneOfTable')}</Empty>
        {props.action}
      </div>
    )
  }
  return (
    <ul
      aria-label={t('tests.rules')}
      className="flex flex-col gap-md rounded-card bg-raised px-md py-md shadow-1"
    >
      {tests.map((view) => (
        <Line key={view.test.id} view={view} tables={tables} />
      ))}
    </ul>
  )
}
