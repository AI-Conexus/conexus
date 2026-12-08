// The second step of the Google session (`record-google-agenda.ts`): the raw bodies of the person's
// private folder become recordings that may enter the repository (security S40). The opposite default
// of `record-connector-swap.ts`: every text is replaced unless its place is known to hold only a code,
// a date or a repetition rule, because a calendar's title can be any single word. One map for all the
// files, so the same event has the same invented id in every recording. Dates are kept, which holds
// only for events made up for the session: one that was in the account before needs invented instants
// in the raw file first.
import { LEAK } from '../apps/server/src/platform/test-recordings.ts'
import type { AgendaRaw } from './record-google-agenda-wire.ts'
import { REDACTED } from './record-google-agenda-wire.ts'

/** Where Google writes a state, a scope or a token's kind, never a person's words. */
const CODE_KEYS = new Set([
  ...['status', 'eventType', 'timeZone', 'transparency', 'visibility'],
  ...['token_type', 'scope', 'kind'],
])
const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2}))?$/
const RULE = /^(RRULE|EXRULE|RDATE|EXDATE)[:;]/
const INSTANCE_SUFFIX = /_(R?\d{8}(T\d{6}Z?)?)$/
const INVENTED_ADDRESS = /conta\d+@example\.com/g

export type Recording = Readonly<{
  service: string
  connector: string
  case: string
  route: Readonly<{ method: string; path: string; query: readonly string[] }>
  recordedAt: string
  status: number
  replaced: readonly string[]
  body: unknown
}>

class Invented {
  private readonly known = new Map<string, string>()
  readonly originals = new Set<string>()
  private next = 1

  of(real: string, make: (n: number) => string): string {
    this.originals.add(real)
    const kept = this.known.get(real)
    if (kept !== undefined) return kept
    const made = make(this.next++)
    this.known.set(real, made)
    return made
  }

  /** An event's id. A date of a series is `<series>_<instant>`, and keeps both parts' meaning. */
  eventId(real: string): string {
    const suffix = INSTANCE_SUFFIX.exec(real)?.[0] ?? ''
    const base = real.slice(0, real.length - suffix.length)
    return `${this.of(base, (n) => `evento${String(n).padStart(6, '0')}`)}${suffix}`
  }

  text(key: string, real: string): string {
    if (key === 'id' || key === 'recurringEventId') return this.eventId(real)
    if (key === 'email') return this.of(real, (n) => `conta${n}@example.com`)
    if (key === 'sub') return this.of(real, (n) => `1${String(n).padStart(20, '0')}`)
    if (key === 'picture') return this.of(real, (n) => `https://example.com/foto/${n}`)
    if (key === 'nextPageToken') return this.of(real, (n) => `pagina${String(n).padStart(6, '0')}`)
    return this.of(real, (n) => `Texto inventado ${n}`)
  }
}

type Walk = Readonly<{ invented: Invented; replaced: Set<string> }>

/** Google's own words about a refusal stay; a long number in them names our project. */
function refusalText(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(/\d{6,}/g, '000000')
  if (Array.isArray(value)) return value.map(refusalText)
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, refusalText(v)]))
  return value
}

function walk(value: unknown, key: string, at: readonly string[], w: Walk): unknown {
  if (Array.isArray(value)) return value.map((item) => walk(item, key, at, w))
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k, [...at, k], w)]))
  if (typeof value !== 'string') return value
  if (value === REDACTED || CODE_KEYS.has(key) || DATE.test(value) || RULE.test(value)) return value
  w.replaced.add(at.join('.'))
  return w.invented.text(key, value)
}

function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(stringsOf)
}

function swappedBody(raw: AgendaRaw, invented: Invented, replaced: Set<string>): unknown {
  // A refusal is Google's envelope, kept word for word: the connector reads its reason and message.
  if (raw.status >= 300) return refusalText(raw.body)
  return walk(raw.body, '', [], { invented, replaced })
}

/**
 * Every raw file of one session as a recording. Throws when a replaced value survives anywhere or an
 * address or a key's prefix is left: nothing is saved then.
 */
export function swappedSession(
  raws: readonly AgendaRaw[],
  connector: Readonly<{ id: string; name: string }>,
): Recording[] {
  const invented = new Invented()
  const recordings = raws.map((raw) => {
    const replaced = new Set<string>()
    const body = swappedBody(raw, invented, replaced)
    return {
      service: connector.name,
      connector: connector.id,
      case: raw.case,
      route: { method: raw.method, path: raw.path, query: Object.keys(raw.query).sort() },
      recordedAt: raw.recordedAt,
      status: raw.status,
      replaced: [...replaced].sort(),
      body,
    }
  })
  const left = stringsOf(recordings.map((one) => one.body))
  const survivors = left.filter((text) => invented.originals.has(text))
  if (survivors.length > 0)
    throw new Error(`The swap left ${survivors.length} real text(s); nothing is saved.`)
  // One text at a time: Google's `token_type` is "Bearer", a leak only when something follows it.
  if (left.some((text) => LEAK.test(text.replace(INVENTED_ADDRESS, ''))))
    throw new Error('A swapped body still carries a key or an address; nothing is saved.')
  return recordings
}
