// What the swaps of the Google sessions (`record-google-agenda-swap.ts`, `record-gmail-swap.ts`)
// share, so that each rule has one owner (code C26): the recording's shape, the words of a refusal,
// the map from a real value to an invented one, and the check for an address or a key's prefix.
import { LEAK } from '../apps/server/src/platform/test-recordings.ts'

export type Recording = Readonly<{
  service: string
  connector: string
  case: string
  route: Readonly<{ method: string; path: string; query: readonly string[] }>
  recordedAt: string
  writtenFrom: 'service'
  status: number
  replaced: readonly string[]
  body: unknown
}>

/** What a session keeps of one request, whatever the service. */
export type RawCall = Readonly<{
  case: string
  method: string
  path: string
  query: Readonly<Record<string, string>>
  status: number
  recordedAt: string
}>

const INVENTED_ADDRESS = /conta\d+@example\.com/g

export function recordingOf(
  raw: RawCall,
  connector: Readonly<{ id: string; name: string }>,
  replaced: ReadonlySet<string>,
  body: unknown,
): Recording {
  return {
    service: connector.name,
    connector: connector.id,
    case: raw.case,
    route: { method: raw.method, path: raw.path, query: Object.keys(raw.query).sort() },
    recordedAt: raw.recordedAt,
    writtenFrom: 'service',
    status: raw.status,
    replaced: [...replaced].sort(),
    body,
  }
}

/** Six digits or more, with or without separators (`(11) 98765-4321`, `123.456.789-00`, `9876 54321`). */
const GROUPED_NUMBER = /\d(?:[ .()-]{0,2}\d){5,}/g
const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/

/** Google's own words about a refusal stay; a long number in them names our project. */
export function refusalText(value: unknown): unknown {
  if (typeof value === 'string')
    return value.replace(GROUPED_NUMBER, (found) => (ISO_DATE.test(found) ? found : '000000'))
  if (Array.isArray(value)) return value.map(refusalText)
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, refusalText(v)]))
  return value
}

/** Every string in the value, however deep. */
export function stringsOf(value: unknown): string[] {
  if (typeof value === 'string') return [value]
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(stringsOf)
}

/** One text at a time: Google's `token_type` is "Bearer", a leak only when something follows it. */
export function carriesAddressOrKey(text: string): boolean {
  return LEAK.test(text.replace(INVENTED_ADDRESS, ''))
}

/** One real value, one invented value, across every file of a session. */
export class Invented {
  private readonly known = new Map<string, string>()
  readonly originals = new Set<string>()
  /** What the swap itself wrote: its words are no leak. */
  readonly made = new Set<string>()
  private next = 1

  of(real: string, make: (n: number) => string): string {
    this.originals.add(real)
    const kept = this.known.get(real)
    if (kept !== undefined) return kept
    const made = make(this.next++)
    this.known.set(real, made)
    this.made.add(made)
    return made
  }
}
