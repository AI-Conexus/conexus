// The swap of the Gmail session (security S40, testing T29): the raw bodies of the person's private
// folder become recordings that may enter the repository. Gmail hides the personal data in places the
// Google Agenda swap never meets: a message body and a whole `raw` message are base64url, so a text
// swap that does not open them leaves an address inside. This one opens every `data` and `raw`
// first, swaps what it finds, writes it back as base64url, and keeps only the headers the connector
// reads. It fails closed: when an address, a Message-ID, a Received line or an IP is left anywhere,
// encoded or not, nothing is saved.
import { isUtf8 } from 'node:buffer'
import { z } from 'zod'
import { LEAK } from '../apps/server/src/platform/test-recordings.ts'

const Header = z.object({ name: z.string(), value: z.string() })

/** The only headers a recording keeps; every other one (Received, Message-ID, X-*) is dropped. */
const KEPT_HEADERS = new Set(['from', 'to', 'cc', 'subject', 'date', 'content-type'])
/** Keys whose text is a code or a kind, never a person's words. */
const CODE_KEYS = new Set([
  ...['mimeType', 'partId', 'status', 'code', 'reason', 'domain', 'location', 'locationType'],
  ...['token_type', 'scope', 'error', 'error_description', 'name'],
])
/** Keys whose text Gmail wrote as base64url. */
const BODY_KEYS = new Set(['data', 'raw'])
const ID_KEYS = new Set(['id', 'threadId', 'historyId', 'attachmentId', 'nextPageToken'])
const BASE64URL = /^[A-Za-z0-9_-]{8,}={0,2}$/
const ADDRESS = /[\w.+-]+@[\w-]+\.[\w.-]+/g
const INVENTED_ADDRESS = /conta\d+@example\.com/g
const IS_INVENTED = /^conta\d+@example\.com$/
const IPV4 = /\b\d{1,3}(\.\d{1,3}){3}\b/
const IPV6 = /\b[0-9a-f]{1,4}(:[0-9a-f]{1,4}){7}\b/i
/** A header line of a whole message that no recording keeps, with its folded continuation lines. */
const DROPPED_LINE =
  /^(Received|Message-ID|Return-Path|Delivered-To|X-[\w-]+|Authentication-Results|ARC-[\w-]+|DKIM-Signature|Received-SPF)\s*:[^\n]*(\n[ \t][^\n]*)*\n?/gim

export type GmailRaw = Readonly<{
  case: string
  method: string
  path: string
  query: Readonly<Record<string, string>>
  status: number
  body: unknown
  recordedAt: string
}>

export type GmailRecording = Readonly<{
  service: string
  connector: string
  case: string
  route: Readonly<{ method: string; path: string; query: readonly string[] }>
  recordedAt: string
  status: number
  body: unknown
}>

function decoded(text: string): Uint8Array | null {
  if (!BASE64URL.test(text)) return null
  const bytes = Buffer.from(text, 'base64url')
  return bytes.length === 0 ? null : bytes
}

function utf8(bytes: Uint8Array): string | null {
  return isUtf8(bytes) ? new TextDecoder().decode(bytes) : null
}

/** One swap: the same real value always becomes the same invented one, across every body it sees. */
class Swapper {
  private readonly known = new Map<string, string>()
  private next = 1

  private of(real: string, make: (n: number) => string): string {
    const kept = this.known.get(real)
    if (kept !== undefined) return kept
    const made = make(this.next++)
    this.known.set(real, made)
    return made
  }

  private address(real: string): string {
    return this.of(real.toLowerCase(), (n) => `conta${n}@example.com`)
  }

  /** The text of a header or a decoded body: addresses become invented ones, dropped lines go. */
  private plain(text: string): string {
    return text
      .replace(DROPPED_LINE, '')
      .replace(ADDRESS, (found) => (IS_INVENTED.test(found) ? found : this.address(found)))
  }

  /** A base64url body: opened, swapped, written back. Bytes that are no text become invented bytes of the same length. */
  private body(text: string): string {
    const bytes = decoded(text)
    if (bytes === null) return text
    const opened = utf8(bytes)
    if (opened === null)
      return Buffer.from(
        this.of(text, (n) => `inventado${n}`.padEnd(bytes.length, '.')).slice(0, bytes.length),
      ).toString('base64url')
    return Buffer.from(this.plain(opened), 'utf8').toString('base64url')
  }

  private headers(list: readonly unknown[]): unknown[] {
    return list.flatMap((one) => {
      const header = Header.safeParse(one)
      if (!header.success) return []
      const { name, value } = header.data
      const lower = name.toLowerCase()
      if (!KEPT_HEADERS.has(lower)) return []
      return [
        {
          name,
          value:
            lower === 'subject'
              ? this.of(value, (n) => `Assunto inventado ${n}`)
              : this.plain(value),
        },
      ]
    })
  }

