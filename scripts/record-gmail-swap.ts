// The second step of the Gmail session (`record-gmail.ts`): the raw bodies of the person's private
// folder become recordings that may enter the repository (security S40). Like the Agenda's swap, it
// replaces every text unless its place is known to hold only a code, a kind or a date; a mail's
// subject, sender's name, file name, body or snippet can be any words. Gmail hides what is personal
// in base64url (`data`, `raw`), in RFC 2047 words and in MIME parameters, so the check after the swap
// opens each of those too: when any original value is still in a recording, in any of those forms,
// nothing is saved. The Agenda's swap and this one share their rules in `record-google-swap-kit.ts`.
import { isUtf8 } from 'node:buffer'
import { z } from 'zod'
import type { RawCall, Recording } from './record-google-swap-kit.ts'
import {
  carriesAddressOrKey,
  Invented,
  recordingOf,
  refusalText,
  stringsOf,
} from './record-google-swap-kit.ts'

const REDACTED = 'REDACTED'
const Header = z.object({ name: z.string(), value: z.string() })

/** The only headers a recording keeps; every other one (Received, Message-ID, X-*) is dropped. */
const KEPT_HEADERS = new Set(['from', 'to', 'cc', 'subject', 'date', 'content-type'])
/** MIME parameters that hold no one's words. Any other one (`name`, `filename`) is replaced. */
const STRUCTURAL_PARAMS = new Set(['boundary', 'charset', 'format', 'delsp'])
const SYSTEM_LABEL = /^(INBOX|SENT|DRAFT|SPAM|TRASH|UNREAD|STARRED|IMPORTANT|CHAT|CATEGORY_[A-Z]+)$/
/** Where Gmail writes a kind, a position or an instant, never a person's words, and what it looks like. */
const KNOWN_SAFE = new Map<string, RegExp>(
  Object.entries({
    mimeType: /^[\w.+-]+\/[\w.+-]+$/,
    partId: /^[\d.]*$/,
    internalDate: /^\d{10,13}$/,
    labelIds: SYSTEM_LABEL,
    id: SYSTEM_LABEL,
    name: SYSTEM_LABEL,
    type: /^(system|user)$/,
    messageListVisibility: /^(show|hide)$/,
    labelListVisibility: /^(labelShow|labelHide|labelShowIfUnread)$/,
    token_type: /^Bearer$/,
    scope: /^[\w:/. -]+$/,
  }),
)
const ID_KEYS = new Map(
  Object.entries({
    id: 'mensagem',
    threadId: 'conversa',
    historyId: 'historico',
    attachmentId: 'anexo',
    nextPageToken: 'pagina',
  }),
)
/** Keys whose text Gmail wrote as base64url. */
const BODY_KEYS = new Set(['data', 'raw'])
const ADDRESS = /[\w.+-]+@[\w-]+\.[\w.-]+/g
const DATE_HEADER =
  /^[A-Za-z]{3}, \d{1,2} [A-Za-z]{3} \d{4} \d{2}:\d{2}:\d{2} [+-]\d{4}( \(\w+\))?$/
const MIME_TYPE = /^\s*[\w.+-]+\/[\w.+-]+\s*$/
/** What a person's name or number looks like once the bytes are text: three letters, or a long number. */
const WORDS = /[\p{L}\p{N}]{3,}/gu
const NUMBERS = /\+?\d[\d\s().-]{4,}\d/g
const ENCODED_WORD = /=\?([\w-]+)\?([bq])\?([^?]*)\?=/gi
/** A run that may be base64 or base64url: standard `+/` and url-safe `-_` alike. */
const BASE64_RUN = /[A-Za-z0-9+/_-]{8,}={0,2}/g
const OPENED_DEPTH = 4

/** Bytes as the text they hold, or null when they are no text (random bytes carry control characters). */
function textOf(bytes: Uint8Array): string | null {
  if (bytes.length < 4) return null
  const text = isUtf8(bytes)
    ? new TextDecoder().decode(bytes)
    : Buffer.from(bytes).toString('latin1')
  return /^[\P{C}\s]*$/u.test(text) ? text : null
}

