import type { LabComparison } from '@conexus/contracts'
import {
  ArrowDownRightIcon,
  ArrowUpRightIcon,
  DicesIcon,
  TrendingDownIcon,
  TrophyIcon,
} from 'lucide-react'
import { motion } from 'motion/react'
import { useTranslation } from 'react-i18next'
import { useCount, useGrow, useTurn } from '../../../brand/motion.ts'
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

function Bar({ name, value, max, shown, strong }: BarProps) {
  const grow = useGrow(max === 0 ? 0 : value / max)
  const counted = useCount(value)
  return (
    <div className="flex items-center gap-sm text-fact">
      <span className="w-16 flex-none truncate text-text-2">{name}</span>
      <span className="h-2.5 flex-1 overflow-hidden rounded-pill bg-surface-4">
        <motion.span
          {...grow}
          className={cn('block h-full origin-left', strong ? 'bg-text' : 'bg-line-strong')}
        />
      </span>
      <span className="w-20 flex-none text-right tabular-nums">{shown(counted)}</span>
    </div>
  )
}

type BarProps = {
  name: string
  value: number
  max: number
  shown: (value: number) => string
  strong?: boolean
}

/** One measure of both versions, with how far the new one moved and whether that is good. */
function Measure({ name, current, draft, max, upIsGood, shown }: MeasureProps) {
  const { t } = useTranslation('lab')
  const moved = current === 0 ? undefined : ((draft - current) / current) * 100
  const good = moved !== undefined && (upIsGood ? moved >= 0 : moved <= 0)
  const Arrow = moved !== undefined && moved < 0 ? ArrowDownRightIcon : ArrowUpRightIcon
  return (
    <div className="flex flex-col gap-xs">
      <div className="flex justify-between gap-sm text-label">
        <span>{name}</span>
        {moved !== undefined && moved !== 0 && (
          <span
            className={cn(
              'flex items-center gap-xs tabular-nums',
              good ? 'text-success-text' : 'text-danger-text',
            )}
          >
            <Arrow aria-hidden="true" className="size-3.5" />
            {t(good ? 'measure.better' : 'measure.worse', { percent: Math.round(Math.abs(moved)) })}
          </span>
        )}
      </div>
      <Bar name={t('version.current')} value={current} max={max} shown={shown} />
      <Bar name={t('version.draft')} value={draft} max={max} shown={shown} strong />
    </div>
  )
}

type MeasureProps = {
  name: string
  current: number
  draft: number
  max: number
  upIsGood: boolean
  shown: (value: number) => string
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
        <Measure
          name={t('measure.right')}
          current={share(baseline)}
          draft={share(candidate)}
          max={100}
          upIsGood
          shown={(value) => `${Math.round(value)}%`}
        />
        {baseline.costUsd !== null && candidate.costUsd !== null && (
          <Measure
            name={t('measure.cost')}
            current={baseline.costUsd}
            draft={candidate.costUsd}
            max={Math.max(baseline.costUsd, candidate.costUsd) * 1.15}
            upIsGood={false}
            shown={(value) => usd(value)}
          />
        )}
      </div>
    </div>
  )
}
