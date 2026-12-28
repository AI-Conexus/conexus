import type { LabComparison } from '@conexus/contracts'
import { LAB_MAXIMUM_USD } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { AnimatePresence, motion } from 'motion/react'
import type { ReactNode } from 'react'
import { useTranslation } from 'react-i18next'
import { useSwap } from '../../../brand/motion.ts'
import { CostGauge } from '../../../components/cost-gauge.tsx'
import type { Cell } from '../../../components/progress-cells.tsx'
import { ProgressCells } from '../../../components/progress-cells.tsx'
import { cn } from '../../../lib/cn.ts'
import type { Question } from '../api/queries.ts'
import { questionSetQuery } from '../api/queries.ts'
import { usd } from '../utils/sentence.ts'

type Unfinished = Extract<LabComparison, { state: 'running' | 'stopped' }>

function stateOf(outcome: Unfinished['scored'][number]['outcome'] | undefined): Cell['state'] {
  if (outcome === undefined) return 'waiting'
  if (outcome === 'error') return 'none'
  return outcome === 'right' ? 'right' : 'wrong'
}

/**
 * The questions' cells in the order they are asked, each with how the new version did. The stored
 * results come in the order they started; Mastra's listing of the set does not keep that order.
 */
function cellsOf(comparison: Unfinished, questions: readonly Question[]) {
  const asking = comparison.state === 'running' ? comparison.asking : null
  const started = new Set(comparison.scored.map((one) => one.itemId))
  if (asking !== null) started.add(asking)
  const inTurn = [
    ...started,
    ...questions.map((one) => one.itemId).filter((id) => !started.has(id)),
  ]
  const answers = new Map(
    comparison.scored.filter((one) => one.version === 'draft').map((one) => [one.itemId, one]),
  )
  return Array.from({ length: questions.length || comparison.total / 2 }, (_, at) => {
    const itemId = inTurn[at]
    const answered = itemId === undefined ? undefined : answers.get(itemId)
    const state = itemId === asking && asking !== null ? 'running' : stateOf(answered?.outcome)
    return { key: itemId ?? String(at), number: at + 1, state }
  })
}

/** A comparison that is running or stopped: what it cost and how far it got, question by question. */
export function Cockpit({ comparison, head }: { comparison: Unfinished; head: ReactNode }) {
  const { t } = useTranslation('lab')
  const set = useQuery(questionSetQuery)
  const questions = set.data?.items ?? []
  const cells = cellsOf(comparison, questions)
  const running = comparison.state === 'running'
  const asked = running ? questions.find((one) => one.itemId === comparison.asking) : undefined
  const swap = useSwap()
  const maximum = t('cockpit.maximum', { maximum: usd(LAB_MAXIMUM_USD) })
  // Before the first answer nothing was spent; after it, a missing price is said.
  const cost = comparison.answered === 0 ? 0 : comparison.costUsd
  const spent = cost === null ? t('cockpit.noPrice') : usd(cost)
  const right = cells.filter((cell) => cell.state === 'right').length
  const done = right + cells.filter((cell) => cell.state === 'wrong').length
  return (
    <div className="flex flex-col gap-md rounded-card bg-raised p-lg shadow-1">
      {head}
      <div className={cn('grid gap-md', running && 'md:grid-cols-2')}>
        <div
          className={cn(
            'flex flex-col items-center gap-sm rounded-object bg-canvas p-md shadow-ring',
            !running && 'md:w-full md:max-w-column md:justify-self-center',
          )}
        >
          <CostGauge
            share={(comparison.costUsd ?? 0) / LAB_MAXIMUM_USD}
            spent={spent}
            limit={maximum}
            label={t('cockpit.cost', { spent, maximum })}
          />
          <ProgressCells
            label={t('cockpit.questions')}
            cells={cells.map(({ key, number, state }) => ({
              ...{ key, state },
              label: t(`cockpit.cell.${state}`, { number }),
            }))}
          />
          <p className="self-start text-fact text-text-2">{t('cockpit.right', { right, done })}</p>
          {comparison.state === 'stopped' && comparison.why === 'interrupted' && (
            <p className="self-start text-label">
              {t('answers', { answered: comparison.answered, total: comparison.total })}
            </p>
          )}
        </div>
        {running && (
          <div className="flex min-w-0 flex-col gap-md rounded-object bg-raised p-md shadow-2">
            <AnimatePresence mode="wait" initial={false}>
              {asked && (
                <motion.p key={asked.itemId} {...swap} className="font-display text-heading">
                  {asked.asked}
                </motion.p>
              )}
            </AnimatePresence>
            <p className="text-text-2">{t('mayLeave')}</p>
          </div>
        )}
      </div>
    </div>
  )
}
