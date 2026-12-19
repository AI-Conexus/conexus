// What the final check of the Gmail swap reads (`record-gmail-swap.ts`): every output text, and what
// each base64url, base64 or RFC 2047 piece of it says once opened.
import { isUtf8 } from 'node:buffer'
import { carriesAddressOrKey, stringsOf } from './record-google-swap-kit.ts'

/** What a person's name or number looks like once the bytes are text: three letters, or a long number. */
const WORDS = /[\p{L}\p{N}]{3,}/gu
const NUMBERS = /\+?\d[\d\s().-]{4,}\d/g
const ENCODED_WORD = /=\?([\w-]+)\?([bq])\?([^?]*)\?=/gi
/** A run that may be base64 or base64url: standard `+/` and url-safe `-_` alike. */
const BASE64_RUN = /[A-Za-z0-9+/_-]{8,}={0,2}/g
const OPENED_DEPTH = 4

/** Bytes as the text they hold, or null when they are no text (random bytes carry control characters). */
export function textOf(bytes: Uint8Array): string | null {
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
  const quoted = payload.replace(/=([0-9a-f]{2})/gi, (_hex, h: string) =>
    String.fromCharCode(Number.parseInt(h, 16)),
  )
  return charsetText(charset, Buffer.from(quoted, 'latin1'))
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
 * prefix. Only what the swap itself wrote (`written`) is exempt, never an original it kept.
 */
export function assertNothingLeft(
  swapped: unknown,
  originals: ReadonlySet<string>,
  written: ReadonlySet<string>,
): void {
  const free = new Set([...written].flatMap(wordsOf))
  const freeDigits = [...written].flatMap((text) =>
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