function charsetText(charset: string, bytes: Uint8Array): string {
  try {
    return new TextDecoder(charset).decode(bytes)
  } catch {
    return Buffer.from(bytes).toString('latin1')
  }
}

function wordOpened(_: string, charset: string, kind: string, payload: string): string {
  if (kind.toLowerCase() === 'b') return charsetText(charset, Buffer.from(payload, 'base64'))
  const bytes = Buffer.from(
    payload
      .replace(/_/g, ' ')
      .replace(/=([0-9a-f]{2})/gi, (_hex, h: string) =>
        String.fromCharCode(Number.parseInt(h, 16)),
      ),
    'latin1',
  )
  return charsetText(charset, bytes)
}

/** The text itself, then what each RFC 2047 word and each base64 or base64url run says once opened, however deep. */
export function openedViews(text: string, depth = OPENED_DEPTH): string[] {
  if (depth === 0) return [text]
  const views = [text]
  const words = text.replace(ENCODED_WORD, wordOpened)
  if (words !== text) views.push(...openedViews(words, depth - 1))
  for (const run of text.match(BASE64_RUN) ?? []) {
    const opened = textOf(Buffer.from(run, 'base64'))
    if (opened !== null) views.push(...openedViews(opened, depth - 1))
  }
  return views
}

function wordsOf(text: string): string[] {
  return openedViews(text).flatMap((view) => view.toLowerCase().match(WORDS) ?? [])
}

function numbersOf(text: string): string[] {
  return openedViews(text).flatMap((view) =>
    (view.match(NUMBERS) ?? [])
      .map((found) => found.replace(/\D/g, ''))
      .filter((n) => n.length >= 6),
  )
}

/**
 * Throws when any original value is still in the swapped value, plain or opened: a word of three
 * letters or more, a number of six digits or more (a document, a phone), an address or a key's
 * prefix. A word the swap itself wrote or kept (`allowed`) is no leak. Nothing is saved then.
 */
export function assertNothingLeft(
  swapped: unknown,
  originals: ReadonlySet<string>,
  allowed: ReadonlySet<string>,
): void {
  const free = new Set([...allowed].flatMap(wordsOf))
  const freeDigits = [...allowed].flatMap((text) =>
    openedViews(text).map((v) => v.replace(/\D/g, '')),
  )
  const words = new Set([...originals].flatMap(wordsOf).filter((word) => !free.has(word)))
  const numbers = new Set(
    [...originals]
      .flatMap(numbersOf)
      .filter((n) => !freeDigits.some((digits) => digits.includes(n))),
  )
  for (const text of stringsOf(swapped)) {
    for (const view of openedViews(text)) {
      if (carriesAddressOrKey(view))
        throw new Error('A swapped body still carries a key or an address; nothing is saved.')
      if ((view.toLowerCase().match(WORDS) ?? []).some((word) => words.has(word)))
        throw new Error('A swapped body still carries a real word; nothing is saved.')
      const digits = view.replace(/\D/g, '')
      if ([...numbers].some((n) => digits.includes(n)))
        throw new Error('A swapped body still carries a real number; nothing is saved.')
    }
  }
}

/** One session's swap: the map, what was kept, and the paths replaced in the file being swapped. */
class GmailSwap extends Invented {
  /** What the swap left as it was: its words are no leak either. */
  readonly kept = new Set<string>(KEPT_HEADERS)
  replaced = new Set<string>()

  /** A value that is dropped or replaced is still an original: its words must not survive anywhere. */
  private note(real: string): void {
    this.originals.add(real)
  }

  private address(real: string): string {
    this.note(real)
    return this.of(real.toLowerCase(), (n) => `conta${n}@example.com`)
  }

  private invented(real: string): string {
    return this.of(real, (n) => `Texto inventado ${n}`)
  }

