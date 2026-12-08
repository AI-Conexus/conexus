// The months of a WINDOW table, counted in the calendar of São Paulo.
const SAO_PAULO_MONTH = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
})

type MonthPart = Readonly<{ from: string | null; before: string | null }>

const MONTH = /^(\d{4})-(0[1-9]|1[0-2])$/

function indexOf(month: string): number | null {
  const [, year, at] = MONTH.exec(month) ?? []
  return year === undefined ? null : Number(year) * 12 + Number(at) - 1
}

export function monthAt(index: number): string {
  return `${String(Math.floor(index / 12)).padStart(4, '0')}-${String((index % 12) + 1).padStart(2, '0')}`
}

export function thisMonth(now: number): number {
  return indexOf(SAO_PAULO_MONTH.format(now)) ?? 0
}

/** Each month alone, as the months a pass rereads. */
export function eachMonth(months: readonly string[]): readonly MonthPart[] {
  return months.map((month) => ({ from: month, before: monthAt((indexOf(month) ?? 0) + 1) }))
}

/**
 * The whole table from `start` on, cut at the months the source listed. The list never chooses what
 * is read: a month it lacks falls in the part before it, as Spark's `partitionColumn` cuts a table.
 */
export function cutAt(months: readonly string[], start: string | null): readonly MonthPart[] {
  const listed = [...new Set(months)].sort()
  const cuts = start === null ? listed.slice(1) : listed.filter((month) => month > start)
  return [start, ...cuts].map((from, at) => ({ from, before: cuts[at] ?? null }))
}

/** From the saved month when it is earlier than `reread` months back: a copy stopped for months misses none. */
export function monthsToReread(now: number, point: string, reread: number): readonly string[] {
  const last = thisMonth(now)
  const first = Math.min(indexOf(point) ?? last, last - reread + 1)
  return Array.from({ length: last - first + 1 }, (_, at) => monthAt(first + at))
}
