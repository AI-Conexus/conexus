// The months of a WINDOW table, counted in the calendar of São Paulo.
const SAO_PAULO_MONTH = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'America/Sao_Paulo',
  year: 'numeric',
  month: '2-digit',
})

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

/** From the saved month when it is earlier than `reread` months back: a copy stopped for months misses none. */
export function monthsToReread(now: number, point: string, reread: number): readonly string[] {
  const last = thisMonth(now)
  const first = Math.min(indexOf(point) ?? last, last - reread + 1)
  return Array.from({ length: last - first + 1 }, (_, at) => monthAt(first + at))
}
