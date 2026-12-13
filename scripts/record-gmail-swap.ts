// The second step of the Gmail session (`record-gmail.ts`): the raw bodies of the person's private
// folder become recordings that may enter the repository (security S40). Like the Agenda's swap, it
// replaces every text unless its place is known to hold a closed shape (a kind from a fixed list, a
// digit string, a date of one exact form); a mail's subject, sender's name, file name, body or
// snippet can be any words. A value is kept only when its shape is closed, and the final check
// exempts only what the swap wrote: it opens every output text (base64url, standard base64, RFC 2047
// words) and refuses to save when any original word, number, address or key prefix is in it.
// The Agenda's swap and this one share their rules in `record-google-swap-kit.ts`.
import { isUtf8 } from 'node:buffer'
import { z } from 'zod'
import { assertNothingLeft, textOf } from './record-gmail-leaks.ts'
import { assertKnownRefusal } from './record-gmail-refusals.ts'
import { charsetOf, extensionOf, LABELS, mimeOf, paramsOf, SCOPES } from './record-gmail-shapes.ts'
import type { RawCall, Recording } from './record-google-swap-kit.ts'
import { Invented, recordingOf, refusalText, stringsOf } from './record-google-swap-kit.ts'

const REDACTED = 'REDACTED'
const Header = z.object({ name: z.string(), value: z.string() })

/** The only headers a recording keeps; every other one (Received, Message-ID, X-*) is dropped. */
const KEPT_HEADERS = new Set([
  ...['from', 'to', 'cc', 'bcc', 'reply-to', 'subject', 'date', 'content-type'],
  ...['message-id', 'in-reply-to'],
])
/** The path segments of the calls the session makes; any other segment is a value and is replaced. */
const PATH_WORDS = new Set([
  ...['gmail', 'v1', 'users', 'me', 'messages', 'threads', 'labels', 'history', 'attachments'],
  ...['profile', 'oauth2', 'v3', 'userinfo', 'token', 'calendar', 'calendars', 'primary', 'events'],
])
/** What a key's text may be when it is kept; each shape is closed: a list, an enum or digits. */
const CLOSED: ReadonlyMap<string, (value: string) => boolean> = new Map(
  Object.entries({
    partId: (v: string) => /^[\d.]*$/.test(v),
    internalDate: (v: string) => /^\d{10,13}$/.test(v),
    labelIds: (v: string) => LABELS.includes(v),
    id: (v: string) => LABELS.includes(v),
    name: (v: string) => LABELS.includes(v),
    type: (v: string) => v === 'system' || v === 'user',
    messageListVisibility: (v: string) => v === 'show' || v === 'hide',
    labelListVisibility: (v: string) => ['labelShow', 'labelHide', 'labelShowIfUnread'].includes(v),
    token_type: (v: string) => v === 'Bearer',
    scope: (v: string) => v.split(' ').every((one) => SCOPES.includes(one)),
  }),
)
const ID_KEYS = new Map(
  Object.entries({
    id: 'mensagem',
    threadId: 'conversa',
    nextPageToken: 'pagina',
    attachmentId: 'anexo',
  }),
)
/** Keys whose text Gmail wrote as base64url. */
const BODY_KEYS = new Set(['data', 'raw'])
const ADDRESS = /[\w.+-]+@[\w-]+\.[\w.-]+/g
const DATE_HEADER =
  /^((?:Mon|Tue|Wed|Thu|Fri|Sat|Sun), \d{1,2} (?:Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec) \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4})(?: \(.*\))?$/

/** One session's swap: the map, what the swap wrote, and the paths replaced in the file being swapped. */
class GmailSwap extends Invented {
  replaced = new Set<string>()
  private readonly historyRank = new Map<string, number>()

  constructor() {
    super()
    for (const name of KEPT_HEADERS) this.made.add(name)
  }

  /** The history ids of the whole session, in order, so that an invented id keeps the order of its real one. */
  rankHistory(values: Iterable<string>): void {
    const ids = [...new Set(values)].filter((one) => /^\d+$/.test(one)).map(BigInt)
    ids.sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    ids.forEach((id, at) => {
      this.historyRank.set(String(id), at + 1)
    })
  }

