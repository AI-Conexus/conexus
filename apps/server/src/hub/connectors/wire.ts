import type { Connector, Native, Numbers, ProviderAnswer, Unread } from '@conexus/connectors'
import { isOk, locateOf, parseJson, responseHeaders } from '@conexus/connectors'
import { cappedBytes } from '../../platform/capped-text.ts'

/**
 * A provider's answer is read up to this many bytes and no further. Measured on a real Sankhya
 * (2026-10-30), a page of 50 reached 354 KB (clientes), 500 KB (notas fiscais) and 931 KB
 * (devoluções); the OS's 256 KB came from its SQL gateway and cut REST pages.
 */
const RESPONSE_CAP_BYTES = 2 * 1024 * 1024

/**
 * The provider answered what the kit cannot read, with what it said. `text` is a 2xx that is not
 * JSON as it came, secrets replaced, kept apart from `native`: the write funnel alone reads it
 * (`Returned`); a read, a login or the Testar pass on `native` only, which says where and what kind came.
 */
export type Unreadable = Readonly<{ kind: 'UNREADABLE'; native: Native; text?: string }>

/** The body, read in pieces up to the cap; past it the read is cancelled, nothing is kept and the result is null. */
export function bodyOf(response: Response): Promise<Uint8Array | null> {
  return cappedBytes(response.body, RESPONSE_CAP_BYTES)
}

const REDACTED = '[redacted]'

/**
 * How an answer is read: the request's secrets replaced in what comes back; `whole2xx`, a 2xx
 * reaches the kit unchanged; `numbers`, the connector's JSON numbers (the kit's reader); `waits`,
 * where the connector's error body says how long to wait (`waitOf`).
 */
export type Reading = Readonly<{
  secrets: readonly string[]
  whole2xx: boolean
  numbers: Numbers
  waits: Connector['waits']
}>

/** How one connector's answers are read, with the secrets of the request at hand. */
export function readingOf(
  connector: Pick<Connector, 'numbers' | 'waits'>,
  secrets: readonly string[],
  whole2xx: boolean,
): Reading {
  return { secrets, whole2xx, numbers: connector.numbers, waits: connector.waits }
}

/** The text with every secret of the request replaced, as it is and as JSON writes it (Nango's `buildValuesToFilter`). */
function redacted(text: string, secrets: readonly string[]): string {
  return secrets
    .filter((secret) => secret !== '')
    .flatMap((secret) => [secret, JSON.stringify(secret).slice(1, -1)])
    .reduce((safe, secret) => safe.replaceAll(secret, REDACTED), text)
}

/**
 * The body read only at the end, with the request's secrets replaced first, whatever the status
 * (a gateway refuses at HTTP 200 and carries its body in `native`), except a 2xx sent `whole`. Text
 * that is not JSON is the body itself outside 2xx, so the kit still decides by status; a 2xx that
 * is not JSON is null, never an empty answer. The
 * response's headers (`sent`) are read as the body is: the secrets replaced, except in a 2xx sent `whole`.
 */
export function answerOf(
  status: number,
  bytes: Uint8Array,
  reading: Reading,
  waitMs?: number,
  sent?: Headers,
): ProviderAnswer | null {
  const whole = reading.whole2xx && isOk(status)
  const headers =
    sent === undefined
      ? undefined
      : responseHeaders(sent, (value) => (whole ? value : redacted(value, reading.secrets)))
  const wait = {
    ...(waitMs === undefined ? {} : { retryAfterMs: waitMs }),
    ...(headers === undefined ? {} : { headers }),
  }
  if (bytes.byteLength === 0) return { status, body: undefined, ...wait }
  const text = Buffer.from(bytes).toString('utf8')
  const safe = whole ? text : redacted(text, reading.secrets)
  try {
    return { status, body: parseJson(safe, reading.numbers) }
  } catch (error) {
    if (!(error instanceof SyntaxError)) throw error
    return isOk(status) ? null : { status, body: safe }
  }
}

/** What the provider said as the screen keeps it, the body whatever its status; the kit's `nativeOf` reads only a refusal. */
export function keptNativeOf(status: number, body: unknown): Native {
  return { status, ...locateOf(body), body }
}

/** An answer the kit never sees: past the cap (`bytes` null, nothing kept), or a 2xx in text that is not JSON; the screen says which. */
export function unreadable(status: number, bytes: Uint8Array | null, reading: Reading): Unreadable {
  const native = keptNativeOf(status, null)
  if (bytes === null)
    return {
      kind: 'UNREADABLE',
      native: { ...native, reason: { kind: 'TOO_LARGE', limitBytes: RESPONSE_CAP_BYTES } },
    }
  const reason: Unread = {
    kind: 'SHAPE',
    issues: [{ path: '', expected: 'json', received: 'text' }],
  }
  const text = redacted(Buffer.from(bytes).toString('utf8'), reading.secrets)
  return { kind: 'UNREADABLE', native: { ...native, reason }, text }
}
