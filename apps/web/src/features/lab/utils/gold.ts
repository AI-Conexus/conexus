import type { Gold } from '@conexus/contracts'
import { i18n } from '../../../lib/i18n.ts'

function number(value: number, options?: Intl.NumberFormatOptions): string {
  return new Intl.NumberFormat(i18n.language, { maximumFractionDigits: 2, ...options }).format(
    value,
  )
}

/** The answer a question expects, as a person reads it beside what a version said. */
export function goldText(gold: Gold): string {
  switch (gold.kind) {
    case 'value':
      if (gold.unit === 'currency')
        return number(gold.value, { style: 'currency', currency: 'BRL' })
      return gold.unit === 'percent'
        ? `${number(gold.value)}%`
        : `${number(gold.value)} ${gold.unit}`
    case 'count':
      return number(gold.value)
    case 'list':
      return gold.items.join(', ')
    case 'month': {
      const month = new Intl.DateTimeFormat(i18n.language, {
        ...{ month: 'long', year: 'numeric' },
        timeZone: 'UTC',
      })
      return month.format(new Date(`${gold.value}-01T00:00:00Z`))
    }
    case 'clarify':
      return i18n.t(`lab:gold.clarify.${gold.missing}`)
    case 'refusal':
      return i18n.t(gold.reason === 'out_of_scope' ? 'lab:gold.unknown' : 'lab:gold.refuse')
    case 'analysis':
      return i18n.t('lab:gold.analysis')
    default:
      return gold satisfies never
  }
}
