// No `timeZone`: a date on screen reads in the person's own zone, the browser's.
const DAY_AND_HOUR = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short', timeStyle: 'short' })

/** The day and the hour, as "17/10/2026, 09:00". */
export function dayAndHour(instant: string): string {
  return DAY_AND_HOUR.format(new Date(instant))
}

const HOUR = new Intl.DateTimeFormat('pt-BR', { hour: '2-digit', minute: '2-digit', hour12: false })

/** The hour on the clock, as "09:30". */
export function clockOf(instant: string): string {
  return HOUR.format(new Date(instant))
}

/** The hour, as "09h30". */
export function hourOf(instant: string): string {
  return clockOf(instant).replace(':', 'h')
}

const DAY = new Intl.DateTimeFormat('pt-BR', { dateStyle: 'short' })

/** The day, as "17/10/2026". */
export function dayOf(instant: string): string {
  return DAY.format(new Date(instant))
}

const DAY_AND_MONTH = new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: '2-digit' })

/** The day and the month, as "28/10". */
export function dayAndMonth(instant: string): string {
  return DAY_AND_MONTH.format(new Date(instant))
}

/** The day, the month and the hour, as "28/10 09:30". */
export function dayMonthAndHour(instant: string): string {
  return `${dayAndMonth(instant)} ${clockOf(instant)}`
}

export type DayGroup = 'TODAY' | 'YESTERDAY' | 'WEEK' | 'BEFORE'

const MS_PER_DAY = 86_400_000

/** Whole calendar days from `instant` to `now`, both read in the browser's zone like every date here. */
function daysBetween(instant: string, now: Date): number {
  const then = new Date(instant)
  const from = Date.UTC(then.getFullYear(), then.getMonth(), then.getDate())
  const to = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate())
  return Math.round((to - from) / MS_PER_DAY)
}

/** The group a conversation falls in: today, yesterday, up to 7 days back, or before. */
export function dayGroupOf(instant: string, now: Date): DayGroup {
  const days = daysBetween(instant, now)
  if (days <= 0) return 'TODAY'
  if (days === 1) return 'YESTERDAY'
  return days <= 7 ? 'WEEK' : 'BEFORE'
}

/** "Bom dia, Ana": the part of the day by the browser's clock and the person's first name. */
export function greetingOf(now: Date, fullName: string): string {
  const hour = now.getHours()
  const part = hour < 12 ? 'Bom dia' : hour < 18 ? 'Boa tarde' : 'Boa noite'
  const first = fullName.trim().split(/\s+/)[0] ?? ''
  return first === '' ? part : `${part}, ${first}`
}

const COUNT = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

/** A number as a person reads it in Portuguese, "1.234" or "1,5": row counts, sizes. */
export function count(value: number): string {
  return COUNT.format(value)
}
