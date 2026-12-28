import type { LabComparisonId } from '@conexus/contracts'
import { useQuery, useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon, CircleAlertIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { useGrow, useRise } from '../../../brand/motion.ts'
import { PageHeader } from '../../../components/page-header.tsx'
import { comparisonQuery, questionSetQuery } from '../api/queries.ts'
import { sentenceOfComparison, supportLineOfComparison } from '../utils/sentence.ts'
import { Verdict } from './verdict.tsx'
import { WrongAnswers } from './wrong-answers.tsx'

/** How many of the answers came, of all the comparison asks. */
function Progress({ answered, total }: { answered: number; total: number }) {
  const grow = useGrow(answered / total)
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={answered}
      className="h-2.5 overflow-hidden rounded-pill bg-surface-4"
    >
      <motion.div {...grow} className="h-full origin-left bg-text" />
    </div>
  )
}

/** One comparison: running, or how it ended. */
export function ComparisonPage({ comparisonId }: { comparisonId: LabComparisonId }) {
  const { t } = useTranslation('lab')
  const { data: comparison } = useSuspenseQuery(comparisonQuery(comparisonId))
  const running = comparison.state === 'running'
  const rise = useRise()
  const set = useQuery(questionSetQuery)
  return (
    <section className="mx-auto flex w-full max-w-page flex-col gap-lg">
      <PageHeader
        path={
          <Link
            to="/operations/lab"
            className="flex items-center gap-xs self-start text-label text-text-2 hover:text-text"
          >
            <ArrowLeftIcon className="size-4" />
            {t('comparisons')}
          </Link>
        }
        title={running ? t('runningTitle') : (set.data?.name ?? t('comparisonTitle'))}
      />
      {comparison.state === 'finished' ? (
        <>
          <Verdict comparison={comparison} />
          <WrongAnswers comparisonId={comparisonId} comparison={comparison} />
        </>
      ) : (
        <motion.div {...rise}>
          <div className="flex flex-col gap-md rounded-card bg-raised p-lg shadow-1">
            <div className="flex items-start gap-md">
              {!running && (
                <span className="grid size-11 flex-none place-items-center rounded-object bg-surface-4">
                  <CircleAlertIcon aria-hidden="true" className="size-5 text-text-2" />
                </span>
              )}
              <p role="status" className="min-w-0 text-title">
                {sentenceOfComparison(comparison)}
              </p>
            </div>
            {comparison.state === 'invalid' && <p className="text-text-2">{t('invalidWhy')}</p>}
            {(comparison.state === 'running' || comparison.state === 'stopped') && (
              <>
                <p className="text-label">
                  {t('answers', { answered: comparison.answered, total: comparison.total })}
                </p>
                <Progress answered={comparison.answered} total={comparison.total} />
              </>
            )}
            {comparison.state === 'failed' && comparison.code === 'RUN_FAILED' && (
              <p className="text-text-2">{supportLineOfComparison(comparisonId)}</p>
            )}
            {running && <p className="text-text-2">{t('mayLeave')}</p>}
          </div>
        </motion.div>
      )}
    </section>
  )
}