  private text(key: string, real: string): string {
    if (BODY_KEYS.has(key)) return this.body(real)
    if (CODE_KEYS.has(key)) return real
    if (ID_KEYS.has(key))
      return this.of(real, (n) => `${key.slice(0, 3)}${String(n).padStart(13, '0')}`)
    if (key === 'email') return this.address(real)
    if (key === 'sub') return this.of(real, (n) => `1${String(n).padStart(20, '0')}`)
    if (key === 'picture') return this.of(real, (n) => `https://example.com/foto/${n}`)
    if (key === 'filename')
      return this.of(real, (n) => `arquivo${n}${/\.\w{1,5}$/.exec(real)?.[0] ?? ''}`)
    if (key === 'snippet') return this.of(real, (n) => `Texto inventado ${n}`)
    if (/^\d{10,}$/.test(real) || /^\d{4}-\d{2}-\d{2}/.test(real)) return real
    return this.plain(real)
  }

  value(value: unknown, key = ''): unknown {
    if (Array.isArray(value)) return value.map((item) => this.value(item, key))
    if (typeof value === 'object' && value !== null)
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [
          k,
          k === 'headers' && Array.isArray(v) ? this.headers(v) : this.value(v, k),
        ]),
      )
    return typeof value === 'string' ? this.text(key, value) : value
  }
}

/** Google's own words about a refusal stay; a long number in them names our project. */
function refusalText(value: unknown): unknown {
  if (typeof value === 'string') return value.replace(/\d{6,}/g, '000000')
  if (Array.isArray(value)) return value.map(refusalText)
  if (typeof value === 'object' && value !== null)
    return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, refusalText(v)]))
  return value
}

/** Every text in the value, and what each base64url text says once opened, however deep. */
function textsOf(value: unknown): string[] {
  if (typeof value === 'string') {
    const bytes = decoded(value)
    const opened = bytes === null ? null : utf8(bytes)
    return opened === null ? [value] : [value, ...textsOf(opened)]
  }
  if (typeof value !== 'object' || value === null) return []
  return Object.values(value).flatMap(textsOf)
}

function headersOf(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(headersOf)
  if (typeof value !== 'object' || value === null) return []
  return Object.entries(value).flatMap(([k, v]) =>
    k === 'headers' && Array.isArray(v)
      ? v.map((one) => (Header.safeParse(one).data?.name ?? '').toLowerCase())
      : headersOf(v),
  )
}

/**
 * The trap: throws when anything personal is left in a swapped value. Reads encoded texts opened, so
 * an address inside a base64url body is found. Nothing is saved when it throws.
 */
export function assertNothingLeft(swapped: unknown): void {
  for (const text of textsOf(swapped)) {
    if (LEAK.test(text.replace(INVENTED_ADDRESS, '')))
      throw new Error('A swapped body still carries a key or an address; nothing is saved.')
    if (/message-id\s*:/i.test(text) || /^received\s*:/im.test(text))
      throw new Error(
        'A swapped body still carries a Message-ID or a Received line; nothing is saved.',
      )
    if (IPV4.test(text) || IPV6.test(text))
      throw new Error('A swapped body still carries an IP address; nothing is saved.')
  }
  const stray = headersOf(swapped).filter((name) => !KEPT_HEADERS.has(name))
  if (stray.length > 0)
    throw new Error(
      `A swapped body keeps ${stray.length} header(s) outside the list; nothing is saved.`,
    )
}

/** The raw body of one Gmail answer as a body that may enter the repository, or a throw. */
export function swapGmail(raw: unknown): unknown {
  const swapped = new Swapper().value(raw)
  assertNothingLeft(swapped)
  return swapped
}

/** Every raw file of one session as a recording; one map, so a message has one invented id in all of them. */
export function swappedGmailSession(
  raws: readonly GmailRaw[],
  connector: Readonly<{ id: string; name: string }>,
): GmailRecording[] {
  const swapper = new Swapper()
  const recordings = raws.map((raw) => ({
    service: connector.name,
    connector: connector.id,
    case: raw.case,
    route: { method: raw.method, path: raw.path, query: Object.keys(raw.query).sort() },
    recordedAt: raw.recordedAt,
    status: raw.status,
    body: raw.status >= 300 ? refusalText(raw.body) : swapper.value(raw.body),
  }))
  assertNothingLeft(recordings.map((one) => one.body))
  return recordings
}
