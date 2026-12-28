import type { LabComparison, LabComparisonId } from '@conexus/contracts'
import { useQuery } from '@tanstack/react-query'
import { ChevronDownIcon } from 'lucide-react'
import { AnimatePresence, motion } from 'motion/react'
import { useState } from 'react'
import { useTranslation } from 'react-i18next'
import { useSlide, useUnfold } from '../../../brand/motion.ts'
import { AnswerMark } from '../../../components/answer-mark.tsx'
import { ReadFailure } from '../../../components/states.tsx'
import { Skeleton } from '../../../components/ui/skeleton.tsx'
import { cn } from '../../../lib/cn.ts'
import { sentenceOf, supportLineOf } from '../../../lib/hub.ts'
import type { Answered } from '../api/queries.ts'
import { questionsQuery } from '../api/queries.ts'
import { goldText } from '../utils/gold.ts'

type Finished = Extract<LabComparison, { state: 'finished' }>

/** One version's answer to a question, beside what was expected. */
function Side({ name, said, right, expected, from }: SideProps) {
  const { t } = useTranslation('lab')
  const slide = useSlide(from)
  return (
    <motion.div
      {...slide}
      className={cn(
        'flex min-w-0 flex-col gap-xs rounded-object p-sm',
        right ? 'bg-success/8' : 'bg-danger/8',
      )}
    >
      <span className="flex items-center gap-xs text-fact text-text-2">
        <AnswerMark right={right} label={t(right ? 'right' : 'wrong')} />
        {name}
      </span>
      <p className="break-words text-label">{said || t('noAnswer')}</p>
      <p className="break-words text-fact text-text-2">
        {right ? t('matches') : t('expected', { answer: expected })}
      </p>
    </motion.div>
  )
}

type SideProps = {
  name: string
  said: string | undefined
  right: boolean
  expected: string
  from: number
}

type Row = Answered & { currentRight: boolean; draftRight: boolean }

function WrongRow({ row, open, onToggle }: { row: Row; open: boolean; onToggle: () => void }) {
  const { t } = useTranslation('lab')
  const unfold = useUnfold()
  const expected = goldText(row.expected)
  const moved = row.currentRight === row.draftRight ? undefined : row.draftRight
  return (
    <li className={cn('rounded-object', open && 'bg-canvas shadow-ring')}>
      <button
        type="button"
        aria-expanded={open}
        onClick={onToggle}
        className="flex min-h-row-table w-full items-center gap-sm rounded-control px-sm text-left hover:bg-surface-3"
      >
        <AnswerMark right={row.currentRight} label={t(row.currentRight ? 'right' : 'wrong')} />
        <AnswerMark right={row.draftRight} label={t(row.draftRight ? 'right' : 'wrong')} />
        {t('question', { number: row.number, asked: row.asked })}
        {moved !== undefined && (
          <span
            className={cn(
              'flex-none rounded-pill px-sm text-fact',
              moved ? 'bg-success/16 text-success-text' : 'bg-danger/16 text-danger-text',
            )}
          >
            {t(moved ? 'better' : 'worse')}
          </span>
        )}
        <ChevronDownIcon
          aria-hidden="true"
          className={cn(
            'size-4 flex-none text-text-2 transition-transform duration-move',
            open && 'rotate-180',
          )}
        />
      </button>
      <AnimatePresence initial={false}>
        {open && (
          <motion.div {...unfold} className="overflow-hidden">
            <div className="grid gap-xs p-sm sm:grid-cols-2">
              <Side
                name={t('version.current')}
                said={row.current}
                right={row.currentRight}
                expected={expected}
                from={-18}
              />
              <Side
                name={t('version.draft')}
                said={row.draft}
                right={row.draftRight}
                expected={expected}
                from={18}
              />
            </div>
          </motion.div>
        )}
      </AnimatePresence>
    </li>
  )
}

/** The questions either version got wrong; the first that changed starts open. */
function rowsOf(comparison: Finished, questions: readonly Answered[]): Row[] {
  const current = new Set<string>(comparison.baseline.wrong.map((one) => one.itemId))
  const draft = new Set<string>(comparison.candidate.wrong.map((one) => one.itemId))
  return questions
    .filter((one) => current.has(one.itemId) || draft.has(one.itemId))
    .map((one) => ({
      ...one,
      currentRight: !current.has(one.itemId),
      draftRight: !draft.has(one.itemId),
    }))
}

export function WrongAnswers({ comparisonId, comparison }: Props) {
  const { t } = useTranslation('lab')
  const questions = useQuery(questionsQuery(comparisonId))
  const rows = questions.data && rowsOf(comparison, questions.data)
  // Undefined until the person chooses: then nothing, or the one they opened.
  const [chosen, setChosen] = useState<string | null>()
  const first = rows?.find((one) => one.currentRight !== one.draftRight) ?? rows?.[0]
  const open = chosen === undefined ? first?.itemId : chosen
  if (questions.error) {
    return (
      <ReadFailure
        text={sentenceOf(questions.error)}
        support={supportLineOf(questions.error)}
        onRetry={() => void questions.refetch()}
      />
    )
  }
  if (!rows) return <Skeleton className="h-24 w-full" />
  if (rows.length === 0) return null
  return (
    <section className="flex flex-col gap-sm">
      <h2 className="font-display text-title">{t('wrongAnswers')}</h2>
      <ul aria-label={t('wrongAnswers')} className="flex flex-col">
        {rows.map((row) => (
          <WrongRow
            key={row.itemId}
            row={row}
            open={open === row.itemId}
            onToggle={() => setChosen(open === row.itemId ? null : row.itemId)}
          />
        ))}
      </ul>
    </section>
  )
}

type Props = { comparisonId: LabComparisonId; comparison: Finished }