  private contentType(value: string): string {
    this.note(value)
    const [type = '', ...params] = value.split(';')
    if (!MIME_TYPE.test(type)) return this.invented(value)
    const rebuilt = params.flatMap((param) => {
      const at = param.indexOf('=')
      if (at < 0) return []
      const name = param
        .slice(0, at)
        .trim()
        .toLowerCase()
        .replace(/\*\d*\*?$/, '')
      const text = param
        .slice(at + 1)
        .trim()
        .replace(/^"|"$/g, '')
      this.kept.add(name)
      if (STRUCTURAL_PARAMS.has(name)) {
        this.kept.add(text)
        return [`${name}="${text}"`]
      }
      return [`${name}="${this.of(text, (n) => `arquivo${n}`)}"`]
    })
    this.kept.add(type.trim())
    return [type.trim(), ...rebuilt].join('; ')
  }

  /** The value a kept header gets, or null when the header is dropped. */
  private header(name: string, value: string): string | null {
    this.note(value)
    const lower = name.toLowerCase()
    if (!KEPT_HEADERS.has(lower)) return null
    if (lower === 'content-type') return this.contentType(value)
    if (lower === 'subject') return this.of(value, (n) => `Assunto inventado ${n}`)
    if (lower === 'date') {
      if (!DATE_HEADER.test(value)) return this.invented(value)
      this.kept.add(value)
      return value
    }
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

  /** A base64url text: opened and noted, then written back as an invented one. */
  private body(key: string, real: string): string {
    const bytes = Buffer.from(real, 'base64url')
    const opened = isUtf8(bytes) ? new TextDecoder().decode(bytes) : bytes.toString('latin1')
    this.note(opened)
    return this.of(real, (n) => {
      if (key === 'raw') return Buffer.from(this.message(opened, n), 'utf8').toString('base64url')
      if (!isUtf8(bytes)) {
        // The charset case: invented bytes that are no UTF-8 either, so a decoder must still pick the charset.
        const text = `Texto inventado ${n} `
        this.made.add(text)
        return Buffer.concat([Buffer.from(text), Buffer.from([0xe9])]).toString('base64url')
      }
      const text = `Texto inventado ${n} ção`
      this.made.add(text)
      return Buffer.from(text, 'utf8').toString('base64url')
    })
  }

  private text(key: string, real: string): string {
    const safe = KNOWN_SAFE.get(key)
    if (real === REDACTED || safe?.test(real) === true) {
      this.kept.add(real)
      return real
    }
    if (BODY_KEYS.has(key)) return this.body(key, real)
    const prefix = ID_KEYS.get(key)
    if (prefix !== undefined) return this.of(real, (n) => `${prefix}${String(n).padStart(6, '0')}`)
    if (key === 'email') return this.address(real)
    if (key === 'sub') return this.of(real, (n) => `1${String(n).padStart(20, '0')}`)
    if (key === 'picture') return this.of(real, (n) => `https://example.com/foto/${n}`)
    if (key === 'filename')
      return this.of(real, (n) => `arquivo${n}${/\.[A-Za-z0-9]{1,5}$/.exec(real)?.[0] ?? ''}`)
    return this.invented(real)
  }

  /** A message's id is in its address too: `/messages/<id>` is written with the invented one. */
  path(real: string): string {
    return real.replace(
      /\/(messages|threads|attachments)\/([^/?]+)/g,
      (_all, kind: string, id: string) => {
        const key = kind === 'messages' ? 'id' : kind === 'threads' ? 'threadId' : 'attachmentId'
        return `/${kind}/${this.text(key, id)}`
      },
    )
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

/**
 * Every raw file of one session as a recording. A refusal is Google's envelope, kept word for word.
 * Throws when any original value survives anywhere, opened or not: nothing is saved then.
 */
export function swappedGmailSession(
  raws: readonly (RawCall & Readonly<{ body: unknown }>)[],
  connector: Readonly<{ id: string; name: string }>,
): Recording[] {
  const swap = new GmailSwap()
  const recordings = raws.map((raw) => {
    swap.replaced = new Set()
    const body = raw.status >= 300 ? refusalText(raw.body) : swap.walk(raw.body, '', [])
    if (raw.status >= 300) for (const text of stringsOf(body)) swap.kept.add(text)
    return recordingOf({ ...raw, path: swap.path(raw.path) }, connector, swap.replaced, body)
  })
  const allowed = new Set([...swap.kept, ...swap.made])
  assertNothingLeft(
    recordings.map((one) => [one.route.path, one.body]),
    swap.originals,
    allowed,
  )
  return recordings
}
