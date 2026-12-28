import type { LabComparisonId } from '@conexus/contracts'
import { useSuspenseQuery } from '@tanstack/react-query'
import { Link } from '@tanstack/react-router'
import { ArrowLeftIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { PageHeader } from '../../../components/page-header.tsx'
import { Card, CardContent } from '../../../components/ui/card.tsx'
import { comparisonQuery } from '../api/queries.ts'
import { useRise } from '../motion.ts'
import { leftOutOf, sentenceOfComparison } from '../utils/sentence.ts'

/** How many of the answers came, of all the comparison asks. */
function Progress({ answered, total }: { answered: number; total: number }) {
  return (
    <div
      role="progressbar"
      aria-valuemin={0}
      aria-valuemax={total}
      aria-valuenow={answered}
      className="h-2.5 overflow-hidden rounded-pill bg-surface-4"
    >
      <div
        className="h-full rounded-pill bg-text transition-all duration-move ease-enter"
        style={{ width: `${(answered / total) * 100}%` }}
      />
    </div>
  )
}

/** One comparison: running, or how it ended. */
export function ComparisonPage({ comparisonId }: { comparisonId: LabComparisonId }) {
  const { t } = useTranslation('lab')
  const { data: comparison } = useSuspenseQuery(comparisonQuery(comparisonId))
  const running = comparison.state === 'running'
  const note = leftOutOf(comparison)
  const rise = useRise()
  return (
    <section className="flex flex-col gap-lg">
      <PageHeader
        path={
          <Link to="/operations/lab" className="flex items-center gap-xs self-start text-label text-text-2 hover:text-text">
            <ArrowLeftIcon className="size-4" />
            {t('comparisons')}
          </Link>
        }
        title={running ? t('runningTitle') : t('comparisonTitle')}
      />
      <motion.div {...rise}>
        <Card className="items-stretch">
          <CardContent className="flex flex-col gap-md">
          <p role="status" className="text-title">
            {sentenceOfComparison(comparison)}
          </p>
          {note !== undefined && <p className="text-text-2">{note}</p>}
          {comparison.state === 'invalid' && <p className="text-text-2">{t('invalidWhy')}</p>}
          {(comparison.state === 'running' || comparison.state === 'stopped') && (
            <Progress answered={comparison.answered} total={comparison.total} />
          )}
          {comparison.state === 'failed' && comparison.code === 'RUN_FAILED' && (
            <p className="text-text-2">
              {t('common:states.supportCode', { code: comparisonId })}
            </p>
          )}
          {running && <p className="text-text-2">{t('mayLeave')}</p>}
          </CardContent>
        </Card>
      </motion.div>
    </section>
  )
}