  private historyId(real: string): string {
    const at = this.historyRank.get(real)
    // An id that is no number has no known place in the order: it gets a prefix of its own, never a rank.
    return this.of(real, (n) =>
      at === undefined ? `historicox${n}` : `historico${String(at).padStart(9, '0')}`,
    )
  }

  /** A closed value is the swap's own: its words are no leak. */
  private closed(value: string): string {
    this.made.add(value)
    return value
  }

  private address(real: string): string {
    return this.of(real.toLowerCase(), (n) => `conta${n}@example.com`)
  }

  private invented(real: string): string {
    return this.of(real, (n) => `Texto inventado ${n}`)
  }

  private fileName(real: string): string {
    return this.of(real, (n) => `arquivo${n}${extensionOf(real)}`)
  }

  /** One MIME parameter as it is kept (a list of names, each value closed or invented), or none. */
  private param(name: string, text: string): string[] {
    if (name === 'boundary') return [`boundary="${this.of(text, (n) => `fronteira${n}`)}"`]
    if (name === 'name' || name === 'filename') return [`name="${this.fileName(text)}"`]
    if (name === 'charset') {
      const charset = charsetOf(text)
      return charset === null ? [] : [`charset="${this.closed(charset)}"`]
    }
    if (name === 'format' && ['flowed', 'fixed'].includes(text))
      return [`format=${this.closed(text)}`]
    if (name === 'delsp' && ['yes', 'no'].includes(text)) return [`delsp=${this.closed(text)}`]
    return []
  }

  private contentType(value: string): string {
    const [type = '', ...params] = paramsOf(value)
    const kept = params.flatMap((param) => {
      const at = param.indexOf('=')
      if (at < 0) return []
      const name = param
        .slice(0, at)
        .trim()
        .toLowerCase()
        .replace(/\*\d*\*?$/, '')
      return this.param(
        name,
        param
          .slice(at + 1)
          .trim()
          .replace(/^"|"$/g, ''),
      )
    })
    return [this.closed(mimeOf(type)), ...kept].join('; ')
  }

  /** The value a kept header gets, or null when the header is dropped. */
  private header(name: string, value: string): string | null {
    const lower = name.toLowerCase()
    if (!KEPT_HEADERS.has(lower)) return null
    if (lower === 'content-type') return this.contentType(value)
    if (lower === 'subject') return this.of(value, (n) => `Assunto inventado ${n}`)
    if (lower === 'date') {
      const base = DATE_HEADER.exec(value)?.[1]
      return base === undefined ? this.invented(value) : this.closed(base)
    }
    if (lower === 'message-id' || lower === 'in-reply-to')
      return this.of(value, (n) => `<conta${n}@example.com>`)
    const found = value.match(ADDRESS) ?? []
    return found.length === 0
      ? this.invented(value)
      : found.map((one) => this.address(one)).join(', ')
  }

  private headers(list: readonly unknown[], at: string): unknown[] {
    return list.flatMap((one) => {
      const parsed = Header.safeParse(one)
      if (!parsed.success) return []
      const value = this.header(parsed.data.name, parsed.data.value)
      if (value === null) return []
      this.replaced.add(`${at}.value`)
      return [{ name: parsed.data.name, value }]
    })
  }

  /** A whole message: the kept header lines swapped, every other line dropped, the body replaced. */
  private message(opened: string, n: number): string {
    const end = /\r?\n\r?\n/.exec(opened)
    const head = end === null ? opened : opened.slice(0, end.index)
    const lines = head.replace(/\r?\n[ \t]+/g, ' ').split(/\r?\n/)
    const kept = lines.flatMap((line) => {
      const colon = line.indexOf(':')
      if (colon < 0) return []
      const value = this.header(line.slice(0, colon), line.slice(colon + 1).trim())
      return value === null ? [] : [`${line.slice(0, colon)}: ${value}`]
    })
    const body = `Texto inventado ${n} ção`
    this.made.add(body)
    return `${kept.join('\r\n')}\r\n\r\n${body}`
  }

