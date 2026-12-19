// The second step of the Google session (`record-google-agenda.ts`): the raw bodies of the person's
// private folder become recordings that may enter the repository (security S40). The opposite default
// of `record-connector-swap.ts`: every text is replaced unless its place is known to hold only a code,
// a date or a repetition rule, because a calendar's title can be any single word. One map for all the
// files, so the same event has the same invented id in every recording. Dates are kept, which holds
// only for events made up for the session: one that was in the account before needs invented instants
// in the raw file first.
import type { AgendaRaw } from './record-google-agenda-wire.ts'
import { REDACTED } from './record-google-agenda-wire.ts'
import type { Recording } from './record-google-swap-kit.ts'
import {
  carriesAddressOrKey,
  Invented,
  recordingOf,
  refusalText,
  stringsOf,
} from './record-google-swap-kit.ts'

/** Where Google writes a state, a scope or a token's kind, never a person's words. */
const CODE_KEYS = new Set([
  ...['status', 'eventType', 'timeZone', 'transparency', 'visibility'],
  ...['token_type', 'scope', 'kind'],
])
const DATE = /^\d{4}-\d{2}-\d{2}(T\d{2}:\d{2}:\d{2}(\.\d+)?(Z|[+-]\d{2}:\d{2}))?$/
const RULE = /^(RRULE|EXRULE|RDATE|EXDATE)[:;]/
const INSTANCE_SUFFIX = /_(R?\d{8}(T\d{6}Z?)?)$/

class AgendaInvented extends Invented {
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

type Walk = Readonly<{ invented: AgendaInvented; replaced: Set<string> }>

function walk(value: unknown, key: string, at: readonly string[], w: Walk): unknown {
  if (Array.isArray(value)) return value.map((item) => walk(item, key, at, w))
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, walk(v, k, [...at, k], w)]))
  if (typeof value !== 'string') return value
  if (value === REDACTED || CODE_KEYS.has(key) || DATE.test(value) || RULE.test(value)) return value
  w.replaced.add(at.join('.'))
  return w.invented.text(key, value)
}

function swappedBody(raw: AgendaRaw, invented: AgendaInvented, replaced: Set<string>): unknown {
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
  const invented = new AgendaInvented()
  const recordings = raws.map((raw) => {
    const replaced = new Set<string>()
    return recordingOf(raw, connector, replaced, swappedBody(raw, invented, replaced))
  })
  const left = stringsOf(recordings.map((one) => one.body))
  const survivors = left.filter((text) => invented.originals.has(text))
  if (survivors.length > 0)
    throw new Error(`The swap left ${survivors.length} real text(s); nothing is saved.`)
  if (left.some(carriesAddressOrKey))
    throw new Error('A swapped body still carries a key or an address; nothing is saved.')
  return recordings
}
