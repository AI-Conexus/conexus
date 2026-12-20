// Conta Azul writes and reads its dates in São Paulo's hour with no offset: "ISO 8601 sem timezone,
// hora de São Paulo" (open-api-finance, `data_alteracao_de`; open-api-person and sales-apis-openapi,
// "São Paulo/GMT-3"). The kit's instants carry an offset, so each one crosses here.

const ZONE = 'America/Sao_Paulo'

const PARTS = new Intl.DateTimeFormat('en-CA', {
  timeZone: ZONE,
  hourCycle: 'h23',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
})

/** An instant as São Paulo's wall clock, `YYYY-MM-DDTHH:mm:ss`, with no offset: what a filter takes. */
export function saoPauloLocal(instant: string | Date): string {
  const at = typeof instant === 'string' ? new Date(instant) : instant
  const part = Object.fromEntries(PARTS.formatToParts(at).map(({ type, value }) => [type, value]))
  return `${part.year}-${part.month}-${part.day}T${part.hour}:${part.minute}:${part.second}`
}

const LOCAL = /^(\d{4}-\d{2}-\d{2}T\d{2}:\d{2})(:\d{2}(\.\d+)?)?$/

/** São Paulo's offset at an instant, in minutes (−180 today; −120 in the summer hour it kept until 2019). */
function offsetAt(ms: number): number {
  const shown = Date.parse(`${saoPauloLocal(new Date(ms))}Z`)
  return Math.round((shown - Math.floor(ms / 1000) * 1000) / 60_000)
}

function offsetText(minutes: number): string {
  const sign = minutes < 0 ? '-' : '+'
  const whole = Math.abs(minutes)
  return `${sign}${String(Math.floor(whole / 60)).padStart(2, '0')}:${String(whole % 60).padStart(2, '0')}`
}

/**
 * A São Paulo wall-clock date-time as an instant with its offset; text that already carries an offset,
 * or that is no date-time, comes back as it came, so a row keeps what it had.
 */
export function saoPauloInstant(text: string): string {
  const local = LOCAL.exec(text)
  if (local === null) return text
  const wall = `${local[1]}${local[2] ?? ':00'}`
  const guess = Date.parse(`${wall}Z`)
  // The offset at the instant the wall clock names, from São Paulo's usual −03:00: two steps settle it.
  const first = offsetAt(guess + 180 * 60_000)
  const offset = offsetAt(guess - first * 60_000)
  return `${wall}${offsetText(offset)}`
}

/** The fields of a row Conta Azul dates in São Paulo's hour, each as an instant with its offset. */
export function datedIn(
  row: Readonly<Record<string, unknown>>,
  fields: readonly string[],
): Readonly<Record<string, unknown>> {
  const dated = { ...row }
  for (const field of fields) {
    const value = dated[field]
    if (typeof value === 'string') dated[field] = saoPauloInstant(value)
  }
  return dated
}