  /** A base64url text: opened, then written back as an invented one. */
  private body(key: string, real: string): string {
    const bytes = Buffer.from(real, 'base64url')
    return this.of(real, (n) => {
      if (key === 'raw')
        return Buffer.from(this.message(textOf(bytes) ?? '', n), 'utf8').toString('base64url')
      const text = `Texto inventado ${n} `
      this.made.add(text)
      // The charset case: invented bytes that are no UTF-8 either, so a decoder must still pick the charset.
      if (!isUtf8(bytes))
        return Buffer.concat([Buffer.from(text), Buffer.from([0xe9])]).toString('base64url')
      this.made.add(`${text}ção`)
      return Buffer.from(`${text}ção`, 'utf8').toString('base64url')
    })
  }

  private text(key: string, real: string): string {
    if (real === REDACTED) return real
    if (key === 'mimeType') {
      this.originals.add(real)
      return this.closed(mimeOf(real))
    }
    if (CLOSED.get(key)?.(real) === true) return this.closed(real)
    if (BODY_KEYS.has(key)) return this.body(key, real)
    if (key === 'historyId') return this.historyId(real)
    const prefix = ID_KEYS.get(key)
    if (prefix !== undefined) return this.of(real, (n) => `${prefix}${String(n).padStart(6, '0')}`)
    if (key === 'email' || key === 'emailAddress') return this.address(real)
    if (key === 'sub') return this.of(real, (n) => `1${String(n).padStart(20, '0')}`)
    if (key === 'picture') return this.of(real, (n) => `https://example.com/foto/${n}`)
    if (key === 'filename') return this.fileName(real)
    return this.invented(real)
  }

  /** A route path: an id after `messages`, `threads` or `attachments`, or any other value, is invented. */
  path(real: string): string {
    const kinds = new Map([
      ['messages', 'id'],
      ['threads', 'threadId'],
      ['attachments', 'attachmentId'],
    ])
    const segments = real.split('/')
    return segments
      .map((segment, at) => {
        const key = kinds.get(segments[at - 1] ?? '')
        if (key !== undefined) return this.text(key, segment)
        if (segment === '' || PATH_WORDS.has(segment)) return segment
        return this.of(segment, (n) => `segmento${n}`)
      })
      .join('/')
  }

  walk(value: unknown, key: string, at: readonly string[]): unknown {
    if (Array.isArray(value)) {
      if (key === 'headers') return this.headers(value, at.join('.'))
      return value.map((item) => this.walk(item, key, at))
    }
    if (typeof value === 'object' && value !== null)
      return Object.fromEntries(
        Object.entries(value).map(([k, v]) => [k, this.walk(v, k, [...at, k])]),
      )
    if (typeof value !== 'string') return value
    const swapped = this.text(key, value)
    if (swapped !== value) this.replaced.add(at.join('.'))
    return swapped
  }
}

/** Every `historyId` of a body (a message's and the profile's). */
function historyIdsOf(value: unknown, key: string): string[] {
  if (Array.isArray(value)) return value.flatMap((item) => historyIdsOf(item, key))
  if (typeof value === 'object' && value !== null)
    return Object.entries(value).flatMap(([k, v]) => historyIdsOf(v, k))
  return typeof value === 'string' && key === 'historyId' ? [value] : []
}

/**
 * Every raw file of one session as a recording. A refusal is Google's envelope: its long numbers are
 * masked and every word must be a known one. Throws when any original value survives anywhere,
 * opened or not: nothing is saved then.
 */
export function swappedGmailSession(
  raws: readonly (RawCall & Readonly<{ body: unknown }>)[],
  connector: Readonly<{ id: string; name: string }>,
): Recording[] {
  const swap = new GmailSwap()
  swap.rankHistory(
    raws.filter((raw) => raw.status < 300).flatMap((raw) => historyIdsOf(raw.body, '')),
  )
  const recordings = raws.map((raw) => {
    swap.replaced = new Set()
    const refused = raw.status >= 300 ? refusalText(raw.body) : null
    if (refused !== null) assertKnownRefusal(refused)
    const body = refused ?? swap.walk(raw.body, '', [])
    for (const text of refused === null ? [] : stringsOf(body)) swap.made.add(text)
    return recordingOf({ ...raw, path: swap.path(raw.path) }, connector, swap.replaced, body)
  })
  assertNothingLeft(
    recordings.map((one) => [one.route.path, one.body]),
    swap.originals,
    swap.made,
  )
  return recordings
}
