import { i18n } from './i18n.ts'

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

/** The day and the hour a sentence says together: a failure's hour alone hides that it is days old. */
export function whenOf(instant: string): { day: string; clock: string } {
  return { day: dayAndMonth(instant), clock: clockOf(instant) }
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

/** "12/11" in the current year of `now`, "12/11/2025" in another. */
export function createdOn(instant: string, now: Date): string {
  const sameYear = new Date(instant).getFullYear() === now.getFullYear()
  return sameYear ? dayAndMonth(instant) : dayOf(instant)
}

/** The day, the month and the hour, as "28/10 09:30". */
export function dayMonthAndHour(instant: string): string {
  return `${dayAndMonth(instant)} ${clockOf(instant)}`
}

/** A coming time by its weekday, as "domingo, 13/12, às 03:07". */
export function weekdayAndHour(instant: string): string {
  const weekday = new Intl.DateTimeFormat(i18n.language, { weekday: 'long' })
  return i18n.t('dates.weekdayAndHour', {
    weekday: weekday.format(new Date(instant)),
    day: dayAndMonth(instant),
    hour: clockOf(instant),
  })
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

/** A day as people say it from `now`: "hoje", "ontem", "há 3 dias". */
export function relativeDayOf(instant: string, now: Date): string {
  const days = Math.max(0, daysBetween(instant, now))
  return new Intl.RelativeTimeFormat(i18n.language, { numeric: 'auto' }).format(-days, 'day')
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
  const key = hour < 12 ? 'dates.morning' : hour < 18 ? 'dates.afternoon' : 'dates.evening'
  const part = i18n.t(key)
  const first = fullName.trim().split(/\s+/)[0] ?? ''
  return first === '' ? part : `${part}, ${first}`
}

const COUNT = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 })

/** A number as a person reads it in Portuguese, "1.234" or "1,5": row counts. */
export function count(value: number): string {
  return COUNT.format(value)
}

const SIZE_UNITS = ['byte', 'kilobyte', 'megabyte', 'gigabyte', 'terabyte'] as const

/** A table's size as the panel writes it: "0 bytes", "812 bytes", "1,5 kB", "6,1 MB", "1,2 GB", with SI units and one decimal. */
export function sizeOf(bytes: number): string {
  let value = bytes
  let step = 0
  while (value >= 1000 && step < SIZE_UNITS.length - 1) {
    value /= 1000
    step += 1
  }
  return new Intl.NumberFormat('pt-BR', {
    style: 'unit',
    unit: SIZE_UNITS[step],
    unitDisplay: 'short',
    maximumFractionDigits: 1,
  }).format(value)
}

const SECONDS_PER_MINUTE = 60
const MINUTES_PER_HOUR = 60

/** How long a round took: "38 s", "2 min 14 s", "41 min", "1 h 05 min". */
export function lengthText(startedAt: string, endedAt: string): string {
  const seconds = Math.max(0, Math.round((Date.parse(endedAt) - Date.parse(startedAt)) / 1000))
  if (seconds < SECONDS_PER_MINUTE) return `${seconds} s`
  const minutes = Math.floor(seconds / SECONDS_PER_MINUTE)
  const rest = seconds % SECONDS_PER_MINUTE
  if (minutes < MINUTES_PER_HOUR) return rest === 0 ? `${minutes} min` : `${minutes} min ${rest} s`
  const hours = Math.floor(minutes / MINUTES_PER_HOUR)
  const left = String(minutes % MINUTES_PER_HOUR).padStart(2, '0')
  return `${hours} h ${left} min`
}
