import type { LabComparisonId, LabDraft } from '@conexus/contracts'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ChevronRightIcon } from 'lucide-react'
import { motion, useReducedMotion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { useStagger } from '../../../brand/motion.ts'
import { PageHeader } from '../../../components/page-header.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../lib/cn.ts'
import { dayAndMonth } from '../../../lib/dates.ts'
import { sentenceOf } from '../../../lib/hub.ts'
import { comparisonQuery, comparisonsQuery, questionSetQuery } from '../api/queries.ts'
import type { Tone } from '../utils/sentence.ts'
import { changeOf, costOf, rowSentenceOf, toneOf } from '../utils/sentence.ts'
import { NoComparison } from './no-comparison.tsx'

const TONES: Record<Tone, string> = {
  good: 'bg-success',
  bad: 'bg-danger',
  running: 'bg-accent-from',
  quiet: 'bg-line-strong',
}

/** A comparison's colour; a running one sends a ring out (`run`). */
function Dot({ tone }: { tone: Tone }) {
  const still = useReducedMotion()
  return (
    <span aria-hidden="true" className="relative grid size-3 flex-none place-items-center">
      {tone === 'running' && !still && (
        <motion.span
          className={cn('absolute inset-0 rounded-pill', TONES[tone])}
          animate={{ scale: [1, 2.2], opacity: [0.5, 0] }}
          transition={{ duration: 1.4, repeat: Number.POSITIVE_INFINITY }}
        />
      )}
      <span className={cn('size-2.5 rounded-pill', TONES[tone])} />
    </span>
  )
}

type Listed = { comparisonId: LabComparisonId; createdAt: Date; draft: LabDraft | undefined }

function ComparisonRow({ comparisonId, createdAt, draft, index }: Listed & { index: number }) {
  const comparison = useQuery(comparisonQuery(comparisonId))
  const stagger = useStagger(index)
  const cost = comparison.data && costOf(comparison.data)
  const about = [changeOf(draft), dayAndMonth(createdAt.toISOString())].filter(Boolean)
  return (
    <motion.li {...stagger} className="border-t border-line first:border-t-0">
      <Link
        to="/operations/lab/$comparisonId"
        params={{ comparisonId }}
        className="group flex min-h-row-table items-center gap-md px-md py-md hover:bg-surface-3"
      >
        <Dot tone={comparison.data ? toneOf(comparison.data) : 'quiet'} />
        <span className="flex min-w-0 flex-1 flex-col">
          {comparison.data ? (
            <span className="text-label">{rowSentenceOf(comparison.data)}</span>
          ) : comparison.error ? (
            <span className="text-label">{sentenceOf(comparison.error)}</span>
          ) : (
            <Skeleton className="w-64 max-w-full" />
          )}
          <span className="text-fact text-text-2">{about.join(' · ')}</span>
        </span>
        {cost !== undefined && (
          <span className="flex-none text-fact text-text-2 tabular-nums max-sm:hidden">{cost}</span>
        )}
        <ChevronRightIcon className="size-4 flex-none text-text-2" />
      </Link>
    </motion.li>
  )
}

/** The Lab: its comparisons, newest first. */
export function ComparisonsPage() {
  const { t } = useTranslation('lab')
  const { data: comparisons } = useSuspenseQuery(comparisonsQuery)
  const set = useQuery(questionSetQuery)
  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-lg">
      <PageHeader
        title={set.data?.name ?? t('title')}
        description={
          set.data && <p className="text-text-2">{t('questions', { count: set.data.questions })}</p>
        }
      />
      {comparisons.length === 0 ? (
        <NoComparison sentence={t('empty')} />
      ) : (
        <div className="overflow-hidden rounded-card bg-raised shadow-1">
          <ul aria-label={t('comparisons')}>
            {comparisons.map((one, index) => (
              <ComparisonRow key={one.comparisonId} {...one} index={index} />
            ))}
          </ul>
        </div>
      )}
    </section>
  )
}
