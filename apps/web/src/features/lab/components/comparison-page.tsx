import type { LabComparisonId } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon, CircleAlertIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { useRise } from '../../../brand/motion.ts'
import { PageHeader } from '../../../components/page-header.tsx'
import { comparisonQuery } from '../api/queries.ts'
import { sentenceOfComparison, supportLineOfComparison } from '../utils/sentence.ts'
import { Cockpit } from './cockpit.tsx'
import { Verdict } from './verdict.tsx'
import { WrongAnswers } from './wrong-answers.tsx'

/** One comparison: running, or how it ended. */
export function ComparisonPage({ comparisonId }: { comparisonId: LabComparisonId }) {
  const { t } = useTranslation('lab')
  const { data: comparison } = useSuspenseQuery(comparisonQuery(comparisonId))
  const running = comparison.state === 'running'
  const rise = useRise()
  const head = (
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
  )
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
        title={running ? t('runningTitle') : t('setTitle')}
      />
      {comparison.state === 'finished' ? (
        <>
          <Verdict comparison={comparison} />
          <WrongAnswers comparisonId={comparisonId} comparison={comparison} />
        </>
      ) : (
        <motion.div {...rise}>
          {comparison.state === 'running' || comparison.state === 'stopped' ? (
            <Cockpit comparison={comparison} head={head} />
          ) : (
            <div className="flex flex-col gap-md rounded-card bg-raised p-lg shadow-1">
              {head}
              {comparison.state === 'invalid' && <p className="text-text-2">{t('invalidWhy')}</p>}
              {comparison.state === 'failed' && comparison.code === 'RUN_FAILED' && (
                <p className="text-text-2">{supportLineOfComparison(comparisonId)}</p>
              )}
            </div>
          )}
        </motion.div>
      )}
    </section>
  )
}
