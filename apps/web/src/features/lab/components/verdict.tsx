import type { LabComparison } from '@conexus/contracts'
import { DicesIcon, TrendingDownIcon, TrophyIcon } from 'lucide-react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { useTurn } from '../../../brand/motion.ts'
import { MeasureBars } from '../../../components/measure-bars.tsx'
import { cn } from '../../../lib/cn.ts'
import { finishedLines, leftOutOf, usd, verdictOf } from '../utils/sentence.ts'

type Finished = Extract<LabComparison, { state: 'finished' }>

const LOOK = {
  better: { Icon: TrophyIcon, tint: 'bg-success/16 text-success-text', words: 'text-success-text' },
  worse: {
    Icon: TrendingDownIcon,
    tint: 'bg-danger/16 text-danger-text',
    words: 'text-danger-text',
  },
  luck: { Icon: DicesIcon, tint: 'bg-warning/16 text-warning-text', words: 'text-warning-text' },
} as const

/** How far the new version moved a measure, and whether that is good. Nothing when it did not. */
function useChange(current: number, draft: number, upIsGood: boolean) {
  const { t } = useTranslation('lab')
  if (current === 0 || current === draft) return undefined
  const moved = ((draft - current) / current) * 100
  const good = upIsGood ? moved > 0 : moved < 0
  const percent = Math.round(Math.abs(moved))
  return { good, down: moved < 0, words: t(good ? 'measure.better' : 'measure.worse', { percent }) }
}

function share(score: Finished['baseline']): number {
  return score.answered === 0 ? 0 : (score.correct / score.answered) * 100
}

/** What a finished comparison says: the verdict, and both versions' right answers and cost. */
export function Verdict({ comparison }: { comparison: Finished }) {
  const { t } = useTranslation('lab')
  const turn = useTurn()
  const verdict = verdictOf(comparison)
  const { Icon, tint, words } = LOOK[verdict === 'luckier' ? 'luck' : verdict]
  const { counts, say } = finishedLines(comparison)
  const note = leftOutOf(comparison)
  const { baseline, candidate } = comparison
  const rightChange = useChange(share(baseline), share(candidate), true)
  const costChange = useChange(baseline.costUsd ?? 0, candidate.costUsd ?? 0, false)
  function both(current: number, draft: number, max: number, shown: (value: number) => string) {
    return [
      { name: t('version.current'), value: current, max, shown },
      { name: t('version.draft'), value: draft, max, shown, strong: true },
    ]
  }
  return (
    <div className="grid gap-lg rounded-card bg-raised p-lg shadow-1 md:grid-cols-2">
      <motion.div {...turn.block} className="flex flex-col items-start gap-sm">
        <motion.span
          {...turn.icon}
          className={cn('grid size-14 place-items-center rounded-card', tint)}
        >
          <Icon aria-hidden="true" className="size-7" />
        </motion.span>
        <p className="text-text-2">{counts}</p>
        <p role="status" className={cn('font-display text-heading', words)}>
          {say}
        </p>
        {note !== undefined && <p className="text-text-2">{note}</p>}
      </motion.div>
      <div className="flex flex-col justify-center gap-md">
        <MeasureBars
          name={t('measure.right')}
          change={rightChange}
          bars={both(share(baseline), share(candidate), 100, (value) => `${Math.round(value)}%`)}
        />
        {baseline.costUsd !== null && candidate.costUsd !== null && (
          <MeasureBars
            name={t('measure.cost')}
            change={costChange}
            bars={both(
              baseline.costUsd,
              candidate.costUsd,
              Math.max(baseline.costUsd, candidate.costUsd) * 1.15,
              usd,
            )}
          />
        )}
      </div>
    </div>
  )
}
