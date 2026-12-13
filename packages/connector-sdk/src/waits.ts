import type { Connector } from './definition.ts'
import { valueAt } from './operation.ts'

/** The longest wait a caller keeps: above it, it neither waits nor repeats (Nango `retry.ts:10-15`; Airbyte's `max_waiting_time_in_seconds: 1800`). */
export const MAX_WAIT_MS = 1_800_000

export type Wait =
  | Readonly<{ kind: 'NONE' }>
  | Readonly<{ kind: 'WAIT'; ms: number }>
  | Readonly<{ kind: 'TOO_LONG'; ms: number }>

/** The statuses a provider says "wait" with: a 429, and a 403 some providers send for their rate. */
const ASKS_TO_WAIT: ReadonlySet<number> = new Set([429, 403])

const NONE: Wait = { kind: 'NONE' }

/** `retry-after-ms`, then `Retry-After` in seconds or as a date. */
function headerMs(headers: Headers, now: number): number | undefined {
  const ms = headers.get('retry-after-ms')
  if (ms !== null && /^\d+$/.test(ms)) return Number(ms)
  const after = headers.get('retry-after')
  if (after === null) return undefined
  if (/^\d+$/.test(after)) return Number(after) * 1000
  const date = Date.parse(after)
  return Number.isNaN(date) || date <= now ? undefined : date - now
}

/** The instant the connector declares in an error body, by its path and its pattern's first group (Nango's `in_body`, strategy `at`). */
function bodyMs(
  connector: Pick<Connector, 'waits'>,
  body: unknown,
  now: number,
): number | undefined {
  const declared = connector.waits?.body
  if (declared === undefined) return undefined
  const text = valueAt(body, declared.path)
  if (typeof text !== 'string') return undefined
  const instant = new RegExp(declared.pattern).exec(text)?.[1]
  const at = instant === undefined ? Number.NaN : Date.parse(instant)
  return Number.isNaN(at) || at <= now ? undefined : at - now
}

/**
 * The one reader of a provider's wait in the kit: the header first, then the body the connector
 * declares (Airbyte source-gmail's `WaitTimeFromHeader`, then `WaitTimeFromResponse`), only for a 429
 * or a 403. A wait above `MAX_WAIT_MS` is `TOO_LONG`.
 */
export function waitOf(
  connector: Pick<Connector, 'waits'>,
  status: number,
  headers: Headers,
  body: unknown,
  now: number,
): Wait {
  if (!ASKS_TO_WAIT.has(status)) return NONE
  const ms = headerMs(headers, now) ?? bodyMs(connector, body, now)
  if (ms === undefined) return NONE
  return ms > MAX_WAIT_MS ? { kind: 'TOO_LONG', ms } : { kind: 'WAIT', ms }
}

/** Whether a caller keeps the wait a provider asked for: one it named, and not above `MAX_WAIT_MS`. */
export function keepsWait(ms: number | null): ms is number {
  return ms !== null && ms <= MAX_WAIT_MS
}
