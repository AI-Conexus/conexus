import type { LabComparison } from '@conexus/contracts'
import { LAB_MAXIMUM_USD } from '@conexus/contracts'
import { i18n } from '../../../lib/i18n.ts'

type Finished = Extract<LabComparison, { state: 'finished' }>

function verdictOf({ pair }: Finished) {
  if (pair.verdict === 'distinguished') return pair.meanDiff > 0 ? 'better' : 'worse'
  return pair.meanDiff > 0 ? 'luckier' : 'luck'
}

function finishedSentence(comparison: Finished): string {
  const { baseline, candidate } = comparison
  const verdict = verdictOf(comparison)
  const counts = {
    ...{ current: baseline.correct, currentTotal: baseline.answered },
    ...{ draft: candidate.correct, draftTotal: candidate.answered },
  }
  return `${i18n.t(
    verdict === 'better' || verdict === 'worse' ? 'lab:finished.counts' : 'lab:finished.countsShort',
    counts,
  )} ${i18n.t(`lab:finished.${verdict}`)}`
}

/** What a comparison gave, as the card writes each state (#2578). */
export function sentenceOfComparison(comparison: LabComparison): string {
  switch (comparison.state) {
    case 'running':
      return i18n.t('lab:running', { answered: comparison.answered, total: comparison.total })
    case 'stopped':
      return comparison.why === 'maximum'
        ? i18n.t('lab:stoppedAtMaximum', {
            ...{ maximum: usd(LAB_MAXIMUM_USD, 0) },
            ...{ answered: comparison.answered, total: comparison.total },
          })
        : i18n.t('lab:interrupted')
    case 'invalid':
      return i18n.t('lab:invalid', {
        errors: comparison.providerErrors,
        questions: comparison.questions,
      })
    case 'failed':
      return i18n.t(comparison.code === 'GOLD_MISMATCH' ? 'lab:goldMismatch' : 'lab:runFailed')
    case 'finished':
      return finishedSentence(comparison)
    default:
      return comparison satisfies never
  }
}

/** The questions a provider's error kept out of the verdict, when there are any. */
export function leftOutOf(comparison: LabComparison): string | undefined {
  if (comparison.state !== 'finished') return undefined
  const count = Math.max(
    comparison.baseline.providerErrors,
    comparison.candidate.providerErrors,
  )
  return count === 0 ? undefined : i18n.t('lab:leftOut', { count })
}

/** What a finished comparison cost, both versions; none when a version's turns had no price. */
export function costOf(comparison: LabComparison): string | undefined {
  if (comparison.state !== 'finished') return undefined
  const { baseline, candidate } = comparison
  if (baseline.costUsd === null || candidate.costUsd === null) return undefined
  return usd(baseline.costUsd + candidate.costUsd)
}

/** "US$ 8,10" in Portuguese, "$8.10" in English. */
export function usd(value: number, digits = 2): string {
  return new Intl.NumberFormat(i18n.language, {
    ...{ style: 'currency', currency: 'USD' },
    ...{ minimumFractionDigits: digits, maximumFractionDigits: digits },
  }).format(value)
}
