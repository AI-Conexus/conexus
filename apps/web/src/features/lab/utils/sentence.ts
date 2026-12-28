import type { LabComparison, LabDraft } from '@conexus/contracts'
import { LAB_MAXIMUM_USD } from '@conexus/contracts'
import { i18n } from '../../../lib/i18n.ts'

type Finished = Extract<LabComparison, { state: 'finished' }>

/** Which way the pair went. `luckier`: the new one got more right, though it may be luck. */
export function verdictOf({ pair }: Finished) {
  if (pair.verdict === 'distinguished') return pair.meanDiff > 0 ? 'better' : 'worse'
  return pair.meanDiff > 0 ? 'luckier' : 'luck'
}

/** A finished comparison's two lines: how many each version got right, and what it says. */
export function finishedLines(comparison: Finished): { counts: string; say: string } {
  const { baseline, candidate } = comparison
  const verdict = verdictOf(comparison)
  const sure = verdict === 'better' || verdict === 'worse'
  const counts = i18n.t(sure ? 'lab:finished.counts' : 'lab:finished.countsShort', {
    ...{ current: baseline.correct, currentTotal: baseline.answered },
    ...{ draft: candidate.correct, draftTotal: candidate.answered },
  })
  const say = i18n.t(`lab:finished.${verdict}`)
  return { counts, say: sure ? say : `${say} ${i18n.t('lab:finished.runMore')}` }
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
    case 'finished': {
      const { counts, say } = finishedLines(comparison)
      return `${counts} ${say}`
    }
    default:
      return comparison satisfies never
  }
}

/** What a row of the list says of a comparison: the short form of its sentence. */
export function rowSentenceOf(comparison: LabComparison): string {
  switch (comparison.state) {
    case 'stopped':
      return comparison.why === 'maximum'
        ? i18n.t('lab:row.stoppedAtMaximum', { maximum: usd(LAB_MAXIMUM_USD, 0) })
        : i18n.t('lab:row.interrupted')
    case 'invalid':
      return i18n.t('lab:row.invalid', {
        errors: comparison.providerErrors,
        questions: comparison.questions,
      })
    case 'finished': {
      if (comparison.decision) return i18n.t(`lab:row.${comparison.decision.kind}`)
      return i18n.t(`lab:finished.${verdictOf(comparison)}`)
    }
    case 'running':
    case 'failed':
      return sentenceOfComparison(comparison)
    default:
      return comparison satisfies never
  }
}

import type { Tone } from '../../../components/status-dot.tsx'

/** The colour a comparison's dot takes. */
export function toneOf(comparison: LabComparison): Tone {
  if (comparison.state === 'running') return 'running'
  if (comparison.state !== 'finished') return 'quiet'
  if (comparison.decision) return comparison.decision.kind === 'follow' ? 'good' : 'quiet'
  const verdict = verdictOf(comparison)
  if (verdict === 'better') return 'good'
  return verdict === 'worse' ? 'bad' : 'quiet'
}

/** What the new version changed, for the list; none for a comparison that kept no draft. */
export function changeOf(draft: LabDraft | undefined): string | undefined {
  if (draft === undefined) return undefined
  if (draft.instructions !== undefined && draft.model !== undefined) {
    return i18n.t('lab:changed.both')
  }
  return i18n.t(draft.model === undefined ? 'lab:changed.instructions' : 'lab:changed.model')
}

/** A failed comparison's code for support: every failure line of the log carries its id. */
export function supportLineOfComparison(comparisonId: string): string {
  return i18n.t('common:states.supportCode', { code: comparisonId })
}

/** The questions a provider's error kept out of the verdict, when there are any. */
export function leftOutOf(comparison: LabComparison): string | undefined {
  if (comparison.state !== 'finished') return undefined
  const { baseline, candidate } = comparison
  const count = Math.max(baseline.providerErrors, candidate.providerErrors)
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
