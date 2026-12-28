import type { LabComparisonId } from '@conexus/contracts'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { useTranslation } from 'react-i18next'
import { List, Row, rowBody } from '../../../components/list.tsx'
import { PageHeader } from '../../../components/page-header.tsx'
import { Empty } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { dayAndMonth } from '../../../lib/dates.ts'
import { sentenceOf } from '../../../lib/hub.ts'
import { comparisonQuery, comparisonsQuery } from '../api/queries.ts'
import { costOf, sentenceOfComparison } from '../utils/sentence.ts'

function ComparisonRow({ comparisonId, createdAt }: { comparisonId: LabComparisonId; createdAt: Date }) {
  const comparison = useQuery(comparisonQuery(comparisonId))
  const cost = comparison.data && costOf(comparison.data)
  return (
    <Row>
      <Link to="/operations/lab/$comparisonId" params={{ comparisonId }} className={rowBody({ kind: 'link' })}>
        <span className="flex min-w-0 flex-col gap-xs">
          {comparison.data ? (
            <span className="text-label">{sentenceOfComparison(comparison.data)}</span>
          ) : comparison.error ? (
            <span className="text-label">{sentenceOf(comparison.error)}</span>
          ) : (
            <Skeleton className="w-64 max-w-full" />
          )}
          <span className="text-fact text-text-2">{dayAndMonth(createdAt.toISOString())}</span>
        </span>
        {cost !== undefined && (
          <span className="flex-none text-fact text-text-2 tabular-nums max-sm:hidden">{cost}</span>
        )}
      </Link>
    </Row>
  )
}

/** The Lab: its comparisons, newest first. */
export function ComparisonsPage() {
  const { t } = useTranslation('lab')
  const { data: comparisons } = useSuspenseQuery(comparisonsQuery)
  return (
    <section className="flex flex-col gap-lg">
      <PageHeader title={t('title')} />
      {comparisons.length === 0 ? (
        <Empty>{t('empty')}</Empty>
      ) : (
        <List>
          {comparisons.map((one) => (
            <ComparisonRow key={one.comparisonId} {...one} />
          ))}
        </List>
      )}
    </section>
  )
}
